/**
 * Mac App 自动更新服务：封装 electron-updater 状态机、定时检查与安全停机重装流程。
 *
 * 规矩：
 * - 启动延迟 10 秒查一次，之后每 4 小时查一次；
 * - 发现新版本后在后台自动下载，并让 Squirrel.Mac 提前完成本地代理拉取与验签，不自动强行重启（ACP Agent 可能正在运行）；
 * - 用户点击「重启更新」时，先执行 prepareForInstall() 停掉子进程与数据库并隐藏窗口，再调 quitAndInstall。
 */
import type { UpdatePhase, UpdateState } from "../shared/updater.ts";
import { mt } from "./i18n/index.ts";

const DEFAULT_INITIAL_DELAY_MS = 10_000;
const DEFAULT_POLL_INTERVAL_MS = 4 * 60 * 60 * 1000;

export type UpdaterInfoEvent = {
  version?: string;
  releaseDate?: string;
  releaseNotes?: string | Array<{ note?: string | null }>;
};

export type UpdaterProgressEvent = {
  percent?: number;
};

export type AutoUpdaterLike = {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  on(event: "checking-for-update", listener: () => void): unknown;
  on(event: "update-available", listener: (info: UpdaterInfoEvent) => void): unknown;
  on(event: "update-not-available", listener: (info: UpdaterInfoEvent) => void): unknown;
  on(event: "download-progress", listener: (progress: UpdaterProgressEvent) => void): unknown;
  on(event: "update-downloaded", listener: (info: UpdaterInfoEvent) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
};

export type AppUpdaterOptions = {
  enabled: boolean;
  currentVersion: string;
  disabledReason?: string | (() => string);
  initialDelayMs?: number;
  pollIntervalMs?: number;
  /** 默认延迟导入 electron-updater（CJS 兼容默认导出）。 */
  loadUpdater?: () => Promise<AutoUpdaterLike>;
  /** 退出安装前回调：停止 ACP Agent、终端、MCP、数据库并销毁窗口。 */
  prepareForInstall: () => Promise<void>;
};

function formatReleaseNotes(notes: UpdaterInfoEvent["releaseNotes"]): string | undefined {
  if (typeof notes === "string") {
    const trimmed = notes.trim();
    return trimmed || undefined;
  }
  if (Array.isArray(notes)) {
    const joined = notes
      .map((item) => (typeof item?.note === "string" ? item.note.trim() : ""))
      .filter(Boolean)
      .join("\n\n");
    return joined || undefined;
  }
  return undefined;
}

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const firstLine = raw.split("\n")[0]?.trim();
  return firstLine || mt("updater.checkFailed");
}

async function defaultLoadUpdater(): Promise<AutoUpdaterLike> {
  const mod = (await import("electron-updater")) as {
    autoUpdater?: AutoUpdaterLike;
    default?: { autoUpdater?: AutoUpdaterLike };
  };
  const updater = mod.default?.autoUpdater ?? mod.autoUpdater;
  if (!updater) {
    throw new Error(mt("updater.missingExport"));
  }
  return updater;
}

export class AppUpdater {
  readonly #enabled: boolean;
  readonly #disabledReason: string | (() => string) | undefined;
  readonly #initialDelayMs: number;
  readonly #pollIntervalMs: number;
  readonly #loadUpdater: () => Promise<AutoUpdaterLike>;
  readonly #prepareForInstall: () => Promise<void>;
  readonly #listeners = new Set<(state: UpdateState) => void>();

  #state: UpdateState;
  #updaterPromise: Promise<AutoUpdaterLike> | undefined;
  #checkingPromise: Promise<UpdateState> | undefined;
  #installing = false;
  #initialTimer: ReturnType<typeof setTimeout> | undefined;
  #pollTimer: ReturnType<typeof setInterval> | undefined;

