import type { BrowserEvent, BrowserRect, ConsoleError } from "@sololab/desktop/api";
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
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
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
import { isRectBlockedByOverlays } from "../../lib/coding/browser-overlay.ts";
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
import { composerRequests } from "../../lib/coding/panel-requests.ts";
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
  createWorkspaceDirectory,
  openInChrome,
  portOpen,
  readWorkspaceFile,
  writeWorkspaceFile,
} from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

const SERVER_WAIT_MS = 90_000;
const PORT_POLL_MS = 1000;

/**
 * 内置浏览器：单个标签页，对应 Rust 那边的一个原生子 WebView。
 * 这里只渲染外壳（地址栏、空白占位），每帧把占位区域的位置同步给 Rust。
 */
export function CodingBrowserPanel({
  tabId,
  project,
  initialUrl,
  visible,
  showHeader = true,
  headerTabs,
  onRunCommand,
  onOpenUrl,
  onMetaChange,
  ...controls
}: {
  tabId: string;
  project?: string;
  initialUrl?: string;
  visible: boolean;
  showHeader?: boolean;
  headerTabs?: ReactNode;
  /** 在终端面板里新开一个标签跑命令（启动服务用）。 */
  onRunCommand?: (title: string, command: string) => void;
  /** 网页内请求新开标签时由外层面板创建新标签。 */
  onOpenUrl?: (url: string) => void;
  /** 同步当前标签的网址、标题、加载状态给外层标签栏。 */
  onMetaChange?: (meta: { url: string; title: string; loading: boolean }) => void;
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
  const [url, setUrl] = useState(initialUrl ?? "");
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(Boolean(initialUrl));
  const [errors, setErrors] = useState<ConsoleError[]>([]);
  const [address, setAddress] = useState(initialUrl ?? "");
  const [error, setError] = useState<string>();
  const [starting, setStarting] = useState<string>();
  const [adding, setAdding] = useState(false);
  const placeholder = useRef<HTMLDivElement>(null);
  const created = useRef(false);
  const opening = useRef(false);
  const mountedRef = useRef(true);
  const sent = useRef<string>(undefined);
  const onOpenUrlRef = useRef(onOpenUrl);
  onOpenUrlRef.current = onOpenUrl;
  const onMetaChangeRef = useRef(onMetaChange);
  onMetaChangeRef.current = onMetaChange;

  useEffect(() => {
    onMetaChangeRef.current?.({ url, title, loading });
  }, [url, title, loading]);

  const openUrl = (nextUrl: string) => {
    setError(undefined);
    setAddress(nextUrl);
    setUrl(nextUrl);
    setTitle("");
    setLoading(true);
    setErrors([]);
    if (created.current) {
      void browserNavigate(tabId, nextUrl).catch(() => setError("无法打开这个网址。"));
    }
  };
  const openUrlRef = useRef(openUrl);
  openUrlRef.current = openUrl;

  const lastInitialUrl = useRef(initialUrl);
  useEffect(() => {
    if (!initialUrl || initialUrl === lastInitialUrl.current) return;
    lastInitialUrl.current = initialUrl;
    openUrlRef.current(initialUrl);
  }, [initialUrl]);

  const onEventRef = useRef<(event: BrowserEvent) => void>(null);
  onEventRef.current = (event: BrowserEvent) => {
    if (event.type === "load") {
      setUrl(event.url);
      setLoading(event.loading);
      setAddress(event.url);
    } else if (event.type === "title") {
      setTitle(event.title || "");
    } else if (event.type === "consoleError") {
      setErrors((previous) => appendConsoleError(previous, event.error));
    } else if (event.type === "consoleCleared") {
      setErrors([]);
    } else if (onOpenUrlRef.current) {
      onOpenUrlRef.current(event.url);
    } else {
      openUrlRef.current(event.url);
    }
  };

  const openNativeRef = useRef<(target: BrowserRect) => void>(null);
  openNativeRef.current = (target: BrowserRect) => {
    if (!url || created.current || opening.current) return;
    opening.current = true;
    sent.current = JSON.stringify({ ...target, visible: true });
    void browserOpen(tabId, url, target, (event) => onEventRef.current?.(event))
      .then(() => {
        opening.current = false;
        if (!mountedRef.current) {
          void browserClose(tabId).catch(() => {});
          return;
        }
        created.current = true;
      })
      .catch(() => {
        opening.current = false;
        if (mountedRef.current) setError("无法打开这个网址。");
      });
  };

  // 卸载时关掉原生 WebView。
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (created.current) {
        void browserClose(tabId).catch(() => {});
        created.current = false;
      }
    };
  }, [tabId]);

  // 每帧对一次：显示在占位区域上；不可见或有浮层真的叠到浏览器区域上时藏起来；初次展开有宽度时创建原生视图。
  useEffect(() => {
    if (!isDesktop) return;
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const rect = placeholder.current?.getBoundingClientRect();
      const targetRect =
        rect && rect.width > 0 && rect.height > 0 ? viewportRect(rect, prefs.viewport) : undefined;
      const blocked = Boolean(targetRect && isRectBlockedByOverlays(targetRect));
      const show = Boolean(visible && targetRect && !blocked);
      if (!created.current) {
        if (show && url && targetRect) {
          openNativeRef.current?.(targetRect);
        }
        return;
      }
      const target = show ? targetRect : undefined;
      const key = JSON.stringify(target ? { ...target, visible: true } : { visible: false });
      if (sent.current === key) return;
      const previous = sent.current;
      sent.current = key;
      if (target) {
        void browserSetBounds(tabId, target).catch(() => {});
        if (!previous?.includes('"visible":true'))
          void browserSetVisible(tabId, true).catch(() => {});
      } else {
        void browserSetVisible(tabId, false).catch(() => {});
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [tabId, visible, url, prefs.viewport]);

  const navigate = (input: string) => {
    const nextUrl = normalizeAddress(input);
    if (!nextUrl) {
      setError("请输入网址，比如 localhost:5173。");
      return;
    }
    setError(undefined);
    setUrl(nextUrl);
    setLoading(true);
    setErrors([]);
    if (!created.current) setTitle("");
    setAddress(nextUrl);
    if (created.current) {
      void browserNavigate(tabId, nextUrl).catch(() => setError("无法打开这个网址。"));
    }
  };

  // 项目里配置的本机服务。
  const configKey = ["workspace", "launch-config", project ?? ""];
  const [menuOpen, setMenuOpen] = useState(false);
  const showingNewTab = visible && !url;
  // 配置文件随时可能被人或 agent 改掉。
  // 只要新建标签页或服务器菜单在看着，就隔几秒重读一次；打开菜单时也立刻读一次。
  const servers = useQuery({
    queryKey: configKey,
    enabled: isDesktop && Boolean(project),
    retry: false,
    refetchOnMount: "always",
    refetchInterval: showingNewTab || menuOpen ? 3000 : false,
    queryFn: async () => {
      if (!project) return [];
      try {
        const result = await readWorkspaceFile(joinPath(project, LAUNCH_CONFIG_PATH));
        const file = decodeFile(result.dataBase64);
        return file.kind === "text" ? parseLaunchConfig(file.text) : [];
      } catch {
        return [];
      }
    },
  });
  const running = useQuery({
    queryKey: [
      "workspace",
      "launch-running",
      project ?? "",
      servers.data?.map((server) => server.port),
    ],
    enabled:
      Boolean(project) && (menuOpen || showingNewTab) && isDesktop && Boolean(servers.data?.length),
    refetchInterval: menuOpen || showingNewTab ? 2000 : false,
    queryFn: async () => {
      const ports = new Set<number>();
      for (const server of servers.data ?? [])
        if (await portOpen(server.port)) ports.add(server.port);
      return ports;
    },
  });

  const startServer = async (server: LaunchServer) => {
    const targetUrl = serverUrl(server);
    const up = () => portOpen(server.port);
    if (await up()) return openUrl(targetUrl);
    setStarting(server.name);
    onRunCommand?.(server.name, serverCommand(server));
    const deadline = Date.now() + SERVER_WAIT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, PORT_POLL_MS));
      if (await up()) {
        setStarting(undefined);
        return openUrl(targetUrl);
      }
    }
    setStarting(undefined);
    setError(
      `「${server.name}」${SERVER_WAIT_MS / 1000} 秒内没有在端口 ${server.port} 上启动，看看终端里的输出。`,
    );
  };

  const saveServer = async (server: LaunchServer) => {
    if (!project) throw new Error("请先选择项目");
    const path = joinPath(project, LAUNCH_CONFIG_PATH);
    // 先读原文件，在它上面改，别把别处写的东西冲掉。
    const current = await readWorkspaceFile(path)
      .then((result) => decodeFile(result.dataBase64))
      .catch(() => undefined);
    if (current && current.kind !== "text") throw new Error("配置文件不是文本");
    await createWorkspaceDirectory(joinPath(project, LAUNCH_CONFIG_DIR));
    await writeWorkspaceFile(path, encodeText(upsertLaunchServer(current?.text, server)));
    await servers.refetch();
  };

  const run = (action: () => Promise<unknown>, message: string) =>
    action().then(
      () => setError(undefined),
      () => setError(message),
    );

  return (
    <aside
      id={showHeader ? "coding-browser" : undefined}
      data-coding-browser=""
      aria-label="浏览器"
      className="h-full min-h-0 bg-background"
    >
      <div className="flex h-full min-h-0 flex-col">
        {showHeader && (
          <CodingPanelHeader
            title="浏览器"
            closeLabel="收起右边栏"
            {...controls}
            tabs={headerTabs}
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
                    size="icon"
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
                            {starting === server.name
                              ? "启动中…"
                              : up
                                ? "运行中"
                                : `:${server.port}`}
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
                    <p className="px-2 py-1.5 text-sm text-muted-foreground">
                      {project ? "还没有配置服务。" : "请先选择项目再配置本机服务。"}
                    </p>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={!project} onSelect={() => setAdding(true)}>
                    添加服务器
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            }
            menu={
              <>
                <DropdownMenuItem
                  disabled={!url}
                  onSelect={() => {
                    if (url) void run(() => openInChrome(url), "无法在外部浏览器中打开。");
                  }}
                >
                  在 Google Chrome 中打开
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!url}
                  onSelect={() => {
                    if (url) void run(() => navigator.clipboard.writeText(url), "复制失败。");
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
                  disabled={!url}
                  onSelect={() => {
                    if (url)
                      void browserClearData()
                        .then(() => {
                          setError(undefined);
                          void browserReload(tabId);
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
        )}
        <form
          className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2"
          onSubmit={(event) => {
            event.preventDefault();
            navigate(address);
          }}
        >
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="后退"
            disabled={!url}
            onClick={() => void browserGo(tabId, -1)}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="前进"
            disabled={!url}
            onClick={() => void browserGo(tabId, 1)}
          >
            <ArrowRight aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="重新加载"
            disabled={!url}
            onClick={() => void browserReload(tabId)}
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
          {errors.length > 0 && (
            <ConsoleErrors
              errors={errors}
              onSend={(selected) =>
                composerRequests.send({
                  ...(project ? { project } : {}),
                  text: formatConsoleErrors(selected),
                })
              }
              onClear={() => setErrors([])}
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
          ) : !url ? (
            <NewTabPage
              hasProject={Boolean(project)}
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
          size="sm"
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
          <Button type="button" size="sm" variant="ghost" onClick={onClear}>
            清空
          </Button>
          <Button type="button" size="sm" onClick={() => send(errors)}>
            全部发给 AI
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
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => send([error])}
                >
                  发给 AI
                </Button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** 新建标签页：列出项目配置的本机服务，点右边的按钮启动（已经在跑就直接打开）。 */
function NewTabPage({
  hasProject,
  servers,
  running,
  starting,
  onStart,
  onAdd,
}: {
  hasProject: boolean;
  servers: LaunchServer[];
  running?: Set<number>;
  starting?: string;
  onStart: (server: LaunchServer) => void;
  onAdd: () => void;
}) {
  return (
    <div className="flex h-full flex-col items-center px-6">
      <div className="flex w-full flex-1 items-center justify-center py-6">
        {!hasProject ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <Globe aria-hidden="true" className="size-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">在上方地址栏输入 URL 即可访问网页。</p>
          </div>
        ) : servers.length ? (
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
      {hasProject && (
        <p className="shrink-0 pb-6 text-center text-sm text-muted-foreground">
          运行服务器以预览你的应用，或输入 URL。
          <br />在 <code className="font-mono">{LAUNCH_CONFIG_PATH}</code> 中编辑此列表。
        </p>
      )}
    </div>
  );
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
