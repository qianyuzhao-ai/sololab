import { Channel, invoke } from "@tauri-apps/api/core";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs.tsx";
import { terminalRequests } from "../../lib/coding/panel-requests.ts";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

type TerminalEvent = { type: "output"; bytes: number[] } | { type: "closed"; code: number | null };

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

type TerminalTab = { id: number; attempt: number; title?: string; command?: string };

function revealTab(trigger: HTMLButtonElement | null) {
  trigger?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export default function CodingTerminal({
  project,
  visible,
  ...controls
}: { project: string; visible: boolean } & CodingPanelControls) {
  const [tabs, setTabs] = useState<TerminalTab[]>([{ id: 1, attempt: 0 }]);
  const [selected, setSelected] = useState(1);
  const [settings, setSettings] = useState(readTerminalSettings);

  useEffect(() => {
    try {
      localStorage.setItem(terminalSettingsKey, JSON.stringify(settings));
    } catch {
      // 存储不可用时，设置仍应用到当前终端。
    }
  }, [settings]);
  const nextId = useRef(2);

  function addTab(run?: { title: string; command: string }) {
    const id = nextId.current++;
    setTabs((current) => [...current, { id, attempt: 0, ...run }]);
    setSelected(id);
  }

  // 别的面板（比如内置浏览器启动服务）要在这个项目里跑命令时，开一个新标签去跑。
  // biome-ignore lint/correctness/useExhaustiveDependencies: addTab 只用到 ref 和 setState，订阅一次即可。
  useEffect(
    () =>
      terminalRequests.subscribe((request) => {
        if (request.project !== project) return false;
        addTab({ title: request.title, command: request.command });
        return true;
      }),
    [project],
  );

  function closeTab(id: number) {
    const index = tabs.findIndex((tab) => tab.id === id);
    const remaining = tabs.filter((tab) => tab.id !== id);
    const neighbor = remaining[index] ?? remaining.at(-1);
    if (!neighbor) {
      controls.onClose();
      return;
    }
    setTabs(remaining);
    if (selected === id) setSelected(neighbor.id);
  }

  const header = (
    <CodingPanelHeader
      title="终端"
      closeLabel="隐藏终端面板"
      {...controls}
      tabs={
        <>
          <TabsList
            aria-label="终端标签"
            className="min-w-0 justify-start gap-1 overflow-x-auto bg-transparent p-0"
          >
            {tabs.map(({ id, title }) => (
              <div
                key={id}
                className={`flex shrink-0 items-center rounded-md pr-1 ${selected === id ? "bg-accent" : ""}`}
              >
                <TabsTrigger
                  ref={selected === id ? revealTab : undefined}
                  value={String(id)}
                  className="px-2 font-normal data-active:bg-transparent! data-active:shadow-none! data-active:not-focus-visible:border-transparent!"
                  onKeyDown={(event) => {
                    if (event.key !== "Delete" || tabs.length === 1) return;
                    event.preventDefault();
                    closeTab(id);
                  }}
                >
                  {title ?? (tabs.length === 1 ? "终端" : `终端 ${id}`)}
                </TabsTrigger>
                {tabs.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`关闭${title ?? `终端 ${id}`}`}
                    onClick={() => closeTab(id)}
                  >
                    <X aria-hidden="true" />
                  </Button>
                )}
              </div>
            ))}
          </TabsList>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="新建终端"
            onClick={() => addTab()}
          >
            <Plus aria-hidden="true" />
          </Button>
        </>
      }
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
          <DropdownMenuItem
            onSelect={() =>
              setTabs((current) =>
                current.map((tab) =>
                  tab.id === selected ? { ...tab, attempt: tab.attempt + 1 } : tab,
                ),
              )
            }
          >
            重新启动当前终端
          </DropdownMenuItem>
        </>
      }
    />
  );

  return (
    <Tabs
      id="coding-terminal"
      aria-label="内置终端"
      value={String(selected)}
      onValueChange={(value) => setSelected(Number(value))}
      activationMode="manual"
      className="h-full min-h-0 min-w-0 gap-0 bg-background"
    >
      {header}
      {tabs.map(({ id, attempt, command }) => (
        <TabsContent
          key={id}
          value={String(id)}
          forceMount
          className="min-h-0 min-w-0 data-[state=inactive]:hidden"
        >
          <TerminalSession
            key={attempt}
            project={project}
            command={command}
            active={visible && id === selected}
            settings={settings}
          />
        </TabsContent>
      ))}
    </Tabs>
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
      const foreground = styles.getPropertyValue("--sl-color-foreground").trim();
      terminal.options.theme = {
        foreground,
        cursor: foreground,
        background: styles.getPropertyValue("--sl-color-background").trim(),
      };
    };
    theme();
    const themeObserver = new MutationObserver(theme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    const colorScheme = matchMedia("(prefers-color-scheme: dark)");
    colorScheme.addEventListener("change", theme);

    let disposed = false;
    let ready = false;
    let exited = false;
    const events = new Channel<TerminalEvent>();
    events.onmessage = (event) => {
      if (disposed) return;
      if (event.type === "output") {
        terminal.write(Uint8Array.from(event.bytes));
      } else {
        exited = true;
        ready = false;
        setStatus(event.code == null ? "终端已退出" : `终端已退出 · ${event.code}`);
      }
    };

    let writes = Promise.resolve();
    const send = (bytes: Uint8Array) => {
      writes = writes
        .then(async () => {
          if (ready && !disposed) await invoke("terminal_write", { id, bytes: Array.from(bytes) });
        })
        .catch(() => {
          if (disposed || exited) return;
          ready = false;
          setStatus("无法写入终端");
        });
    };
    const encoder = new TextEncoder();
    terminal.onData((data) => send(encoder.encode(data)));
    terminal.onBinary((data) =>
      send(Uint8Array.from(data, (character) => character.charCodeAt(0))),
    );
    terminal.onResize(({ cols, rows }) => {
      if (ready && !disposed) void invoke("terminal_resize", { id, cols, rows }).catch(() => {});
    });

    const observer = new ResizeObserver(() => {
      if (element.clientWidth && element.clientHeight) fit.fit();
    });
    observer.observe(element);
    fit.fit();
    void invoke("terminal_start", {
      id,
      cwd: project,
      cols: terminal.cols,
      rows: terminal.rows,
      events,
    })
      .then(() => {
        if (disposed) {
          void invoke("terminal_stop", { id }).catch(() => {});
          return;
        }
        if (exited) return;
        ready = true;
        setStatus("");
        void invoke("terminal_resize", { id, cols: terminal.cols, rows: terminal.rows }).catch(
          () => {},
        );
        if (command) send(encoder.encode(`${command}\r`));
      })
      .catch(() => {
        if (disposed) return;
        setStatus("无法启动终端，请确认项目目录可用。");
      });
    return () => {
      disposed = true;
      events.onmessage = () => {};
      observer.disconnect();
      themeObserver.disconnect();
      colorScheme.removeEventListener("change", theme);
      terminalRef.current = null;
      terminal.dispose();
      void invoke("terminal_stop", { id }).catch(() => {});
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
