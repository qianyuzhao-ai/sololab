import type { CodexConnection, v2 } from "@sololab/codex-protocol";
import type { BrowserEvent, ConsoleError } from "@sololab/desktop/api";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  CircleAlert,
  Globe,
  LoaderCircle,
  Play,
  Plus,
  RotateCw,
  Server,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import {
  BROWSER_PREFS_KEY,
  readBrowserPrefs,
  VIEWPORTS,
  type Viewport,
} from "../../lib/coding/browser-prefs.ts";
import {
  appendConsoleError,
  errorLocation,
  formatConsoleErrors,
} from "../../lib/coding/console-errors.ts";
import {
  LAUNCH_CONFIG_DIR,
  LAUNCH_CONFIG_PATH,
  type LaunchServer,
  normalizeAddress,
  parseLaunchConfig,
  serverCommand,
  serverUrl,
  splitCommandLine,
  upsertLaunchServer,
} from "../../lib/coding/launch-config.ts";
import { browserRequests, composerRequests } from "../../lib/coding/panel-requests.ts";
import { decodeFile, encodeText, joinPath } from "../../lib/coding/project-files.ts";
import {
  browserClearData,
  browserClose,
  browserGo,
  browserNavigate,
  browserOpen,
  browserReload,
  browserSetBounds,
  browserSetVisible,
  openInChrome,
  portOpen,
} from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

type BrowserTab = {
  id: string;
  url: string;
  title: string;
  loading: boolean;
  /** 这个标签当前页面的报错。跳到别的页面时清空。 */
  errors: ConsoleError[];
};

// 原生 WebView 叠在网页上面，会挡住菜单和弹窗。只要页面上有这些东西开着，就先把它藏起来。
const OVERLAY = '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]';
const SERVER_WAIT_MS = 90_000;
const PORT_POLL_MS = 1000;

/**
 * 内置浏览器：多标签，每个标签是 Rust 那边的一个原生子 WebView。
 * 这里只渲染外壳（标签、地址栏、空白占位），每帧把占位区域的位置同步给 Rust。
 */
