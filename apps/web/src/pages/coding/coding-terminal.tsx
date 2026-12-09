import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import {
  type TerminalEvent,
  terminalResize,
  terminalStart,
  terminalStop,
  terminalWrite,
} from "../../lib/desktop.ts";
import { formatLocaleNumber, type MessageKey, useT } from "../../lib/i18n/index.ts";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

const terminalSettingsKey = "sololab.coding.terminalSettings";
const cursorStyleLabelKeys = {
  block: "coding.terminal.cursor.block",
  underline: "coding.terminal.cursor.underline",
  bar: "coding.terminal.cursor.bar",
} as const satisfies Record<string, MessageKey>;
const cursorStyleOptions = ["block", "underline", "bar"] as const;
const scrollbackOptions = [1000, 5000, 10000, 50000];

type TerminalSettings = {
  cursorStyle: keyof typeof cursorStyleLabelKeys;
  cursorBlink: boolean;
  copyOnSelect: boolean;
  scrollback: number;
};

type TerminalStatus =
  | { kind: "starting" }
  | { kind: "exited"; code?: number | null }
  | { kind: "writeError" }
  | { kind: "startError" }
  | null;

const defaultSettings: TerminalSettings = {
  cursorStyle: "block",
  cursorBlink: true,
  copyOnSelect: false,
  scrollback: 10000,
};

function readTerminalSettings(): TerminalSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(terminalSettingsKey) ?? "null");
    return {
      cursorStyle:
        stored?.cursorStyle === "underline" || stored?.cursorStyle === "bar"
          ? stored.cursorStyle
          : defaultSettings.cursorStyle,
      cursorBlink: typeof stored?.cursorBlink === "boolean" ? stored.cursorBlink : true,
      copyOnSelect: stored?.copyOnSelect === true,
      scrollback: scrollbackOptions.includes(stored?.scrollback)
        ? stored.scrollback
        : defaultSettings.scrollback,
    };
  } catch {
    return defaultSettings;
  }
}

const settingsListeners = new Set<(next: TerminalSettings) => void>();

function useTerminalSettings() {
  const [settings, setSettings] = useState(readTerminalSettings);

  useEffect(() => {
    settingsListeners.add(setSettings);
    return () => {
      settingsListeners.delete(setSettings);
    };
  }, []);

  const updateSettings = (updater: (current: TerminalSettings) => TerminalSettings) => {
    const next = updater(settings);
    try {
      localStorage.setItem(terminalSettingsKey, JSON.stringify(next));
    } catch {
      // 存储不可用时，设置仍应用到当前终端。
    }
    for (const listener of settingsListeners) listener(next);
  };

  return [settings, updateSettings] as const;
}

