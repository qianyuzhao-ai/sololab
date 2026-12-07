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
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

const terminalSettingsKey = "sololab.coding.terminalSettings";
const cursorStyles = { block: "方块", underline: "下划线", bar: "竖线" };
const cursorStyleOptions = ["block", "underline", "bar"] as const;
const scrollbackOptions = [1000, 5000, 10000, 50000];
const formatRows = new Intl.NumberFormat("zh-CN");

type TerminalSettings = {
  cursorStyle: keyof typeof cursorStyles;
  cursorBlink: boolean;
  copyOnSelect: boolean;
  scrollback: number;
};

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
  const [attempt, setAttempt] = useState(0);
  const [settings, setSettings] = useTerminalSettings();

  const header = showHeader ? (
    <CodingPanelHeader
      title="终端"
      closeLabel="收起右边栏"
      {...controls}
      tabs={headerTabs}
      menu={
        <>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-4">
              光标样式
              <span className="ml-auto text-muted-foreground">
                {cursorStyles[settings.cursorStyle]}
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
                    {cursorStyles[value]}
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
            光标闪烁
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={settings.copyOnSelect}
            onCheckedChange={(copyOnSelect) =>
              setSettings((current) => ({ ...current, copyOnSelect }))
            }
          >
            选中即复制
          </DropdownMenuCheckboxItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-4">
              回滚缓冲区
              <span className="ml-auto text-muted-foreground">
                {formatRows.format(settings.scrollback)} 行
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
                    {formatRows.format(scrollback)} 行
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setAttempt((n) => n + 1)}>
            重新启动当前终端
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
  const host = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [status, setStatus] = useState("正在启动终端…");

  // biome-ignore lint/correctness/useExhaustiveDependencies: 命令只在终端启动时跑一次，之后变了也不重跑。
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const id = crypto.randomUUID();
    const terminal = new Terminal();
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(element);
    terminalRef.current = terminal;
    const theme = () => {
      const styles = getComputedStyle(element);
      const foreground = styles.getPropertyValue("--foreground").trim();
      terminal.options.theme = {
        foreground,
        cursor: foreground,
        background: styles.getPropertyValue("--background").trim(),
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
        setStatus(event.code == null ? "终端已退出" : `终端已退出 · ${event.code}`);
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
          setStatus("无法写入终端");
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
        setStatus("");
        void terminalResize(id, terminal.cols, terminal.rows).catch(() => {});
        if (command) send(`${command}\r`);
      })
      .catch(() => {
        if (disposed) return;
        setStatus("无法启动终端，请确认项目目录可用。");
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

  return (
    <div className="flex h-full min-h-0 flex-col">
      {(status || (settings.copyOnSelect && copyFailed)) && (
        <p role="status" className="px-3 pt-2 text-xs text-muted-foreground">
          {status || "无法复制选中的终端文本。"}
        </p>
      )}
      <div ref={host} className="min-h-0 min-w-0 flex-1 overflow-hidden p-2" />
    </div>
  );
}