export function CodingBrowserPanel({
  client,
  project,
  visible,
  onRunCommand,
  ...controls
}: {
  client: CodexConnection;
  project: string;
  visible: boolean;
  /** 在终端面板里新开一个标签跑命令（启动服务用）。 */
  onRunCommand: (title: string, command: string) => void;
} & CodingPanelControls) {
  const [prefs, setPrefs] = useState(readBrowserPrefs);
  useEffect(() => {
    try {
      localStorage.setItem(BROWSER_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // 存不了就只在这次生效。
    }
  }, [prefs]);
  // url 为空的是「新建标签页」：还没开网页，不建原生 WebView，显示本机服务列表。
  const [tabs, setTabs] = useState<BrowserTab[]>(() => [blankTab()]);
  const [active, setActive] = useState<string | undefined>(() => tabs[0]?.id);
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string>();
  const [starting, setStarting] = useState<string>();
  const [adding, setAdding] = useState(false);
  const placeholder = useRef<HTMLDivElement>(null);
  const created = useRef(new Set<string>());
  const sent = useRef(new Map<string, string>());
  const activeTab = tabs.find((tab) => tab.id === active);
  const activeRef = useRef(active);
  activeRef.current = active;

  const updateTab = (id: string, patch: Partial<BrowserTab>) =>
    setTabs((previous) => previous.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab)));

  /** 打开网址。当前是新建标签页就直接用它，否则新开一个标签。 */
  const openTab = (url: string) => {
    setError(undefined);
    setAddress(url);
    const current = tabs.find((tab) => tab.id === active);
    if (current && !current.url && !created.current.has(current.id)) {
      updateTab(current.id, { url, title: "", loading: true });
      return;
    }
    const tab = { id: crypto.randomUUID(), url, title: "", loading: true, errors: [] };
    setTabs((previous) => [...previous, tab]);
    setActive(tab.id);
  };

  const newTab = () => {
    const tab = blankTab();
    setTabs((previous) => [...previous, tab]);
    setActive(tab.id);
    setAddress("");
    setError(undefined);
  };
  const openTabRef = useRef(openTab);
  openTabRef.current = openTab;

  // 对话里点的链接、别处要求打开的网址。
  useEffect(
    () =>
      browserRequests.subscribe(({ url }) => {
        openTabRef.current(url);
        return true;
      }),
    [],
  );

  const closeTab = (id: string) => {
    void browserClose(id).catch(() => {});
    created.current.delete(id);
    sent.current.delete(id);
    setTabs((previous) => {
      const index = previous.findIndex((tab) => tab.id === id);
      const rest = previous.filter((tab) => tab.id !== id);
      // 关掉最后一个标签时留一个新建标签页。
      const next = rest.length ? rest : [blankTab()];
      if (active === id || !rest.length) {
        const neighbor = next[index] ?? next.at(-1);
        setActive(neighbor?.id);
        setAddress(neighbor?.url ?? "");
      }
      return next;
    });
  };

  // 卸载时关掉所有原生 WebView。
  useEffect(
    () => () => {
      for (const id of created.current) void browserClose(id).catch(() => {});
      created.current.clear();
    },
    [],
  );

  // 新标签：第一次需要显示时创建原生 WebView。
  // biome-ignore lint/correctness/useExhaustiveDependencies: updateTab 只调 setState；已建过的标签由 created 挡掉。
  useEffect(() => {
    if (!isDesktop || !activeTab?.url || created.current.has(activeTab.id)) return;
    const rect = placeholder.current?.getBoundingClientRect();
    if (!rect) return;
    const id = activeTab.id;
    created.current.add(id);
    const onEvent = (event: BrowserEvent) => {
      if (event.type === "load") {
        updateTab(id, { url: event.url, loading: event.loading });
        if (activeRef.current === id) setAddress(event.url);
      } else if (event.type === "title") updateTab(id, { title: event.title || "" });
      else if (event.type === "consoleError")
        setTabs((previous) =>
          previous.map((tab) =>
            tab.id === id ? { ...tab, errors: appendConsoleError(tab.errors, event.error) } : tab,
          ),
        );
      else if (event.type === "consoleCleared") updateTab(id, { errors: [] });
      else openTabRef.current(event.url);
    };
    const target = viewportRect(rect, prefs.viewport);
    void browserOpen(id, activeTab.url, target, onEvent).catch(() => {
      created.current.delete(id);
      setError("无法打开这个网址。");
    });
    sent.current.set(id, JSON.stringify({ ...target, visible: true }));
  }, [activeTab, prefs.viewport]);

  // 每帧对一次：当前标签显示在占位区域上，其余标签藏起来；有菜单、弹窗开着时全藏。
  useEffect(() => {
    if (!isDesktop) return;
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const rect = placeholder.current?.getBoundingClientRect();
      const blocked = Boolean(document.querySelector(OVERLAY));
      for (const id of created.current) {
        const show = visible && id === active && !blocked && rect && rect.width > 0;
        const target = show && rect ? viewportRect(rect, prefs.viewport) : undefined;
        const key = JSON.stringify(target ? { ...target, visible: true } : { visible: false });
        if (sent.current.get(id) === key) continue;
        const previous = sent.current.get(id);
        sent.current.set(id, key);
        if (target) {
          void browserSetBounds(id, target).catch(() => {});
          if (!previous?.includes('"visible":true'))
            void browserSetVisible(id, true).catch(() => {});
        } else void browserSetVisible(id, false).catch(() => {});
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [visible, active, prefs.viewport]);

  const navigate = (input: string) => {
    const url = normalizeAddress(input);
    if (!url) {
      setError("请输入网址，比如 localhost:5173。");
      return;
    }
    setError(undefined);
    if (!activeTab) return openTab(url);
    updateTab(activeTab.id, {
      url,
      loading: true,
      ...(created.current.has(activeTab.id) ? {} : { title: "" }),
    });
    setAddress(url);
    if (created.current.has(activeTab.id))
      void browserNavigate(activeTab.id, url).catch(() => setError("无法打开这个网址。"));
  };

  // 项目里配置的本机服务。
  const configKey = ["codex", "launch-config", project];
  const [menuOpen, setMenuOpen] = useState(false);
  const showingNewTab = visible && Boolean(activeTab) && !activeTab?.url;
  // 配置文件随时可能被人或 agent 改掉（比如让 Codex 帮忙写一份）。
  // 只要新建标签页或服务器菜单在看着，就隔几秒重读一次；打开菜单时也立刻读一次。
  const servers = useQuery({
    queryKey: configKey,
    retry: false,
    refetchOnMount: "always",
    refetchInterval: showingNewTab || menuOpen ? 3000 : false,
    queryFn: async () => {
      try {
        const result = await client.request<v2.FsReadFileResponse>("fs/readFile", {
          path: joinPath(project, LAUNCH_CONFIG_PATH),
        });
        const file = decodeFile(result.dataBase64);
        return file.kind === "text" ? parseLaunchConfig(file.text) : [];
      } catch {
        return [];
      }
    },
  });
  const running = useQuery({
    queryKey: ["codex", "launch-running", project, servers.data?.map((server) => server.port)],
    enabled: (menuOpen || showingNewTab) && isDesktop && Boolean(servers.data?.length),
    refetchInterval: menuOpen || showingNewTab ? 2000 : false,
    queryFn: async () => {
      const ports = new Set<number>();
      for (const server of servers.data ?? [])
        if (await portOpen(server.port)) ports.add(server.port);
      return ports;
    },
  });

  const startServer = async (server: LaunchServer) => {
    const url = serverUrl(server);
    const up = () => portOpen(server.port);
    if (await up()) return openTab(url);
    setStarting(server.name);
    onRunCommand(server.name, serverCommand(server));
    const deadline = Date.now() + SERVER_WAIT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, PORT_POLL_MS));
      if (await up()) {
        setStarting(undefined);
        return openTab(url);
      }
    }
    setStarting(undefined);
    setError(
      `「${server.name}」${SERVER_WAIT_MS / 1000} 秒内没有在端口 ${server.port} 上启动，看看终端里的输出。`,
    );
  };

  const saveServer = async (server: LaunchServer) => {
    const path = joinPath(project, LAUNCH_CONFIG_PATH);
    // 先读原文件，在它上面改，别把 Claude 那边写的东西冲掉。
    const current = await client
      .request<v2.FsReadFileResponse>("fs/readFile", { path })
      .then((result) => decodeFile(result.dataBase64))
      .catch(() => undefined);
    if (current && current.kind !== "text") throw new Error("配置文件不是文本");
    await client.request("fs/createDirectory", {
      path: joinPath(project, LAUNCH_CONFIG_DIR),
      recursive: true,
    });
    await client.request("fs/writeFile", {
      path,
      dataBase64: encodeText(upsertLaunchServer(current?.text, server)),
    });
    await servers.refetch();
  };

  const run = (action: () => Promise<unknown>, message: string) =>
    action().then(
      () => setError(undefined),
      () => setError(message),
    );

  return (
    <aside id="coding-browser" aria-label="浏览器" className="h-full min-h-0 bg-background">
      <div className="flex h-full min-h-0 flex-col">
        <CodingPanelHeader
          title="浏览器"
          {...controls}
          tabs={
            <>
              <div
                role="tablist"
                aria-label="浏览器标签"
                className="flex min-w-0 items-center gap-1 overflow-x-auto"
              >
                {tabs.map((tab) => (
                  <div
                    key={tab.id}
                    className={cn(
                      // 只剩一个标签时不显示关闭按钮，右边也不留空。
                      "flex max-w-48 shrink-0 items-center rounded-md",
                      tabs.length > 1 && "pr-1",
                      tab.id === active && "bg-accent",
                    )}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab.id === active}
                      title={tab.url || "新建标签页"}
                      onClick={() => {
                        setActive(tab.id);
                        setAddress(tab.url);
                      }}
                      className="flex h-6 min-w-0 items-center gap-1.5 px-2 text-sm outline-none focus-visible:underline"
                    >
                      {tab.loading && tab.url ? (
                        <LoaderCircle
                          aria-hidden="true"
                          className="size-3.5 shrink-0 animate-spin"
                        />
                      ) : (
                        <Globe aria-hidden="true" className="size-3.5 shrink-0" />
                      )}
                      <span className="truncate">{tabLabel(tab)}</span>
                    </button>
                    {tabs.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`关闭 ${tabLabel(tab)}`}
                        onClick={() => closeTab(tab.id)}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="新建标签页"
                onClick={newTab}
              >
                <Plus aria-hidden="true" />
              </Button>
            </>
          }
          actions={
            <DropdownMenu
              open={menuOpen}
              onOpenChange={(open) => {
                setMenuOpen(open);
                if (open) void servers.refetch();
              }}
            >
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label="本机服务"
                  title="本机服务"
                >
                  <Server aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>服务器</DropdownMenuLabel>
                {servers.data?.length ? (
                  servers.data.map((server) => {
                    const up = running.data?.has(server.port);
                    return (
                      <DropdownMenuItem
                        key={server.name}
                        disabled={!isDesktop || starting === server.name}
                        onSelect={() => void startServer(server)}
                        title={serverCommand(server)}
                      >
                        <span className="min-w-0 flex-1 truncate">{server.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {starting === server.name ? "启动中…" : up ? "运行中" : `:${server.port}`}
                        </span>
                        {starting === server.name ? (
                          <LoaderCircle aria-hidden="true" className="animate-spin" />
                        ) : up ? (
                          <Globe aria-hidden="true" />
                        ) : (
                          <Play aria-hidden="true" />
                        )}
                      </DropdownMenuItem>
                    );
                  })
                ) : (
                  <p className="px-2 py-1.5 text-sm text-muted-foreground">还没有配置服务。</p>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setAdding(true)}>添加服务器</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          }
          menu={
            <>
              <DropdownMenuItem
                disabled={!activeTab}
                onSelect={() => {
                  if (activeTab)
                    void run(() => openInChrome(activeTab.url), "无法在外部浏览器中打开。");
                }}
              >
                在 Google Chrome 中打开
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!activeTab}
                onSelect={() => {
                  if (activeTab)
                    void run(() => navigator.clipboard.writeText(activeTab.url), "复制失败。");
                }}
              >
                复制 URL
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  视口
                  <span className="flex-1 pl-4 text-right text-muted-foreground">
                    {VIEWPORTS.find((item) => item.value === prefs.viewport)?.label}
                  </span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup
                    value={prefs.viewport}
                    onValueChange={(value) =>
                      setPrefs((previous) => ({
                        ...previous,
                        viewport:
                          VIEWPORTS.find((item) => item.value === value)?.value ?? "responsive",
                      }))
                    }
                  >
                    {VIEWPORTS.map((item) => (
                      <DropdownMenuRadioItem key={item.value} value={item.value}>
                        <span className="flex-1">{item.label}</span>
                        {item.note && (
                          <span className="pl-4 text-xs text-muted-foreground">{item.note}</span>
                        )}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={prefs.openLinksInBrowser}
                onCheckedChange={(checked) =>
                  setPrefs((previous) => ({ ...previous, openLinksInBrowser: checked === true }))
                }
              >
                在内置浏览器中打开链接
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                disabled={!activeTab}
                onSelect={() => {
                  if (activeTab)
                    void browserClearData()
                      .then(() => {
                        setError(undefined);
                        void browserReload(activeTab.id);
                      })
                      .catch((reason: unknown) =>
                        setError(
                          reason instanceof Error || typeof reason === "string"
                            ? String(reason instanceof Error ? reason.message : reason)
                            : "清除浏览数据失败。",
                        ),
                      );
                }}
              >
                清除浏览数据
              </DropdownMenuItem>
            </>
          }
        />
        <form
          className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2"
          onSubmit={(event) => {
            event.preventDefault();
            navigate(address);
          }}
        >
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="后退"
            disabled={!activeTab?.url}
            onClick={() => activeTab && void browserGo(activeTab.id, -1)}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="前进"
            disabled={!activeTab?.url}
            onClick={() => activeTab && void browserGo(activeTab.id, 1)}
          >
            <ArrowRight aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="重新加载"
            disabled={!activeTab?.url}
            onClick={() => activeTab && void browserReload(activeTab.id)}
          >
            <RotateCw aria-hidden="true" />
          </Button>
          <input
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            placeholder="输入 URL"
            aria-label="网址"
            spellCheck={false}
            className="h-7 min-w-0 flex-1 rounded-md bg-muted px-3 text-center text-sm outline-none focus:text-left focus-visible:ring-2 focus-visible:ring-ring"
          />
          {activeTab && activeTab.errors.length > 0 && (
            <ConsoleErrors
              errors={activeTab.errors}
              onSend={(errors) =>
                composerRequests.send({ project, text: formatConsoleErrors(errors) })
              }
              onClear={() => updateTab(activeTab.id, { errors: [] })}
            />
          )}
        </form>
        {error && (
          <p
            role="alert"
            className="shrink-0 border-b border-border px-3 py-1.5 text-sm text-destructive"
          >
            {error}
          </p>
        )}
        <div ref={placeholder} className="relative min-h-0 flex-1 bg-muted/40">
          {!isDesktop ? (
            <BrowserNote>内置浏览器只在 Mac App 里可用。</BrowserNote>
          ) : !activeTab?.url ? (
            <NewTabPage
              servers={servers.data ?? []}
              running={running.data}
              starting={starting}
              onStart={(server) => void startServer(server)}
              onAdd={() => setAdding(true)}
            />
          ) : null}
        </div>
      </div>
      <AddServerDialog
        open={adding}
        onOpenChange={setAdding}
        onSave={(server) => saveServer(server)}
      />
    </aside>
  );
}

/**
 * 地址栏右边的报错角标：显示当前页面的报错数，点开是列表。
 * 「发给 Codex」只是填进输入框，不直接发：要不要打断 Codex 手上的活，由人决定。
 * 弹出层是 dialog，开着的时候原生网页视图会藏起来（见上面的 OVERLAY），不会挡住它。
 */
function ConsoleErrors({
  errors,
  onSend,
  onClear,
}: {
  errors: ConsoleError[];
  onSend: (errors: ConsoleError[]) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const send = (selected: ConsoleError[]) => {
    onSend(selected);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-label={`页面有 ${errors.length} 个报错`}
          className="shrink-0 gap-1 text-destructive hover:text-destructive"
        >
          <CircleAlert aria-hidden="true" />
          {errors.length}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-96 flex-col gap-2 p-2">
        <div className="flex items-center gap-2 px-1">
          <h2 className="m-0 flex-1 text-sm font-medium">页面报错</h2>
          <Button type="button" size="xs" variant="ghost" onClick={onClear}>
            清空
          </Button>
          <Button type="button" size="xs" onClick={() => send(errors)}>
            全部发给 Codex
          </Button>
        </div>
        <ul aria-label="页面报错" className="flex max-h-80 flex-col gap-1 overflow-y-auto">
          {errors.map((error, index) => {
            const location = errorLocation(error);
            return (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: 报错只会往后加或整体清空，下标就是稳定的。
                key={index}
                className="flex items-start gap-2 rounded-md p-2 hover:bg-muted"
              >
                <div data-selectable className="min-w-0 flex-1">
                  <p className="m-0 line-clamp-3 font-mono text-xs break-all whitespace-pre-wrap">
                    {error.message}
                  </p>
                  {location && (
                    <p className="m-0 mt-1 truncate text-xs text-muted-foreground">{location}</p>
                  )}
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => send([error])}
                >
                  发给 Codex
                </Button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function blankTab(): BrowserTab {
  return { id: crypto.randomUUID(), url: "", title: "", loading: false, errors: [] };
}

function tabLabel(tab: BrowserTab) {
  return tab.url ? tab.title || hostOf(tab.url) : "新建标签页";
}

/** 新建标签页：列出项目配置的本机服务，点右边的按钮启动（已经在跑就直接打开）。 */
function NewTabPage({
  servers,
  running,
  starting,
  onStart,
  onAdd,
}: {
  servers: LaunchServer[];
  running?: Set<number>;
  starting?: string;
  onStart: (server: LaunchServer) => void;
  onAdd: () => void;
}) {
  return (
    <div className="flex h-full flex-col items-center px-6">
      <div className="flex w-full flex-1 items-center justify-center py-6">
        {servers.length ? (
          <ul
            aria-label="本机服务"
            className="w-full max-w-md overflow-hidden rounded-lg border border-border bg-background"
          >
            {servers.map((server) => {
              const isStarting = starting === server.name;
              const isRunning = running?.has(server.port);
              return (
                <li
                  key={server.name}
                  className="flex h-12 items-center gap-3 border-b border-border px-3 last:border-b-0"
                >
                  <Server aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-sm" title={serverCommand(server)}>
                    {server.name}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {isStarting ? "启动中…" : isRunning ? "运行中" : `:${server.port}`}
                  </span>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="secondary"
                    aria-label={isRunning ? `打开 ${server.name}` : `启动 ${server.name}`}
                    title={isRunning ? "打开" : "启动"}
                    disabled={isStarting}
                    onClick={() => onStart(server)}
                  >
                    {isStarting ? (
                      <LoaderCircle aria-hidden="true" className="animate-spin" />
                    ) : isRunning ? (
                      <Globe aria-hidden="true" />
                    ) : (
                      <Play aria-hidden="true" />
                    )}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center">
            <Server aria-hidden="true" className="size-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">这个项目还没有配置本机服务。</p>
            <Button type="button" size="sm" variant="outline" onClick={onAdd}>
              <Plus aria-hidden="true" />
              添加服务器
            </Button>
          </div>
        )}
      </div>
      <p className="shrink-0 pb-6 text-center text-sm text-muted-foreground">
        运行服务器以预览你的应用，或输入 URL。
        <br />在 <code className="font-mono">{LAUNCH_CONFIG_PATH}</code> 中编辑此列表。
      </p>
    </div>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/** 视口预设：固定大小，居中放在占位区域里；放不下就按区域大小截。 */
function viewportRect(rect: DOMRect, viewport: Viewport) {
  const size = VIEWPORTS.find((item) => item.value === viewport)?.size;
  const width = size ? Math.min(size[0], rect.width) : rect.width;
  const height = size ? Math.min(size[1], rect.height) : rect.height;
  return {
    x: Math.round(rect.left + (rect.width - width) / 2),
    y: Math.round(rect.top + (rect.height - height) / 2),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function BrowserNote({ children }: { children: string }) {
  return (
    <p className="flex h-full items-center justify-center px-6 text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function AddServerDialog({
  open,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (server: LaunchServer) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [port, setPort] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName("");
    setCommand("");
    setPort("");
    setError(undefined);
  }, [open]);

  const submit = async () => {
    const [runtimeExecutable, ...runtimeArgs] = splitCommandLine(command);
    const portNumber = Number(port);
    if (!name.trim()) return setError("写一个名字。");
    if (!runtimeExecutable) return setError("写启动命令，比如 pnpm dev。");
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535)
      return setError("端口要是 1 到 65535 之间的整数。");
    setSaving(true);
    try {
      await onSave({ name: name.trim(), runtimeExecutable, runtimeArgs, port: portNumber });
      onOpenChange(false);
    } catch {
      setError(`保存失败，写不进 ${LAUNCH_CONFIG_PATH}。`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="添加服务器"
      description={`保存在项目的 ${LAUNCH_CONFIG_PATH} 里。启动时在终端面板新开一个标签跑这条命令。`}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button type="submit" form="add-server" disabled={saving}>
            保存
          </Button>
        </>
      }
    >
      <form
        id="add-server"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <TextField
          label="名字"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="dev"
        />
        <TextField
          label="启动命令"
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          placeholder="pnpm dev"
          helper="在项目根目录执行。"
          spellCheck={false}
        />
        <TextField
          label="端口"
          value={port}
          onChange={(event) => setPort(event.target.value)}
          placeholder="5173"
          inputMode="numeric"
          error={error}
        />
      </form>
    </Dialog>
  );
}