export default function CodingTerminal({
  project,
  command,
  visible,
  showHeader = true,
  headerTabs,
  ...controls
}: {
  project: string;
  command?: string;
  visible: boolean;
  showHeader?: boolean;
  headerTabs?: ReactNode;
} & CodingPanelControls) {
  const { t, locale } = useT();
  const [attempt, setAttempt] = useState(0);
  const [settings, setSettings] = useTerminalSettings();

  const header = showHeader ? (
    <CodingPanelHeader
      title={t("coding.terminal.title")}
      closeLabel={t("coding.panelHeader.collapseRight")}
      {...controls}
      tabs={headerTabs}
      menu={
        <>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-4">
              {t("coding.terminal.cursorStyle")}
              <span className="ml-auto text-muted-foreground">
                {t(cursorStyleLabelKeys[settings.cursorStyle])}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-max">
              <DropdownMenuRadioGroup value={settings.cursorStyle}>
                {cursorStyleOptions.map((value) => (
                  <DropdownMenuRadioItem
                    key={value}
                    value={value}
                    onSelect={() => setSettings((current) => ({ ...current, cursorStyle: value }))}
                  >
                    {t(cursorStyleLabelKeys[value])}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuCheckboxItem
            checked={settings.cursorBlink}
            onCheckedChange={(cursorBlink) =>
              setSettings((current) => ({ ...current, cursorBlink }))
            }
          >
            {t("coding.terminal.cursorBlink")}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={settings.copyOnSelect}
            onCheckedChange={(copyOnSelect) =>
              setSettings((current) => ({ ...current, copyOnSelect }))
            }
          >
            {t("coding.terminal.copyOnSelect")}
          </DropdownMenuCheckboxItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-4">
              {t("coding.terminal.scrollback")}
              <span className="ml-auto text-muted-foreground">
                {t("coding.terminal.scrollbackRows", {
                  rows: formatLocaleNumber(settings.scrollback, undefined, locale),
                })}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-max">
              <DropdownMenuRadioGroup value={String(settings.scrollback)}>
                {scrollbackOptions.map((scrollback) => (
                  <DropdownMenuRadioItem
                    key={scrollback}
                    value={String(scrollback)}
                    onSelect={() => setSettings((current) => ({ ...current, scrollback }))}
                  >
                    {t("coding.terminal.scrollbackRows", {
                      rows: formatLocaleNumber(scrollback, undefined, locale),
                    })}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setAttempt((n) => n + 1)}>
            {t("coding.terminal.restart")}
          </DropdownMenuItem>
        </>
      }
    />
  ) : null;

  return (
    <div
      id={showHeader ? "coding-terminal" : undefined}
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
    >
      {header}
      <div className="min-h-0 min-w-0 flex-1">
        <TerminalSession
          key={attempt}
          project={project}
          command={command}
          active={visible}
          settings={settings}
        />
      </div>
    </div>
  );
}

function TerminalSession({
  project,
  command,
  active,
  settings,
}: {
  project: string;
  /** 终端起来后自动输入并回车的命令。 */
  command?: string;
  active: boolean;
  settings: TerminalSettings;
}) {
  const { t } = useT();
  const host = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [status, setStatus] = useState<TerminalStatus>({ kind: "starting" });

  // biome-ignore lint/correctness/useExhaustiveDependencies: 命令只在终端启动时跑一次，之后变了也不重跑。
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const id = crypto.randomUUID();
    const terminal = new Terminal({
      fontFamily:
        'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace)',
      fontSize: 13,
      lineHeight: 1.35,
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(element);
    terminalRef.current = terminal;
    const theme = () => {
      const styles = getComputedStyle(element);
      const foreground = styles.getPropertyValue("--foreground").trim();
      const dark = document.documentElement.classList.contains("dark");
      terminal.options.theme = {
        foreground,
        cursor: foreground,
        background: styles.getPropertyValue("--background").trim(),
        selectionBackground: dark ? "rgba(255, 255, 255, 0.16)" : "rgba(0, 0, 0, 0.12)",
      };
    };
    theme();
    const themeObserver = new MutationObserver(theme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    const colorScheme = matchMedia("(prefers-color-scheme: dark)");
    colorScheme.addEventListener("change", theme);

    let disposed = false;
    let ready = false;
    let exited = false;
    const onEvent = (event: TerminalEvent) => {
      if (disposed) return;
      if (event.type === "output") {
        terminal.write(event.data);
      } else {
        exited = true;
        ready = false;
        setStatus({ kind: "exited", code: event.code });
      }
    };

    let writes = Promise.resolve();
    const send = (data: string | Uint8Array) => {
      writes = writes
        .then(async () => {
          if (ready && !disposed) await terminalWrite(id, data);
        })
        .catch(() => {
          if (disposed || exited) return;
          ready = false;
          setStatus({ kind: "writeError" });
        });
    };
    terminal.onData((data) => send(data));
    terminal.onBinary((data) =>
      send(Uint8Array.from(data, (character) => character.charCodeAt(0))),
    );
    terminal.onResize(({ cols, rows }) => {
      if (ready && !disposed) void terminalResize(id, cols, rows).catch(() => {});
    });

    const observer = new ResizeObserver(() => {
      if (element.clientWidth && element.clientHeight) fit.fit();
    });
    observer.observe(element);
    fit.fit();
    void terminalStart(id, project, terminal.cols, terminal.rows, onEvent)
      .then(() => {
        if (disposed) {
          void terminalStop(id).catch(() => {});
          return;
        }
        if (exited) return;
        ready = true;
        setStatus(null);
        void terminalResize(id, terminal.cols, terminal.rows).catch(() => {});
        if (command) send(`${command}\r`);
      })
      .catch(() => {
        if (disposed) return;
        setStatus({ kind: "startError" });
      });
    return () => {
      disposed = true;
      observer.disconnect();
      themeObserver.disconnect();
      colorScheme.removeEventListener("change", theme);
      terminalRef.current = null;
      terminal.dispose();
      void terminalStop(id).catch(() => {});
    };
  }, [project]);

  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal) return;
    terminal.options = {
      cursorStyle: settings.cursorStyle,
      cursorBlink: settings.cursorBlink,
      scrollback: settings.scrollback,
    };
  }, [settings]);

  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal || !active || !settings.copyOnSelect) return;
    const listener = terminal.onSelectionChange(() => {
      const selection = terminal.getSelection();
      if (!selection) return;
      if (!navigator.clipboard) {
        setCopyFailed(true);
        return;
      }
      void navigator.clipboard.writeText(selection).then(
        () => setCopyFailed(false),
        () => setCopyFailed(true),
      );
    });
    return () => listener.dispose();
  }, [active, settings.copyOnSelect]);

  useEffect(() => {
    if (active) terminalRef.current?.focus();
  }, [active]);

  const statusText = status
    ? status.kind === "starting"
      ? t("coding.terminal.starting")
      : status.kind === "exited"
        ? status.code == null
          ? t("coding.terminal.exited")
          : t("coding.terminal.exitedWithCode", { code: status.code })
        : status.kind === "writeError"
          ? t("coding.terminal.writeError")
          : t("coding.terminal.startError")
    : "";

  return (
    <div className="flex h-full min-h-0 flex-col">
      {(statusText || (settings.copyOnSelect && copyFailed)) && (
        <p role="status" className="px-3 pt-2 text-xs text-muted-foreground">
          {statusText || t("coding.terminal.copyError")}
        </p>
      )}
      <div ref={host} className="min-h-0 min-w-0 flex-1 overflow-hidden px-3 py-2" />
    </div>
  );
}
