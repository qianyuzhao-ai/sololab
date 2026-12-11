import type {
  BrowserColorScheme,
  BrowserEvent,
  BrowserPickedElement,
  BrowserRect,
  BrowserReducedMotion,
  ConsoleError,
  NetworkError,
} from "@sololab/desktop/api";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CircleAlert,
  Crosshair,
  Globe,
  LoaderCircle,
  Monitor,
  MonitorSmartphone,
  Moon,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Server,
  Square,
  Sun,
  Terminal,
  Trash2,
  X,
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
import {
  formatPickedElementForChat,
  formatScreenshotForChat,
} from "../../lib/coding/browser-chat-context.ts";
import { isRectBlockedByOverlays } from "../../lib/coding/browser-overlay.ts";
import {
  computeViewportPlacement,
  resolveViewportSpec,
  type TabViewport,
  useBrowserPrefs,
  VIEWPORTS,
  type Viewport,
} from "../../lib/coding/browser-prefs.ts";
import {
  type BrowserBackdrop,
  BrowserVisibilityController,
} from "../../lib/coding/browser-visibility.ts";
import {
  appendConsoleError,
  appendNetworkError,
  errorLocation,
  formatPageDiagnostics,
  networkOutcomeBadge,
  type PageDiagnosticItem,
} from "../../lib/coding/console-errors.ts";
import {
  detectPackageManagerFromFiles,
  detectPackageServers,
  LAUNCH_CONFIG_DIR,
  LAUNCH_CONFIG_PATH,
  type LaunchServer,
  normalizeAddress,
  parseLaunchConfig,
  removeLaunchServer,
  serverCommand,
  serverUrl,
  splitCommandLine,
  upsertLaunchServer,
} from "../../lib/coding/launch-config.ts";
import { composerRequests } from "../../lib/coding/panel-requests.ts";
import { decodeFile, encodeText, joinPath } from "../../lib/coding/project-files.ts";
import {
  browserCancelPickElement,
  browserCaptureForChat,
  browserCaptureSnapshot,
  browserClearData,
  browserClose,
  browserGo,
  browserNavigate,
  browserOpen,
  browserPickElement,
  browserReload,
  browserSetBounds,
  browserSetEmulation,
  browserSetVisible,
  browserSetZoom,
  browserStop,
  browserToggleDevTools,
  createWorkspaceDirectory,
  openInChrome,
  portOpen,
  readDirectory,
  readWorkspaceFile,
  writeWorkspaceFile,
} from "../../lib/desktop.ts";
import { useT } from "../../lib/i18n/index.ts";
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
  aliveTabIds,
  onFocusTab,
  onCloseTab,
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
  /** 右侧栏当前存活的标签 id 集合，用来判断由浏览器拉起的终端还在不在。 */
  aliveTabIds?: ReadonlySet<string>;
  /** 切到指定右侧栏标签（比如点「查看终端」跳过去看日志）。 */
  onFocusTab?: (tabId: string) => boolean;
  /** 关掉指定右侧栏标签（停止由浏览器拉起的服务终端）。 */
  onCloseTab?: (tabId: string) => void;
  /** 在终端面板里新开一个标签跑命令（启动服务用），返回新建终端的标签 id。 */
  onRunCommand?: (title: string, command: string) => string | undefined;
  /** 网页内请求新开标签时由外层面板创建新标签。 */
  onOpenUrl?: (url: string) => void;
  /** 同步当前标签的网址、标题、加载状态给外层标签栏。 */
  onMetaChange?: (meta: { url: string; title: string; loading: boolean }) => void;
} & CodingPanelControls) {
  const { t } = useT();
  const [prefs, setPrefs] = useBrowserPrefs();
  // url 为空的是「新建标签页」：还没开网页，不建原生 WebView，显示本机服务列表。
  const [url, setUrl] = useState(initialUrl ?? "");
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(Boolean(initialUrl));
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [zoomFactor, setZoomFactor] = useState(1);
  const [tabViewport, setTabViewport] = useState<TabViewport>(() => prefs.viewport);
  const [rotated, setRotated] = useState(false);
  const [customSize, setCustomSize] = useState<[number, number]>([1280, 800]);
  const [customMobile, setCustomMobile] = useState<boolean | undefined>(undefined);
  const [colorScheme, setColorScheme] = useState<BrowserColorScheme>("auto");
  const [reducedMotion, setReducedMotion] = useState<BrowserReducedMotion>("auto");
  const [activeScale, setActiveScale] = useState(1);
  const [frameBox, setFrameBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [pickingElement, setPickingElement] = useState(false);
  const [capturingChatShot, setCapturingChatShot] = useState(false);
  const [errors, setErrors] = useState<ConsoleError[]>([]);
  const [networkErrors, setNetworkErrors] = useState<NetworkError[]>([]);
  const [address, setAddress] = useState(initialUrl ?? "");
  const [error, setError] = useState<string>();
  const [loadError, setLoadError] = useState<{
    url: string;
    code: number;
    description: string;
    message: string;
  }>();
  const [starting, setStarting] = useState<string>();
  const [serverDialog, setServerDialog] = useState<{
    open: boolean;
    initial?: LaunchServer;
    editingName?: string;
  }>({ open: false });
  const [launchedTerminals, setLaunchedTerminals] = useState<Record<string, string>>({});
  const [backdrop, setBackdrop] = useState<BrowserBackdrop | null>(null);
  const placeholder = useRef<HTMLDivElement>(null);
  const created = useRef(false);
  const opening = useRef(false);
  const mountedRef = useRef(true);
  const startSeqRef = useRef(0);
  const visibilityControllerRef = useRef<BrowserVisibilityController | null>(null);
  const onOpenUrlRef = useRef(onOpenUrl);
  onOpenUrlRef.current = onOpenUrl;
  const onMetaChangeRef = useRef(onMetaChange);
  onMetaChangeRef.current = onMetaChange;

  useEffect(() => {
    onMetaChangeRef.current?.({ url, title, loading });
  }, [url, title, loading]);

  const openUrl = (nextUrl: string) => {
    setError(undefined);
    setLoadError(undefined);
    setAddress(nextUrl);
    setUrl(nextUrl);
    setTitle("");
    setLoading(true);
    setErrors([]);
    setNetworkErrors([]);
    if (created.current) {
      void browserNavigate(tabId, nextUrl).catch(() => setError(t("coding.browser.openFailed")));
    }
  };
  const openUrlRef = useRef(openUrl);
  openUrlRef.current = openUrl;

  const reloadPage = (ignoreCache = false) => {
    if (!url) return;
    setError(undefined);
    setLoadError(undefined);
    setLoading(true);
    if (created.current) {
      void browserReload(tabId, ignoreCache).catch(() => setError(t("coding.browser.openFailed")));
    }
  };

  const stopLoading = () => {
    setLoading(false);
    if (created.current) {
      void browserStop(tabId).catch(() => {});
    }
  };

  const changeZoom = (nextFactor: number) => {
    if (!created.current) return;
    const clamped = Math.max(0.25, Math.min(3, Math.round(nextFactor * 100) / 100));
    void browserSetZoom(tabId, clamped)
      .then((applied) => setZoomFactor(applied))
      .catch(() => {});
  };

  const viewportSpec = resolveViewportSpec(tabViewport, {
    rotated,
    customSize,
    customMobile,
  });
  const viewportSpecRef = useRef(viewportSpec);
  viewportSpecRef.current = viewportSpec;

  const selectViewportPreset = (next: Viewport) => {
    setTabViewport(next);
    setRotated(false);
    setPrefs((previous) => ({ ...previous, viewport: next }));
  };

  const applyCustomDimensions = (width: number, height: number) => {
    const w = Math.max(200, Math.min(7680, Math.round(width)));
    const h = Math.max(200, Math.min(7680, Math.round(height)));
    setCustomSize([w, h]);
    setCustomMobile(undefined);
    setRotated(false);
    setTabViewport("custom");
  };

  const pushEmulationRef = useRef<(fitScale?: number) => void>(null);
  pushEmulationRef.current = (fitScale?: number) => {
    if (!created.current) return;
    const spec = viewportSpecRef.current;
    void browserSetEmulation(
      tabId,
      spec
        ? {
            width: spec.width,
            height: spec.height,
            ...(typeof fitScale === "number" ? { fitScale } : {}),
            mobile: spec.mobile,
            colorScheme,
            reducedMotion,
          }
        : {
            width: null,
            height: null,
            colorScheme,
            reducedMotion,
          },
    ).catch(() => {});
  };

  const sendPickedElementToChat = (picked: BrowserPickedElement) => {
    composerRequests.send({
      ...(project ? { project } : {}),
      text: formatPickedElementForChat(picked),
      ...(picked.screenshotPath
        ? { attachments: [{ path: picked.screenshotPath, kind: "image" as const }] }
        : {}),
    });
  };
  const sendPickedElementRef = useRef(sendPickedElementToChat);
  sendPickedElementRef.current = sendPickedElementToChat;

  const togglePickElement = async () => {
    if (!url || !created.current) return;
    if (pickingElement) {
      setPickingElement(false);
      await browserCancelPickElement(tabId).catch(() => {});
      return;
    }
    setError(undefined);
    setPickingElement(true);
    try {
      const picked = await browserPickElement(tabId);
      if (!mountedRef.current) return;
      if (picked) {
        sendPickedElementRef.current(picked);
      }
    } catch {
      if (mountedRef.current) setError(t("coding.browser.pickElementFailed"));
    } finally {
      if (mountedRef.current) setPickingElement(false);
    }
  };

  const capturePageToChat = async () => {
    if (!url || !created.current || capturingChatShot) return;
    setError(undefined);
    setCapturingChatShot(true);
    try {
      const shot = await browserCaptureForChat(tabId);
      if (!mountedRef.current) return;
      composerRequests.send({
        ...(project ? { project } : {}),
        text: formatScreenshotForChat(shot),
        attachments: [{ path: shot.path, kind: "image" }],
      });
    } catch {
      if (mountedRef.current) setError(t("coding.browser.captureToChatFailed"));
    } finally {
      if (mountedRef.current) setCapturingChatShot(false);
    }
  };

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
      if (typeof event.canGoBack === "boolean") setCanGoBack(event.canGoBack);
      if (typeof event.canGoForward === "boolean") setCanGoForward(event.canGoForward);
      if (event.loading) setLoadError(undefined);
    } else if (event.type === "loadFailed") {
      setLoading(false);
      setLoadError({
        url: event.url,
        code: event.code,
        description: event.description,
        message: event.message,
      });
    } else if (event.type === "title") {
      setTitle(event.title || "");
    } else if (event.type === "zoom") {
      setZoomFactor(event.factor);
    } else if (event.type === "emulation") {
      const st = event.state;
      setActiveScale(st.scale);
      setColorScheme(st.colorScheme);
      setReducedMotion(st.reducedMotion);
      const curSpec = viewportSpecRef.current;
      if (st.mode === "responsive") {
        if (curSpec !== null) {
          setTabViewport("responsive");
          setRotated(false);
        }
      } else if (st.width && st.height) {
        const sameSpec =
          curSpec &&
          curSpec.width === st.width &&
          curSpec.height === st.height &&
          curSpec.mobile === st.mobile;
        if (!sameSpec) {
          const directPreset = VIEWPORTS.find(
            (item) =>
              item.size?.[0] === st.width &&
              item.size?.[1] === st.height &&
              Boolean(item.mobile) === st.mobile,
          );
          if (directPreset) {
            setTabViewport(directPreset.value);
            setRotated(false);
          } else {
            setCustomSize([st.width, st.height]);
            setCustomMobile(st.mobile);
            setRotated(false);
            setTabViewport("custom");
          }
        }
      }
    } else if (event.type === "elementPicked") {
      sendPickedElementRef.current(event.element);
    } else if (event.type === "consoleError") {
      setErrors((previous) => appendConsoleError(previous, event.error));
    } else if (event.type === "networkError") {
      setNetworkErrors((previous) => appendNetworkError(previous, event.error));
    } else if (event.type === "consoleCleared") {
      setErrors([]);
      setNetworkErrors([]);
    } else if (onOpenUrlRef.current) {
      onOpenUrlRef.current(event.url);
    } else {
      openUrlRef.current(event.url);
    }
  };

  const openNativeRef = useRef<(target: BrowserRect, fitScale?: number) => void>(null);
  openNativeRef.current = (target: BrowserRect, fitScale?: number) => {
    if (!url || created.current || opening.current) return;
    opening.current = true;
    void browserOpen(tabId, url, target, (event) => onEventRef.current?.(event))
      .then(() => {
        opening.current = false;
        if (!mountedRef.current) {
          void browserClose(tabId).catch(() => {});
          return;
        }
        created.current = true;
        visibilityControllerRef.current?.markOpened(target);
        pushEmulationRef.current?.(fitScale);
      })
      .catch(() => {
        opening.current = false;
        if (mountedRef.current) setError(t("coding.browser.openFailed"));
      });
  };

  const specW = viewportSpec?.width ?? null;
  const specH = viewportSpec?.height ?? null;
  const specMobile = viewportSpec?.mobile ?? false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在视口目标分辨率、触屏标记或媒体特性变化时向主进程推送模拟参数。
  useEffect(() => {
    if (!created.current) return;
    const rect = placeholder.current?.getBoundingClientRect();
    const placement =
      rect && rect.width > 0 && rect.height > 0
        ? computeViewportPlacement(rect, viewportSpecRef.current)
        : undefined;
    pushEmulationRef.current?.(placement?.scale);
  }, [specW, specH, specMobile, colorScheme, reducedMotion]);

  // 卸载时关掉原生 WebView，并停止所有进行中的截图/显隐回调。
  useEffect(() => {
    mountedRef.current = true;
    const controller = new BrowserVisibilityController({
      setBounds: (rect) => browserSetBounds(tabId, rect),
      setVisible: (nextVisible) => browserSetVisible(tabId, nextVisible),
      captureSnapshot: () => browserCaptureSnapshot(tabId),
      setBackdrop,
    });
    visibilityControllerRef.current = controller;
    return () => {
      mountedRef.current = false;
      controller.dispose();
      visibilityControllerRef.current = null;
      setBackdrop(null);
      if (created.current) {
        void browserClose(tabId).catch(() => {});
        created.current = false;
      }
    };
  }, [tabId]);

  // 按需同步位置与浮层遮挡：后台标签不跑任何轮询；可见标签只在容器伸缩、滚动或页面弹窗变化时合并到下一帧同步一次。
  useEffect(() => {
    if (!isDesktop) return;
    const hasLiveTarget = Boolean(visible && url && !loadError);
    if (!hasLiveTarget) {
      if (created.current) {
        visibilityControllerRef.current?.sync({ mode: "hidden" });
      }
      return;
    }

    let frame = 0;
    let remainingFollowUps = 0;

    const activeSpec =
      specW !== null && specH !== null ? { width: specW, height: specH, mobile: specMobile } : null;

    const syncNow = () => {
      const rect = placeholder.current?.getBoundingClientRect();
      const placement =
        rect && rect.width > 0 && rect.height > 0
          ? computeViewportPlacement(rect, activeSpec)
          : undefined;
      const targetRect = placement?.bounds;
      if (placement?.emulated) {
        setActiveScale((prev) =>
          Math.abs(prev - placement.scale) >= 0.005 ? placement.scale : prev,
        );
        setFrameBox((prev) =>
          prev &&
          prev.left === placement.localLeft &&
          prev.top === placement.localTop &&
          prev.width === placement.bounds.width &&
          prev.height === placement.bounds.height
            ? prev
            : {
                left: placement.localLeft,
                top: placement.localTop,
                width: placement.bounds.width,
                height: placement.bounds.height,
              },
        );
      } else {
        setActiveScale((prev) => (prev !== 1 ? 1 : prev));
        setFrameBox((prev) => (prev !== null ? null : prev));
      }

      const blocked = Boolean(targetRect && isRectBlockedByOverlays(targetRect));
      if (!created.current) {
        if (targetRect && !blocked) {
          openNativeRef.current?.(targetRect, placement?.scale);
        }
        return;
      }
      const controller = visibilityControllerRef.current;
      if (!controller) return;
      const isResponsive = !placement?.emulated;
      if (!targetRect) {
        controller.sync({ mode: "hidden" });
      } else if (blocked) {
        controller.sync({
          mode: "occluded",
          rect: targetRect,
          responsive: isResponsive,
        });
      } else {
        controller.sync({
          mode: "live",
          rect: targetRect,
          responsive: isResponsive,
        });
      }
    };

    const runScheduled = () => {
      frame = 0;
      syncNow();
      if (remainingFollowUps > 0) {
        remainingFollowUps -= 1;
        frame = requestAnimationFrame(runScheduled);
      }
    };

    const scheduleSync = (followUps = 0) => {
      if (followUps > remainingFollowUps) remainingFollowUps = followUps;
      if (frame === 0) {
        frame = requestAnimationFrame(runScheduled);
      }
    };

    syncNow();
    scheduleSync(1);

    const resizeObserver = new ResizeObserver(() => scheduleSync(2));
    if (placeholder.current) resizeObserver.observe(placeholder.current);
    resizeObserver.observe(document.documentElement);

    const onViewportChange = () => scheduleSync(1);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);

    const mutationObserver = new MutationObserver(() => scheduleSync(1));
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state", "open", "hidden", "role", "style", "class"],
    });

    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [visible, url, specW, specH, specMobile, loadError]);

  const navigate = (input: string) => {
    const nextUrl = normalizeAddress(input);
    if (!nextUrl) {
      setError(t("coding.browser.invalidUrl"));
      return;
    }
    setError(undefined);
    setLoadError(undefined);
    setUrl(nextUrl);
    setLoading(true);
    setErrors([]);
    setNetworkErrors([]);
    if (!created.current) setTitle("");
    setAddress(nextUrl);
    if (created.current) {
      void browserNavigate(tabId, nextUrl).catch(() => setError(t("coding.browser.openFailed")));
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
  const packageScripts = useQuery({
    queryKey: ["workspace", "package-scripts", project ?? ""],
    enabled: isDesktop && Boolean(project) && (showingNewTab || menuOpen),
    retry: false,
    refetchOnMount: "always",
    refetchInterval: showingNewTab || menuOpen ? 5000 : false,
    queryFn: async () => {
      if (!project) return [];
      try {
        const [pkgRaw, entries] = await Promise.all([
          readWorkspaceFile(joinPath(project, "package.json")),
          readDirectory(project).catch(() => []),
        ]);
        const pkgFile = decodeFile(pkgRaw.dataBase64);
        if (pkgFile.kind !== "text") return [];
        const pm = detectPackageManagerFromFiles(entries.map((entry) => entry.name));
        return detectPackageServers(pkgFile.text, { packageManager: pm });
      } catch {
        return [];
      }
    },
  });

  const configuredServers = servers.data ?? [];
  const configuredNames = new Set(configuredServers.map((item) => item.name));
  const configuredCommands = new Set(configuredServers.map((item) => serverCommand(item)));
  const detectedServers = (packageScripts.data ?? []).filter(
    (item) => !configuredNames.has(item.name) && !configuredCommands.has(serverCommand(item)),
  );
  const allKnownPorts = [
    ...new Set([...configuredServers, ...detectedServers].map((item) => item.port)),
  ];

  const running = useQuery({
    queryKey: ["workspace", "launch-running", project ?? "", allKnownPorts],
    enabled:
      Boolean(project) && (menuOpen || showingNewTab) && isDesktop && allKnownPorts.length > 0,
    refetchInterval: menuOpen || showingNewTab ? 2000 : false,
    queryFn: async () => {
      const ports = new Set<number>();
      for (const port of allKnownPorts) {
        if (await portOpen(port)) ports.add(port);
      }
      return ports;
    },
  });

  const activeTerminalFor = (serverName: string): string | undefined => {
    const termTabId = launchedTerminals[serverName];
    if (!termTabId) return undefined;
    if (aliveTabIds && !aliveTabIds.has(termTabId)) return undefined;
    return termTabId;
  };

  const startServer = async (server: LaunchServer) => {
    const seq = ++startSeqRef.current;
    const targetUrl = serverUrl(server);
    const up = () => portOpen(server.port);
    if (await up()) {
      if (mountedRef.current && startSeqRef.current === seq) openUrlRef.current(targetUrl);
      return;
    }
    if (!mountedRef.current || startSeqRef.current !== seq) return;
    setError(undefined);
    setStarting(server.name);
    const termTabId = onRunCommand?.(server.name, serverCommand(server));
    if (termTabId) {
      setLaunchedTerminals((prev) => ({ ...prev, [server.name]: termTabId }));
    }
    const deadline = Date.now() + SERVER_WAIT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, PORT_POLL_MS));
      if (!mountedRef.current || startSeqRef.current !== seq) return;
      if (await up()) {
        if (!mountedRef.current || startSeqRef.current !== seq) return;
        setStarting(undefined);
        void running.refetch();
        return openUrlRef.current(targetUrl);
      }
    }
    if (!mountedRef.current || startSeqRef.current !== seq) return;
    setStarting(undefined);
    setError(
      t("coding.browser.startTimeout", {
        name: server.name,
        seconds: SERVER_WAIT_MS / 1000,
        port: server.port,
      }),
    );
  };

  const stopServer = (server: LaunchServer) => {
    const termTabId = activeTerminalFor(server.name);
    if (starting === server.name) {
      startSeqRef.current += 1;
      setStarting(undefined);
    }
    if (termTabId) {
      onCloseTab?.(termTabId);
      setLaunchedTerminals((prev) => {
        const next = { ...prev };
        delete next[server.name];
        return next;
      });
      window.setTimeout(() => {
        if (mountedRef.current) void running.refetch();
      }, 400);
    }
  };

  const saveServer = async (server: LaunchServer, previousName?: string) => {
    if (!project) throw new Error(t("coding.browser.selectProjectFirst"));
    const path = joinPath(project, LAUNCH_CONFIG_PATH);
    // 先读原文件，在它上面改，别把别处写的东西冲掉。
    const current = await readWorkspaceFile(path)
      .then((result) => decodeFile(result.dataBase64))
      .catch(() => undefined);
    if (current && current.kind !== "text") throw new Error(t("coding.browser.configNotText"));
    await createWorkspaceDirectory(joinPath(project, LAUNCH_CONFIG_DIR));
    await writeWorkspaceFile(
      path,
      encodeText(upsertLaunchServer(current?.text, server, previousName)),
    );
    await servers.refetch();
  };

  const deleteServer = async (name: string) => {
    if (!project) return;
    const path = joinPath(project, LAUNCH_CONFIG_PATH);
    const current = await readWorkspaceFile(path)
      .then((result) => decodeFile(result.dataBase64))
      .catch(() => undefined);
    if (current?.kind !== "text") return;
    await writeWorkspaceFile(path, encodeText(removeLaunchServer(current.text, name)));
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
      aria-label={t("coding.browser.title")}
      className="h-full min-h-0 bg-background"
    >
      <div className="flex h-full min-h-0 flex-col">
        {showHeader && (
          <CodingPanelHeader
            title={t("coding.browser.title")}
            closeLabel={t("coding.panelHeader.collapseRight")}
            {...controls}
            tabs={headerTabs}
            menu={
              <>
                <DropdownMenuItem
                  disabled={!url}
                  onSelect={() => {
                    if (url) reloadPage(true);
                  }}
                >
                  {t("coding.browser.hardReload")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!url}
                  onSelect={() => {
                    if (url && created.current) {
                      void togglePickElement();
                    }
                  }}
                >
                  {t("coding.browser.pickElement")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!url || capturingChatShot}
                  onSelect={() => {
                    if (url && created.current) {
                      void capturePageToChat();
                    }
                  }}
                >
                  {t("coding.browser.captureToChat")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!url}
                  onSelect={() => {
                    if (url && created.current) {
                      void run(
                        () => browserToggleDevTools(tabId),
                        t("coding.browser.devToolsFailed"),
                      );
                    }
                  }}
                >
                  {t("coding.browser.devTools")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={!url}
                  onSelect={() => {
                    if (url)
                      void run(() => openInChrome(url), t("coding.browser.openInChromeFailed"));
                  }}
                >
                  {t("coding.browser.openInChrome")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!url}
                  onSelect={() => {
                    if (url)
                      void run(
                        () => navigator.clipboard.writeText(url),
                        t("coding.browser.copyFailed"),
                      );
                  }}
                >
                  {t("coding.browser.copyUrl")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    {t("coding.browser.viewport")}
                    <span className="flex-1 pl-4 text-right text-muted-foreground tabular-nums">
                      {viewportSpec
                        ? `${viewportSpec.width} × ${viewportSpec.height}`
                        : t("coding.browser.viewport.responsive")}
                    </span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={tabViewport}
                      onValueChange={(value) => {
                        const found = VIEWPORTS.find((item) => item.value === value)?.value;
                        if (found) selectViewportPreset(found);
                      }}
                    >
                      {VIEWPORTS.map((item) => (
                        <DropdownMenuRadioItem key={item.value} value={item.value}>
                          <span className="flex-1">{item.label}</span>
                          {item.note && (
                            <span className="pl-4 text-xs text-muted-foreground">{item.note}</span>
                          )}
                        </DropdownMenuRadioItem>
                      ))}
                      {tabViewport === "custom" && viewportSpec && (
                        <DropdownMenuRadioItem value="custom">
                          <span className="flex-1">{t("coding.browser.viewport.custom")}</span>
                          <span className="pl-4 text-xs text-muted-foreground tabular-nums">
                            {viewportSpec.width} × {viewportSpec.height}
                          </span>
                        </DropdownMenuRadioItem>
                      )}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger disabled={!url}>
                    {t("coding.browser.colorScheme")}
                    <span className="flex-1 pl-4 text-right text-muted-foreground">
                      {t(`coding.browser.colorScheme.${colorScheme}`)}
                    </span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={colorScheme}
                      onValueChange={(value) => {
                        if (value === "auto" || value === "light" || value === "dark") {
                          setColorScheme(value);
                        }
                      }}
                    >
                      <DropdownMenuRadioItem value="auto">
                        {t("coding.browser.colorScheme.auto")}
                      </DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="light">
                        {t("coding.browser.colorScheme.light")}
                      </DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="dark">
                        {t("coding.browser.colorScheme.dark")}
                      </DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuCheckboxItem
                      checked={reducedMotion === "reduce"}
                      onCheckedChange={(checked) =>
                        setReducedMotion(checked === true ? "reduce" : "auto")
                      }
                    >
                      {t("coding.browser.reducedMotion")}
                    </DropdownMenuCheckboxItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger disabled={!url}>
                    {t("coding.browser.zoom")}
                    <span className="flex-1 pl-4 text-right text-muted-foreground tabular-nums">
                      {Math.round(zoomFactor * 100)}%
                    </span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuItem
                      disabled={!url || zoomFactor >= 3}
                      onSelect={() => changeZoom(zoomFactor + 0.1)}
                    >
                      {t("coding.browser.zoomIn")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!url || zoomFactor <= 0.25}
                      onSelect={() => changeZoom(zoomFactor - 0.1)}
                    >
                      {t("coding.browser.zoomOut")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={!url || zoomFactor === 1}
                      onSelect={() => changeZoom(1)}
                    >
                      {t("coding.browser.zoomReset")}
                    </DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={prefs.openLinksInBrowser}
                  onCheckedChange={(checked) =>
                    setPrefs((previous) => ({ ...previous, openLinksInBrowser: checked === true }))
                  }
                >
                  {t("coding.browser.openLinksInBrowser")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={!url}
                  onSelect={() => {
                    if (url)
                      void browserClearData(url)
                        .then(() => {
                          reloadPage(true);
                        })
                        .catch((reason: unknown) =>
                          setError(
                            reason instanceof Error || typeof reason === "string"
                              ? String(reason instanceof Error ? reason.message : reason)
                              : t("coding.browser.clearDataFailed"),
                          ),
                        );
                  }}
                >
                  {t("coding.browser.clearSiteData")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  disabled={!url}
                  onSelect={() => {
                    if (url)
                      void browserClearData()
                        .then(() => {
                          reloadPage(true);
                        })
                        .catch((reason: unknown) =>
                          setError(
                            reason instanceof Error || typeof reason === "string"
                              ? String(reason instanceof Error ? reason.message : reason)
                              : t("coding.browser.clearDataFailed"),
                          ),
                        );
                  }}
                >
                  {t("coding.browser.clearData")}
                </DropdownMenuItem>
              </>
            }
          />
        )}
        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border/60 px-2">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t("coding.browser.back")}
            title={t("coding.browser.back")}
            disabled={!url || !canGoBack}
            onClick={() => {
              setLoadError(undefined);
              void browserGo(tabId, -1);
            }}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t("coding.browser.forward")}
            title={t("coding.browser.forward")}
            disabled={!url || !canGoForward}
            onClick={() => {
              setLoadError(undefined);
              void browserGo(tabId, 1);
            }}
          >
            <ArrowRight aria-hidden="true" />
          </Button>
          {loading && created.current ? (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="text-muted-foreground hover:text-foreground"
              aria-label={t("coding.browser.stop")}
              title={t("coding.browser.stop")}
              onClick={stopLoading}
            >
              <X aria-hidden="true" />
            </Button>
          ) : (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="text-muted-foreground hover:text-foreground"
              aria-label={t("coding.browser.reload")}
              title={t("coding.browser.reloadTitle")}
              disabled={!url}
              onClick={(event) => reloadPage(event.shiftKey)}
            >
              <RotateCw aria-hidden="true" className={loading ? "animate-spin" : undefined} />
            </Button>
          )}
          <form
            className="flex min-w-0 flex-1"
            onSubmit={(event) => {
              event.preventDefault();
              navigate(address);
            }}
          >
            <input
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              placeholder={t("coding.browser.urlPlaceholder")}
              aria-label={t("coding.browser.urlAria")}
              spellCheck={false}
              className="h-7 min-w-0 flex-1 rounded-lg border border-border/75 bg-surface-elevated/60 px-3 text-center text-[13px] text-foreground transition-colors outline-none placeholder:text-muted-foreground focus:border-border focus:bg-background focus:text-left focus-visible:ring-2 focus-visible:ring-ring/40"
            />
          </form>
          {/* 地址栏右侧工具区：放报错、点选元素、截图、视口外观与本机服务等浏览器工具，右上角只留通用控制按钮。 */}
          <div className="flex shrink-0 items-center gap-1">
            {(errors.length > 0 || networkErrors.length > 0) && (
              <PageErrorsPopover
                consoleErrors={errors}
                networkErrors={networkErrors}
                onSend={(selected) =>
                  composerRequests.send({
                    ...(project ? { project } : {}),
                    text: formatPageDiagnostics(selected),
                  })
                }
                onClear={() => {
                  setErrors([]);
                  setNetworkErrors([]);
                }}
              />
            )}
            <Button
              type="button"
              size="icon-sm"
              variant={pickingElement ? "secondary" : "ghost"}
              disabled={!url || Boolean(loadError)}
              className={
                pickingElement ? "text-primary" : "text-muted-foreground hover:text-foreground"
              }
              aria-label={
                pickingElement
                  ? t("coding.browser.pickingElement")
                  : t("coding.browser.pickElement")
              }
              title={
                pickingElement
                  ? t("coding.browser.pickingElement")
                  : t("coding.browser.pickElement")
              }
              onClick={() => void togglePickElement()}
            >
              <Crosshair aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              disabled={!url || Boolean(loadError) || capturingChatShot}
              className="text-muted-foreground hover:text-foreground"
              aria-label={t("coding.browser.captureToChat")}
              title={t("coding.browser.captureToChat")}
              onClick={() => void capturePageToChat()}
            >
              <Camera aria-hidden="true" />
            </Button>
            <ViewportAppearancePopover
              disabled={!url}
              viewport={tabViewport}
              viewportSpec={viewportSpec}
              scale={activeScale}
              colorScheme={colorScheme}
              reducedMotion={reducedMotion}
              onSelectPreset={selectViewportPreset}
              onApplyCustom={applyCustomDimensions}
              onRotate={() => setRotated((prev) => !prev)}
              onColorSchemeChange={setColorScheme}
              onReducedMotionChange={setReducedMotion}
            />
            <DropdownMenu
              open={menuOpen}
              onOpenChange={(open) => {
                setMenuOpen(open);
                if (open) {
                  void servers.refetch();
                  void packageScripts.refetch();
                }
              }}
            >
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={t("coding.browser.localServers")}
                  title={t("coding.browser.localServers")}
                >
                  <Server aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>{t("coding.browser.serversLabel")}</DropdownMenuLabel>
                {configuredServers.length ? (
                  configuredServers.map((server) => {
                    const up = running.data?.has(server.port);
                    const termId = activeTerminalFor(server.name);
                    return (
                      <div key={server.name} className="flex items-center gap-0.5">
                        <DropdownMenuItem
                          className="min-w-0 flex-1"
                          disabled={!isDesktop || starting === server.name}
                          onSelect={() => void startServer(server)}
                          title={serverCommand(server)}
                        >
                          <span className="min-w-0 flex-1 truncate">{server.name}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {starting === server.name
                              ? t("coding.browser.starting")
                              : up
                                ? t("coding.browser.running")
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
                        {termId && (
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                            aria-label={t("coding.browser.stopServer")}
                            title={t("coding.browser.stopServer")}
                            onClick={() => stopServer(server)}
                          >
                            <Square aria-hidden="true" className="size-3" />
                          </Button>
                        )}
                      </div>
                    );
                  })
                ) : !detectedServers.length ? (
                  <p className="px-2 py-1.5 text-sm text-muted-foreground">
                    {project
                      ? t("coding.browser.noServers")
                      : t("coding.browser.noProjectForServers")}
                  </p>
                ) : null}
                {detectedServers.length > 0 && (
                  <>
                    {configuredServers.length > 0 && <DropdownMenuSeparator />}
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                      {t("coding.browser.detectedScriptsLabel")}
                    </DropdownMenuLabel>
                    {detectedServers.map((server) => {
                      const up = running.data?.has(server.port);
                      return (
                        <DropdownMenuItem
                          key={server.name}
                          disabled={!isDesktop || starting === server.name}
                          onSelect={() => void startServer(server)}
                          title={serverCommand(server)}
                        >
                          <span className="min-w-0 flex-1 truncate">{server.name}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {starting === server.name
                              ? t("coding.browser.starting")
                              : up
                                ? t("coding.browser.running")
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
                    })}
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={!project}
                  onSelect={() => setServerDialog({ open: true })}
                >
                  {t("coding.browser.addServer")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        {error && (
          <p
            role="alert"
            className="shrink-0 border-b border-border/60 bg-destructive/8 px-3 py-1.5 text-xs text-destructive"
          >
            {error}
          </p>
        )}
        {url && !loadError && (viewportSpec || colorScheme !== "auto") && (
          <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-muted/35 px-2.5 text-xs text-muted-foreground">
            <div className="flex min-w-0 items-center gap-2 tabular-nums">
              {viewportSpec ? (
                <span>
                  {viewportSpec.width} × {viewportSpec.height}
                  {activeScale < 0.995 ? ` · ${Math.round(activeScale * 100)}%` : ""}
                </span>
              ) : (
                <span>{t("coding.browser.viewport.responsive")}</span>
              )}
              {colorScheme !== "auto" && (
                <span className="rounded bg-accent px-1.5 py-0.5 text-[11px] text-accent-foreground">
                  {t(`coding.browser.colorScheme.${colorScheme}`)}
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {viewportSpec && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  className="size-6 text-muted-foreground hover:text-foreground"
                  aria-label={t("coding.browser.viewportRotate")}
                  title={t("coding.browser.viewportRotate")}
                  onClick={() => setRotated((prev) => !prev)}
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                </Button>
              )}
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="size-6 text-muted-foreground hover:text-foreground"
                aria-label={t("coding.browser.colorScheme")}
                title={`${t("coding.browser.colorScheme")}：${t(`coding.browser.colorScheme.${colorScheme}`)}`}
                onClick={() =>
                  setColorScheme((prev) =>
                    prev === "auto" ? "dark" : prev === "dark" ? "light" : "auto",
                  )
                }
              >
                {colorScheme === "dark" ? (
                  <Moon aria-hidden="true" className="size-3.5" />
                ) : colorScheme === "light" ? (
                  <Sun aria-hidden="true" className="size-3.5" />
                ) : (
                  <Monitor aria-hidden="true" className="size-3.5" />
                )}
              </Button>
              {viewportSpec && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  className="size-6 text-muted-foreground hover:text-foreground"
                  aria-label={t("coding.browser.viewportReset")}
                  title={t("coding.browser.viewportReset")}
                  onClick={() => selectViewportPreset("responsive")}
                >
                  <X aria-hidden="true" className="size-3.5" />
                </Button>
              )}
            </div>
          </div>
        )}
        <div ref={placeholder} className="relative min-h-0 flex-1 bg-surface-elevated/35">
          {url && !loadError && frameBox && (
            <div
              aria-hidden="true"
              style={{
                left: `${Math.max(0, frameBox.left - 1)}px`,
                top: `${Math.max(0, frameBox.top - 1)}px`,
                width: `${frameBox.width + 2}px`,
                height: `${frameBox.height + 2}px`,
              }}
              className="pointer-events-none absolute border border-border/80 bg-background shadow-sm"
            />
          )}
          {!isDesktop ? (
            <BrowserNote>{t("coding.browser.macOnly")}</BrowserNote>
          ) : !url ? (
            <NewTabPage
              hasProject={Boolean(project)}
              servers={configuredServers}
              detectedServers={detectedServers}
              running={running.data}
              starting={starting}
              activeTerminalFor={activeTerminalFor}
              onStart={(server) => void startServer(server)}
              onStop={stopServer}
              onViewTerminal={(termTabId) => onFocusTab?.(termTabId)}
              onAdd={() => setServerDialog({ open: true })}
              onEdit={(server, isDetected) =>
                setServerDialog({
                  open: true,
                  initial: server,
                  editingName: isDetected ? undefined : server.name,
                })
              }
              onDelete={(name) =>
                void run(() => deleteServer(name), t("coding.browser.configNotText"))
              }
            />
          ) : loadError ? (
            <LoadErrorPage
              url={loadError.url}
              description={loadError.description}
              code={loadError.code}
              onReload={() => reloadPage(true)}
              onOpenInChrome={() =>
                void run(() => openInChrome(loadError.url), t("coding.browser.openInChromeFailed"))
              }
            />
          ) : backdrop ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden select-none"
            >
              <img
                src={backdrop.dataUrl}
                alt=""
                draggable={false}
                style={
                  backdrop.responsive || !frameBox
                    ? undefined
                    : {
                        left: `${frameBox.left}px`,
                        top: `${frameBox.top}px`,
                        width: `${backdrop.width}px`,
                        height: `${backdrop.height}px`,
                      }
                }
                className={
                  backdrop.responsive || !frameBox
                    ? "h-full w-full max-w-none object-cover object-left-top"
                    : "absolute shrink-0 object-cover object-left-top"
                }
              />
            </div>
          ) : null}
        </div>
      </div>
      <ServerDialog
        open={serverDialog.open}
        initial={serverDialog.initial}
        editingName={serverDialog.editingName}
        onOpenChange={(open) => setServerDialog((prev) => ({ ...prev, open }))}
        onSave={(server, previousName) => saveServer(server, previousName)}
      />
    </aside>
  );
}

/**
 * 地址栏右边的页面异常角标：同时收纳控制台 error 与失败的接口/资源请求（HTTP 4xx/5xx、网络断连）。
 * 「发给 AI」只是把整理好的异常填进聊天输入框，发不发由人确认。
 */
function PageErrorsPopover({
  consoleErrors,
  networkErrors,
  onSend,
  onClear,
}: {
  consoleErrors: ConsoleError[];
  networkErrors: NetworkError[];
  onSend: (items: PageDiagnosticItem[]) => void;
  onClear: () => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "console" | "network">("all");

  const allItems: PageDiagnosticItem[] = [
    ...consoleErrors.map((error): PageDiagnosticItem => ({ kind: "console", error })),
    ...networkErrors.map((error): PageDiagnosticItem => ({ kind: "network", error })),
  ].sort((a, b) => a.error.at - b.error.at);

  const visibleItems =
    filter === "all" ? allItems : allItems.filter((item) => item.kind === filter);
  const totalCount = allItems.length;

  const send = (selected: PageDiagnosticItem[]) => {
    if (selected.length === 0) return;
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
          aria-label={t("coding.browser.errorsAria", { count: totalCount })}
          className="h-7 shrink-0 gap-1 rounded-lg border border-status-error/25 bg-status-error-subtle px-2 text-xs font-medium text-status-error hover:bg-status-error/15 hover:text-status-error"
        >
          <CircleAlert aria-hidden="true" className="size-3.5" />
          <span className="tabular-nums">{totalCount}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-96 flex-col gap-2.5 p-2.5">
        <div className="flex items-center gap-2 px-1">
          <h2 className="m-0 flex-1 text-[13px] font-medium text-foreground">
            {t("coding.browser.errorsTitle")}
          </h2>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 text-xs text-muted-foreground hover:text-foreground"
            onClick={onClear}
          >
            {t("coding.browser.clearErrors")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-7 text-xs"
            disabled={visibleItems.length === 0}
            onClick={() => send(visibleItems)}
          >
            {t("coding.browser.sendAllToAi")}
          </Button>
        </div>
        {consoleErrors.length > 0 && networkErrors.length > 0 && (
          <div className="flex items-center gap-1 px-1">
            {(
              [
                ["all", `${t("coding.browser.errorsTabAll")} (${totalCount})`],
                ["console", `${t("coding.browser.errorsTabConsole")} (${consoleErrors.length})`],
                ["network", `${t("coding.browser.errorsTabNetwork")} (${networkErrors.length})`],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={filter === key ? "secondary" : "ghost"}
                className="h-6 px-2 text-xs font-normal"
                onClick={() => setFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
        <ul
          aria-label={t("coding.browser.errorsTitle")}
          className="flex max-h-80 flex-col gap-1.5 overflow-y-auto"
        >
          {visibleItems.map((item, index) => {
            if (item.kind === "console") {
              const location = errorLocation(item.error);
              return (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: 报错只会往后追加或整体清空。
                  key={`c-${index}`}
                  className="flex items-start gap-2 rounded-lg border border-status-error/20 bg-status-error-subtle/70 p-2.5 transition-colors hover:bg-status-error-subtle"
                >
                  <div data-selectable className="min-w-0 flex-1">
                    <p className="m-0 line-clamp-3 font-mono text-xs break-all whitespace-pre-wrap text-foreground">
                      {item.error.message}
                    </p>
                    {location && (
                      <p className="m-0 mt-1 truncate text-[11px] text-muted-foreground">
                        {location}
                      </p>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0 text-xs"
                    onClick={() => send([item])}
                  >
                    {t("coding.browser.sendToAi")}
                  </Button>
                </li>
              );
            }

            return (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: 报错只会往后追加或整体清空。
                key={`n-${index}`}
                className="flex items-start gap-2 rounded-lg border border-status-error/20 bg-status-error-subtle/70 p-2.5 transition-colors hover:bg-status-error-subtle"
              >
                <div data-selectable className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-1.5">
                    <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-destructive">
                      {networkOutcomeBadge(item.error)}
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {item.error.resourceType} · {item.error.durationMs}ms
                    </span>
                  </div>
                  <p className="m-0 line-clamp-2 font-mono text-xs break-all text-foreground">
                    {item.error.url}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0 text-xs"
                  onClick={() => send([item])}
                >
                  {t("coding.browser.sendToAi")}
                </Button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** 新建标签页：列出项目配置的本机服务与自动识别到的 package.json 脚本，支持启停、跳终端、改删。 */
function NewTabPage({
  hasProject,
  servers,
  detectedServers,
  running,
  starting,
  activeTerminalFor,
  onStart,
  onStop,
  onViewTerminal,
  onAdd,
  onEdit,
  onDelete,
}: {
  hasProject: boolean;
  servers: LaunchServer[];
  detectedServers: LaunchServer[];
  running?: Set<number>;
  starting?: string;
  activeTerminalFor: (serverName: string) => string | undefined;
  onStart: (server: LaunchServer) => void;
  onStop: (server: LaunchServer) => void;
  onViewTerminal: (termTabId: string) => void;
  onAdd: () => void;
  onEdit: (server: LaunchServer, isDetected?: boolean) => void;
  onDelete: (name: string) => void;
}) {
  const { t } = useT();
  const hasAnyList = servers.length > 0 || detectedServers.length > 0;

  const renderServerRow = (server: LaunchServer, isDetected: boolean) => {
    const isStarting = starting === server.name;
    const isRunning = running?.has(server.port);
    const termTabId = activeTerminalFor(server.name);
    return (
      <li
        key={`${isDetected ? "pkg" : "cfg"}:${server.name}`}
        className="flex h-12 items-center gap-2.5 border-b border-border/60 px-3.5 last:border-b-0"
      >
        <Server aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <p
            className="m-0 truncate text-[13px] font-medium text-foreground"
            title={serverCommand(server)}
          >
            {server.name}
          </p>
          <p className="m-0 truncate font-mono text-[11px] text-muted-foreground">
            {serverCommand(server)}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          {isRunning && (
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-green-600 dark:bg-green-400"
            />
          )}
          {isStarting
            ? t("coding.browser.starting")
            : isRunning
              ? t("coding.browser.running")
              : `:${server.port}`}
        </span>
        {termTabId && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t("coding.browser.viewTerminal")}
            title={t("coding.browser.viewTerminal")}
            onClick={() => onViewTerminal(termTabId)}
          >
            <Terminal aria-hidden="true" />
          </Button>
        )}
        {termTabId && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="text-muted-foreground hover:text-destructive"
            aria-label={t("coding.browser.stopServer")}
            title={t("coding.browser.stopServer")}
            onClick={() => onStop(server)}
          >
            <Square aria-hidden="true" className="size-3.5" />
          </Button>
        )}
        <Button
          type="button"
          size="icon-sm"
          variant="secondary"
          aria-label={
            isRunning
              ? t("coding.browser.openServerAria", { name: server.name })
              : t("coding.browser.startServerAria", { name: server.name })
          }
          title={isRunning ? t("coding.browser.openAction") : t("coding.browser.startAction")}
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
        {isDetected ? (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t("coding.browser.saveToLaunchConfig")}
            title={t("coding.browser.saveToLaunchConfig")}
            onClick={() => onEdit(server, true)}
          >
            <Plus aria-hidden="true" />
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="text-muted-foreground hover:text-foreground"
                aria-label={t("coding.browser.serverActionsAria", { name: server.name })}
              >
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onEdit(server, false)}>
                <Pencil aria-hidden="true" />
                {t("coding.browser.editServer")}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => onDelete(server.name)}>
                <Trash2 aria-hidden="true" />
                {t("coding.browser.deleteServer")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </li>
    );
  };

  return (
    <div className="flex h-full flex-col items-center overflow-y-auto px-6">
      <div className="flex w-full flex-1 flex-col items-center justify-center gap-4 py-6">
        {!hasProject ? (
          <div className="flex flex-col items-center gap-2.5 text-center">
            <div className="flex size-10 items-center justify-center rounded-xl border border-border/70 bg-background text-muted-foreground">
              <Globe aria-hidden="true" className="size-5" />
            </div>
            <p className="text-xs text-muted-foreground">{t("coding.browser.enterUrlHint")}</p>
          </div>
        ) : hasAnyList ? (
          <div className="flex w-full max-w-md flex-col gap-3">
            {servers.length > 0 && (
              <ul
                aria-label={t("coding.browser.localServers")}
                className="w-full overflow-hidden rounded-xl border border-border/80 bg-background"
              >
                {servers.map((server) => renderServerRow(server, false))}
              </ul>
            )}
            {detectedServers.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="px-1 text-xs text-muted-foreground">
                  {t("coding.browser.detectedScriptsLabel")}
                </span>
                <ul
                  aria-label={t("coding.browser.detectedScriptsLabel")}
                  className="w-full overflow-hidden rounded-xl border border-border/80 bg-background"
                >
                  {detectedServers.map((server) => renderServerRow(server, true))}
                </ul>
              </div>
            )}
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={onAdd}
              >
                <Plus aria-hidden="true" />
                {t("coding.browser.addServer")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="flex size-10 items-center justify-center rounded-xl border border-border/70 bg-background text-muted-foreground">
              <Server aria-hidden="true" className="size-5" />
            </div>
            <p className="text-xs text-muted-foreground">{t("coding.browser.noProjectServers")}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={onAdd}
            >
              <Plus aria-hidden="true" />
              {t("coding.browser.addServer")}
            </Button>
          </div>
        )}
      </div>
      {hasProject && (
        <p className="shrink-0 pb-6 text-center text-sm text-muted-foreground">
          {t("coding.browser.newTabFooterLine1")}
          <br />
          {t("coding.browser.newTabFooterPrefix")}
          <code className="font-mono">{LAUNCH_CONFIG_PATH}</code>
          {t("coding.browser.newTabFooterSuffix")}
        </p>
      )}
    </div>
  );
}

function ViewportAppearancePopover({
  disabled,
  viewport,
  viewportSpec,
  scale,
  colorScheme,
  reducedMotion,
  onSelectPreset,
  onApplyCustom,
  onRotate,
  onColorSchemeChange,
  onReducedMotionChange,
}: {
  disabled: boolean;
  viewport: TabViewport;
  viewportSpec: { width: number; height: number; mobile: boolean } | null;
  scale: number;
  colorScheme: BrowserColorScheme;
  reducedMotion: BrowserReducedMotion;
  onSelectPreset: (preset: Viewport) => void;
  onApplyCustom: (width: number, height: number) => void;
  onRotate: () => void;
  onColorSchemeChange: (scheme: BrowserColorScheme) => void;
  onReducedMotionChange: (motion: BrowserReducedMotion) => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [widthInput, setWidthInput] = useState("1280");
  const [heightInput, setHeightInput] = useState("800");

  useEffect(() => {
    if (!open) return;
    setWidthInput(String(viewportSpec?.width ?? 1280));
    setHeightInput(String(viewportSpec?.height ?? 800));
  }, [open, viewportSpec?.width, viewportSpec?.height]);

  const isActive = viewport !== "responsive" || colorScheme !== "auto" || reducedMotion !== "auto";

  const commitCustom = () => {
    const w = Number(widthInput);
    const h = Number(heightInput);
    if (Number.isFinite(w) && Number.isFinite(h) && w >= 200 && h >= 200) {
      onApplyCustom(w, h);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant={isActive ? "secondary" : "ghost"}
          disabled={disabled}
          className={isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground"}
          aria-label={t("coding.browser.viewportAndTheme")}
          title={t("coding.browser.viewportAndTheme")}
        >
          <MonitorSmartphone aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-3 p-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-foreground">
              {t("coding.browser.viewport")}
            </span>
            {viewportSpec && (
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {Math.round(scale * 100)}%
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1">
            {VIEWPORTS.map((item) => {
              const selected = viewport === item.value;
              return (
                <Button
                  key={item.value}
                  type="button"
                  size="sm"
                  variant={selected ? "secondary" : "ghost"}
                  className="h-7 justify-between px-2 text-xs font-normal"
                  onClick={() => onSelectPreset(item.value)}
                >
                  <span className="truncate">{item.label}</span>
                  {item.size && (
                    <span className="text-[10px] text-muted-foreground tabular-nums">
                      {item.size[0]}
                    </span>
                  )}
                </Button>
              );
            })}
          </div>
          <form
            className="mt-1 flex items-center gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              commitCustom();
            }}
          >
            <label className="flex min-w-0 flex-1 items-center gap-1 rounded-md border border-border/80 bg-background px-2 py-1 text-xs">
              <span className="text-muted-foreground">{t("coding.browser.widthLabel")}</span>
              <input
                value={widthInput}
                onChange={(event) => setWidthInput(event.target.value)}
                onBlur={commitCustom}
                inputMode="numeric"
                className="w-full min-w-0 bg-transparent text-foreground tabular-nums outline-none"
              />
            </label>
            <span className="text-xs text-muted-foreground">×</span>
            <label className="flex min-w-0 flex-1 items-center gap-1 rounded-md border border-border/80 bg-background px-2 py-1 text-xs">
              <span className="text-muted-foreground">{t("coding.browser.heightLabel")}</span>
              <input
                value={heightInput}
                onChange={(event) => setHeightInput(event.target.value)}
                onBlur={commitCustom}
                inputMode="numeric"
                className="w-full min-w-0 bg-transparent text-foreground tabular-nums outline-none"
              />
            </label>
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              disabled={!viewportSpec}
              aria-label={t("coding.browser.viewportRotate")}
              title={t("coding.browser.viewportRotate")}
              onClick={onRotate}
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
            </Button>
          </form>
        </div>

        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5">
          <span className="text-xs font-medium text-foreground">
            {t("coding.browser.colorScheme")}
          </span>
          <div className="grid grid-cols-3 gap-1">
            {(["auto", "light", "dark"] as const).map((scheme) => (
              <Button
                key={scheme}
                type="button"
                size="sm"
                variant={colorScheme === scheme ? "secondary" : "outline"}
                className="h-7 gap-1 px-2 text-xs font-normal"
                onClick={() => onColorSchemeChange(scheme)}
              >
                {scheme === "light" ? (
                  <Sun aria-hidden="true" className="size-3" />
                ) : scheme === "dark" ? (
                  <Moon aria-hidden="true" className="size-3" />
                ) : (
                  <Monitor aria-hidden="true" className="size-3" />
                )}
                <span className="truncate">{t(`coding.browser.colorScheme.${scheme}`)}</span>
              </Button>
            ))}
          </div>
          <label className="mt-1 flex cursor-pointer items-center justify-between rounded-md px-1 py-1 text-xs text-foreground hover:bg-accent/50">
            <span>{t("coding.browser.reducedMotion")}</span>
            <input
              type="checkbox"
              checked={reducedMotion === "reduce"}
              onChange={(event) => onReducedMotionChange(event.target.checked ? "reduce" : "auto")}
              className="accent-primary"
            />
          </label>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function BrowserNote({ children }: { children: string }) {
  return (
    <p className="flex h-full items-center justify-center px-6 text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** Electron 原生视图在主框架加载失败时没有内置错误页，这里盖一层清晰的失败说明与重试入口。 */
function LoadErrorPage({
  url,
  description,
  code,
  onReload,
  onOpenInChrome,
}: {
  url: string;
  description: string;
  code: number;
  onReload: () => void;
  onOpenInChrome: () => void;
}) {
  const { t } = useT();
  return (
    <div className="flex h-full flex-col items-center justify-center px-6">
      <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-border/80 bg-background p-6 text-center">
        <CircleAlert aria-hidden="true" className="size-6 text-destructive" />
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-sm font-medium text-foreground">
            {t("coding.browser.loadFailedTitle")}
          </h2>
          <p data-selectable className="m-0 break-all font-mono text-xs text-muted-foreground">
            {url}
          </p>
          <p data-selectable className="m-0 font-mono text-xs text-muted-foreground">
            {description} ({code})
          </p>
        </div>
        <p className="m-0 text-xs text-muted-foreground">{t("coding.browser.loadFailedHint")}</p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button type="button" size="sm" onClick={onReload}>
            <RotateCw aria-hidden="true" />
            {t("coding.browser.reload")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onOpenInChrome}>
            <Globe aria-hidden="true" />
            {t("coding.browser.openInChrome")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ServerDialog({
  open,
  initial,
  editingName,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  initial?: LaunchServer;
  editingName?: string;
  onOpenChange: (open: boolean) => void;
  onSave: (server: LaunchServer, previousName?: string) => Promise<void>;
}) {
  const { t } = useT();
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [port, setPort] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setCommand(initial ? serverCommand(initial) : "");
    setPort(initial ? String(initial.port) : "");
    setError(undefined);
  }, [open, initial]);

  const submit = async () => {
    const [runtimeExecutable, ...runtimeArgs] = splitCommandLine(command);
    const portNumber = Number(port);
    if (!name.trim()) return setError(t("coding.browser.addServer.nameRequired"));
    if (!runtimeExecutable) return setError(t("coding.browser.addServer.commandRequired"));
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535)
      return setError(t("coding.browser.addServer.portInvalid"));
    setSaving(true);
    try {
      await onSave(
        { name: name.trim(), runtimeExecutable, runtimeArgs, port: portNumber },
        editingName,
      );
      onOpenChange(false);
    } catch {
      setError(t("coding.browser.addServer.saveFailed", { path: LAUNCH_CONFIG_PATH }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={editingName ? t("coding.browser.editServer") : t("coding.browser.addServer")}
      description={t("coding.browser.addServer.description", { path: LAUNCH_CONFIG_PATH })}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="add-server" disabled={saving}>
            {t("common.save")}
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
          label={t("coding.browser.addServer.nameLabel")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="dev"
        />
        <TextField
          label={t("coding.browser.addServer.commandLabel")}
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          placeholder="pnpm dev"
          helper={t("coding.browser.addServer.commandHelper")}
          spellCheck={false}
        />
        <TextField
          label={t("coding.browser.addServer.portLabel")}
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
