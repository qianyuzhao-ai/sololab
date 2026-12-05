/**
 * Electron 主进程系统通知管理器。
 *
 * 为什么单独拆出来：
 * - 用依赖注入把 Electron 的 `Notification` 隔开，单元测试不用起完整 Electron 进程就能跑；
 * - 强引用还挂在屏幕上的通知对象，直到点击、关闭或失败才松手（macOS 下不存引用会被 V8 回收，点通知没反应）；
 * - 统一处理同 tag 替换、刷新重连时旧审批不重复弹（oncePerTag）、窗口在前台且正看对应对话时不打扰，以及按会话批量收起通知。
 */
import type {
  DesktopNotificationClickEvent,
  DesktopNotificationInput,
  DesktopNotificationResult,
} from "../shared/notifications.ts";

const MAX_TITLE_CHARS = 80;
const MAX_SUBTITLE_CHARS = 80;
const MAX_BODY_CHARS = 200;
const MAX_ONCE_TAGS = 2000;

export type NativeNotificationLike = {
  show(): void;
  close(): void;
  on(event: "click" | "close" | "failed", listener: () => void): unknown;
};

export type DesktopNotificationManagerOptions = {
  isSupported: () => boolean;
  createNotification: (options: {
    title: string;
    subtitle?: string;
    body: string;
    silent: boolean;
  }) => NativeNotificationLike;
  isMainWindowForeground: () => boolean;
  onActivate: (event: DesktopNotificationClickEvent) => void;
};

function sanitizeLine(text: string, maxLength: number): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

export class DesktopNotificationManager {
  readonly #options: DesktopNotificationManagerOptions;
  readonly #active = new Map<
    string,
    { notification: NativeNotificationLike; sessionId?: string }
  >();
  readonly #shownOnceTags = new Set<string>();
  #seq = 0;

  constructor(options: DesktopNotificationManagerOptions) {
    this.#options = options;
  }

  show(input: DesktopNotificationInput): DesktopNotificationResult {
    if (!this.#options.isSupported()) {
      return { shown: false, reason: "unsupported" };
    }
    if (!input.force && input.isSessionActiveInUi && this.#options.isMainWindowForeground()) {
      return { shown: false, reason: "focused" };
    }
    if (input.oncePerTag && input.tag && this.#shownOnceTags.has(input.tag)) {
      return { shown: false, reason: "duplicate" };
    }

    const title = sanitizeLine(input.title, MAX_TITLE_CHARS) || "SoloLab";
    const subtitle = input.subtitle ? sanitizeLine(input.subtitle, MAX_SUBTITLE_CHARS) : "";
    const body = sanitizeLine(input.body, MAX_BODY_CHARS) || title;

    const key = input.tag || `auto-${++this.#seq}`;
    const prev = this.#active.get(key);
    if (prev) {
      // 先从表里删掉旧引用再关，避免同步触发的 close 回调误删刚换上去的新通知。
      this.#active.delete(key);
      try {
        prev.notification.close();
      } catch {
        // 忽略已经关闭的系统通知异常。
      }
    }

    const notification = this.#options.createNotification({
      title,
      ...(subtitle ? { subtitle } : {}),
      body,
      silent: Boolean(input.silent),
    });

    this.#active.set(key, { notification, sessionId: input.sessionId });

    const releaseIfCurrent = () => {
      if (this.#active.get(key)?.notification === notification) {
        this.#active.delete(key);
      }
    };

    notification.on("click", () => {
      releaseIfCurrent();
      this.#options.onActivate({
        ...(input.tag !== undefined ? { tag: input.tag } : {}),
        ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
      });
    });
    notification.on("close", releaseIfCurrent);
    notification.on("failed", releaseIfCurrent);

    if (input.oncePerTag && input.tag) {
      if (this.#shownOnceTags.size >= MAX_ONCE_TAGS) {
        const oldest = this.#shownOnceTags.values().next().value;
        if (oldest !== undefined) this.#shownOnceTags.delete(oldest);
      }
      this.#shownOnceTags.add(input.tag);
    }

    notification.show();
    return { shown: true };
  }

  dismiss(target: { tag?: string; sessionId?: string }): void {
    if (target.tag) {
      const existing = this.#active.get(target.tag);
      if (existing) {
        this.#active.delete(target.tag);
        try {
          existing.notification.close();
        } catch {
          // 忽略关闭失败。
        }
      }
    }
    if (target.sessionId) {
      const matched: Array<[string, NativeNotificationLike]> = [];
      for (const [key, entry] of this.#active) {
        if (entry.sessionId === target.sessionId) {
          matched.push([key, entry.notification]);
        }
      }
      for (const [key, notification] of matched) {
        this.#active.delete(key);
        try {
          notification.close();
        } catch {
          // 忽略关闭失败。
        }
      }
    }
  }

  closeAll(): void {
    const entries = Array.from(this.#active.values());
    this.#active.clear();
    for (const entry of entries) {
      try {
        entry.notification.close();
      } catch {
        // 忽略关闭失败。
      }
    }
  }
}