  constructor(options: AppUpdaterOptions) {
    this.#enabled = options.enabled;
    this.#disabledReason = options.disabledReason;
    this.#initialDelayMs = options.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS;
    this.#pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.#loadUpdater = options.loadUpdater ?? defaultLoadUpdater;
    this.#prepareForInstall = options.prepareForInstall;
    this.#state = {
      phase: options.enabled ? "idle" : "disabled",
      currentVersion: options.currentVersion,
      ...(options.enabled ? {} : { message: this.#resolveDisabledReason() }),
    };
  }

  getState(): UpdateState {
    if (this.#state.phase === "disabled") {
      return { ...this.#state, message: this.#resolveDisabledReason() };
    }
    return { ...this.#state };
  }

  #resolveDisabledReason(): string {
    if (typeof this.#disabledReason === "function") return this.#disabledReason();
    return this.#disabledReason ?? mt("updater.disabledDefault");
  }

  subscribe(listener: (state: UpdateState) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  start(): void {
    if (!this.#enabled || this.#initialTimer || this.#pollTimer) return;
    this.#initialTimer = setTimeout(() => {
      this.#initialTimer = undefined;
      void this.check();
    }, this.#initialDelayMs);
    this.#initialTimer.unref?.();

    this.#pollTimer = setInterval(() => {
      void this.check();
    }, this.#pollIntervalMs);
    this.#pollTimer.unref?.();
  }

  stop(): void {
    if (this.#initialTimer) {
      clearTimeout(this.#initialTimer);
      this.#initialTimer = undefined;
    }
    if (this.#pollTimer) {
      clearInterval(this.#pollTimer);
      this.#pollTimer = undefined;
    }
  }

  async check(): Promise<UpdateState> {
    if (!this.#enabled) return this.getState();

    const activePhase: UpdatePhase = this.#state.phase;
    if (activePhase === "downloading" || activePhase === "downloaded") {
      return this.getState();
    }
    if (this.#checkingPromise) return this.#checkingPromise;

    this.#checkingPromise = (async () => {
      this.#setState({
        phase: "checking",
        currentVersion: this.#state.currentVersion,
        checkedAt: this.#state.checkedAt,
      });
      try {
        const updater = await this.#ensureUpdater();
        await updater.checkForUpdates();
      } catch (error) {
        if (this.#state.phase !== "error") {
          this.#setState({
            ...this.#state,
            phase: "error",
            checkedAt: new Date().toISOString(),
            message: errorMessage(error),
          });
        }
      } finally {
        this.#checkingPromise = undefined;
      }
      return this.getState();
    })();

    return this.#checkingPromise;
  }

  async quitAndInstall(): Promise<void> {
    if (!this.#enabled || this.#state.phase !== "downloaded") {
      throw new Error(mt("updater.notDownloaded"));
    }
    if (this.#installing) return;
    this.#installing = true;
    this.stop();

    try {
      const updater = await this.#ensureUpdater();
      await this.#prepareForInstall();
      updater.quitAndInstall(false, true);
    } catch (error) {
      this.#installing = false;
      throw error;
    }
  }

  #setState(next: UpdateState): void {
    this.#state = next;
    const snapshot = { ...next };
    for (const listener of this.#listeners) {
      listener(snapshot);
    }
  }

  async #ensureUpdater(): Promise<AutoUpdaterLike> {
    if (!this.#updaterPromise) {
      this.#updaterPromise = this.#loadUpdater().then(
        (updater) => {
          updater.autoDownload = true;
          // 设为 true 让 MacUpdater 在下载完 zip 后立刻交给 Squirrel.Mac 校验就绪，
          // 点「重启更新」时可直接触发安装并重拉起 App，避免临时等本机代理传输。
          updater.autoInstallOnAppQuit = true;
          updater.allowPrerelease = false;
          this.#bindEvents(updater);
          return updater;
        },
        (error) => {
          this.#updaterPromise = undefined;
          throw error;
        },
      );
    }
    return this.#updaterPromise;
  }

  #bindEvents(updater: AutoUpdaterLike): void {
    updater.on("checking-for-update", () => {
      if (this.#state.phase === "downloaded" || this.#state.phase === "checking") return;
      this.#setState({
        phase: "checking",
        currentVersion: this.#state.currentVersion,
        checkedAt: this.#state.checkedAt,
      });
    });

    updater.on("update-available", (info) => {
      this.#setState({
        phase: "available",
        currentVersion: this.#state.currentVersion,
        availableVersion: info?.version || this.#state.availableVersion,
        releaseDate: info?.releaseDate,
        releaseNotes: formatReleaseNotes(info?.releaseNotes),
        progress: 0,
        checkedAt: new Date().toISOString(),
      });
    });

    updater.on("update-not-available", () => {
      if (this.#state.phase === "downloaded") return;
      this.#setState({
        phase: "not-available",
        currentVersion: this.#state.currentVersion,
        checkedAt: new Date().toISOString(),
      });
    });

    updater.on("download-progress", (progress) => {
      if (this.#state.phase === "downloaded") return;
      const raw = typeof progress?.percent === "number" ? progress.percent : 0;
      const percent = Math.max(0, Math.min(100, Math.round(raw)));
      if (this.#state.phase === "downloading" && this.#state.progress === percent) {
        return;
      }
      this.#setState({
        ...this.#state,
        phase: "downloading",
        progress: percent,
      });
    });

    updater.on("update-downloaded", (info) => {
      this.#setState({
        phase: "downloaded",
        currentVersion: this.#state.currentVersion,
        availableVersion: info?.version || this.#state.availableVersion,
        releaseDate: info?.releaseDate ?? this.#state.releaseDate,
        releaseNotes: formatReleaseNotes(info?.releaseNotes) ?? this.#state.releaseNotes,
        progress: 100,
        checkedAt: this.#state.checkedAt ?? new Date().toISOString(),
      });
    });

    updater.on("error", (error) => {
      if (this.#state.phase === "downloaded") return;
      this.#setState({
        phase: "error",
        currentVersion: this.#state.currentVersion,
        availableVersion: this.#state.availableVersion,
        checkedAt: new Date().toISOString(),
        message: errorMessage(error),
      });
    });
  }
}
