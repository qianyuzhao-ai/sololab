import { Link, Outlet, useLocation, useMatchRoute, useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArrowLeft,
  BarChart3,
  Bot,
  Brain,
  CodeXml,
  Library,
  type LucideIcon,
  Palette,
  Puzzle,
  Scissors,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {
  createContext,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
import { Kbd } from "../../components/ui/kbd.tsx";
import { TooltipProvider } from "../../components/ui/tooltip.tsx";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";
import { useAppUpdater } from "../../lib/use-app-updater.ts";

export type SettingsRoutePath =
  | "/settings/general"
  | "/settings/screenshot"
  | "/settings/ai"
  | "/settings/memory"
  | "/settings/mcp"
  | "/settings/skills"
  | "/settings/context"
  | "/settings/coding/general"
  | "/settings/coding/editor"
  | "/settings/coding/usage"
  | "/settings/coding/archived";

export const SETTINGS_CLOSE_REQUEST_EVENT = "sololab:settings-close-request";

type UnsavedGuardState = {
  dirty: boolean;
  message: string;
};

type PendingLeave = { kind: "close" } | { kind: "navigate"; to: SettingsRoutePath };

const SettingsGuardContext = createContext<((state: UnsavedGuardState | null) => void) | null>(
  null,
);

const SettingsHeaderActionContext = createContext<((action: ReactNode) => void) | null>(null);

/**
 * 注册当前设置页的未保存改动守卫。
 * 只要 dirty 为 true，点击返回工作台、按 Esc / ⌘, 或切去左侧其他设置页时都会先弹确认框，防止手滑丢改动。
 */
export function useSettingsUnsavedGuard(dirty: boolean, message?: string) {
  const setGuard = useContext(SettingsGuardContext);
  const { t } = useT();
  const effectiveMessage = message ?? t("settings.layout.unsaved.defaultMessage");
  useEffect(() => {
    if (!setGuard) return;
    setGuard(dirty ? { dirty: true, message: effectiveMessage } : null);
    return () => setGuard(null);
  }, [dirty, effectiveMessage, setGuard]);
}

/**
 * 在右侧浮卡无下划线顶栏的右侧放一个页面级操作区（例如 ACP Agents 的重新检测、Usage 的刷新）。
 */
export function useSettingsHeaderAction(action: ReactNode) {
  const setHeaderAction = useContext(SettingsHeaderActionContext);
  useEffect(() => {
    if (!setHeaderAction) return;
    setHeaderAction(action);
    return () => setHeaderAction(null);
  }, [action, setHeaderAction]);
}

/** 判断当前组件是否挂在 SettingsLayout 外壳内（单测或独立 Story 渲染时回退为页内显示操作区）。 */
export function useHasSettingsHeaderSlot(): boolean {
  return useContext(SettingsHeaderActionContext) !== null;
}

/** 只接受站内路径，避免把外部地址当成返回位置。 */
function safeReturnTo(value: string | undefined): string {
  return value?.startsWith("/") && !value.startsWith("//") && !value.startsWith("/settings")
    ? value
    : "/";
}

type NavEntry = {
  to: SettingsRoutePath;
  labelKey: MessageKey;
  icon: LucideIcon;
};

type NavSection = {
  labelKey: MessageKey;
  items: NavEntry[];
};

const NAV_SECTIONS: NavSection[] = [
  {
    labelKey: "settings.layout.group.general",
    items: [
      { to: "/settings/general", labelKey: "settings.layout.nav.general", icon: Palette },
      {
        to: "/settings/coding/general",
        labelKey: "settings.layout.nav.codingGeneral",
        icon: CodeXml,
      },
      { to: "/settings/screenshot", labelKey: "settings.layout.nav.screenshot", icon: Scissors },
    ],
  },
  {
    labelKey: "settings.layout.group.aiAgents",
    items: [
      { to: "/settings/coding/editor", labelKey: "settings.layout.nav.codingAgent", icon: Bot },
      { to: "/settings/ai", labelKey: "settings.layout.nav.ai", icon: Sparkles },
      { to: "/settings/memory", labelKey: "settings.layout.nav.memory", icon: Brain },
    ],
  },
  {
    labelKey: "settings.layout.group.extensions",
    items: [
      { to: "/settings/mcp", labelKey: "settings.layout.nav.mcp", icon: Puzzle },
      { to: "/settings/skills", labelKey: "settings.layout.nav.skills", icon: Library },
      {
        to: "/settings/context",
        labelKey: "settings.layout.nav.contextBudget",
        icon: SlidersHorizontal,
      },
    ],
  },
  {
    labelKey: "settings.layout.group.workspace",
    items: [
      {
        to: "/settings/coding/usage",
        labelKey: "settings.layout.nav.codingUsage",
        icon: BarChart3,
      },
      {
        to: "/settings/coding/archived",
        labelKey: "settings.layout.nav.codingArchived",
        icon: Archive,
      },
    ],
  },
];

const ROUTE_LABEL_MAP: Record<string, MessageKey> = Object.fromEntries(
  NAV_SECTIONS.flatMap((section) => section.items.map((item) => [item.to, item.labelKey])),
);

/** 检查焦点是否在输入框、下拉框或弹窗里，避免按 Esc 误关整个设置页。 */
function shouldIgnoreEscape(target: EventTarget | null): boolean {
  if (
    document.querySelector(
      '[data-state="open"][role="dialog"], [data-state="open"][role="alertdialog"], [data-state="open"][role="listbox"], [data-state="open"][role="menu"]',
    )
  ) {
    return true;
  }
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest("[data-recording-shortcut='true']")) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

/**
 * 全窗口浮卡版设置外壳（v3.0 方案 A）：
 * - 左侧 240px 全高毛玻璃/微灰底侧栏：红绿灯安全区 → 返回工作台按钮 → 3 组 8 项导航 → 底部无分割线版本与更新栏
 * - 右侧独立圆角浮卡：无底边下划线顶栏与红绿灯齐平，下方内容区独立滚动
 */
export function SettingsLayout() {
  const { t } = useT();
  const navigate = useNavigate();
  // 切换设置页用的是 replace，不带 state，所以第一次打开时就把返回位置记下来。
  const opener = useLocation({ select: (location) => location.state.settingsReturnTo });
  const pathname = useLocation({ select: (location) => location.pathname });
  const hash = useLocation({ select: (location) => location.hash });
  const returnTo = useRef(safeReturnTo(opener));
  const scrollRef = useRef<HTMLDivElement>(null);

  const [guard, setGuard] = useState<UnsavedGuardState | null>(null);
  const [pendingLeave, setPendingLeave] = useState<PendingLeave | null>(null);
  const [headerAction, setHeaderAction] = useState<ReactNode>(null);

  useEffect(() => {
    // 切换页面且没带锚点跳转时自动回顶，避免带着上一页的滚动位置进新页面。
    if (pathname && !hash && !window.location.hash) {
      scrollRef.current?.scrollTo({ top: 0 });
    }
  }, [hash, pathname]);

  const performClose = useCallback(() => {
    setGuard(null);
    void navigate({ href: returnTo.current });
  }, [navigate]);

  const requestClose = useCallback(() => {
    if (guard?.dirty) {
      setPendingLeave({ kind: "close" });
      return;
    }
    performClose();
  }, [guard?.dirty, performClose]);

  // 监听 Esc 键与 AppShell 派发的 ⌘, 关闭请求，统一走未保存守卫。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (pendingLeave) return;
      if (shouldIgnoreEscape(event.target)) return;
      event.preventDefault();
      requestClose();
    };
    const onExternalClose = () => {
      requestClose();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener(SETTINGS_CLOSE_REQUEST_EVENT, onExternalClose);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(SETTINGS_CLOSE_REQUEST_EVENT, onExternalClose);
    };
  }, [pendingLeave, requestClose]);

  const handleNavAttempt = (event: MouseEvent<HTMLAnchorElement>, to: SettingsRoutePath) => {
    if (!guard?.dirty) return;
    event.preventDefault();
    setPendingLeave({ kind: "navigate", to });
  };

  const handleConfirmDiscard = () => {
    const action = pendingLeave;
    setPendingLeave(null);
    setGuard(null);
    if (!action) return;
    if (action.kind === "close") {
      void navigate({ href: returnTo.current });
      return;
    }
    void navigate({ to: action.to, replace: true });
  };

  const currentLabelKey = ROUTE_LABEL_MAP[pathname] ?? "settings.layout.nav.general";
  const isExtensionsPage =
    pathname === "/settings/mcp" ||
    pathname === "/settings/skills" ||
    pathname === "/settings/context";
  const isWidePage = pathname === "/settings/coding/usage";
  const contentMaxWidthClass = isExtensionsPage
    ? "max-w-[920px]"
    : isWidePage
      ? "max-w-[820px]"
      : "max-w-[700px]";

  return (
    <TooltipProvider>
      <SettingsGuardContext value={setGuard}>
        <SettingsHeaderActionContext value={setHeaderAction}>
          <div
            data-window-shell
            className="fixed inset-0 z-40 flex h-dvh w-full overflow-hidden bg-sidebar text-sidebar-foreground"
          >
            {/* 左侧全高设置侧栏 */}
            <aside
              aria-label={t("settings.layout.title")}
              data-surface="sidebar"
              className="flex w-60 shrink-0 flex-col px-2.5 pb-2.5 select-none"
            >
              {/* 顶部 macOS 红绿灯安全区 + 窗口拖拽区 */}
              <div data-drag-region className={isDesktop ? "h-11 shrink-0" : "h-3 shrink-0"} />

              {/* 返回工作台按钮 */}
              <button
                type="button"
                onClick={requestClose}
                className="mb-3 flex h-8 w-full cursor-pointer items-center justify-between rounded-lg border border-border/75 bg-background/85 px-2.5 text-[13px] font-medium text-foreground transition-colors hover:bg-background"
              >
                <span className="flex items-center gap-2 truncate">
                  <ArrowLeft
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                  <span className="truncate">{t("settings.layout.backToWorkspace")}</span>
                </span>
                <Kbd className="bg-muted/80 px-1.5 py-0 text-[10px] font-normal text-muted-foreground">
                  Esc
                </Kbd>
              </button>

              {/* 3 组设置导航 */}
              <nav
                aria-label={t("settings.layout.title")}
                className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pt-1"
              >
                {NAV_SECTIONS.map((section) => (
                  <section
                    key={section.labelKey}
                    aria-label={t(section.labelKey)}
                    className="flex flex-col gap-0.5"
                  >
                    <h3 className="m-0 px-2.5 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
                      {t(section.labelKey)}
                    </h3>
                    <div className="flex flex-col gap-0.5">
                      {section.items.map((item) => (
                        <NavItem
                          key={item.to}
                          to={item.to}
                          icon={item.icon}
                          onAttemptLeave={handleNavAttempt}
                        >
                          {t(item.labelKey)}
                        </NavItem>
                      ))}
                    </div>
                  </section>
                ))}
              </nav>

              {/* 底部极简版本与自动更新栏（无分割线） */}
              <SidebarUpdaterFooter />
            </aside>

            {/* 右侧独立圆角浮卡 */}
            <main className="my-1.5 mr-1.5 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-background text-foreground">
              {/* 无底边下划线顶栏，与 macOS 红绿灯垂直齐平 */}
              <header
                data-drag-region
                className="flex h-9 shrink-0 items-center justify-between gap-3 px-6 pb-1.5 select-none"
              >
                <div className="flex min-w-0 items-center gap-1.5 text-xs">
                  <span className="text-muted-foreground">{t("settings.layout.title")}</span>
                  <span aria-hidden="true" className="text-muted-foreground/45">
                    /
                  </span>
                  <span className="truncate font-medium text-foreground">{t(currentLabelKey)}</span>
                </div>
                {headerAction && (
                  <div className="flex shrink-0 items-center gap-2" data-no-drag>
                    {headerAction}
                  </div>
                )}
              </header>

              {/* 独立滚动内容区 */}
              <div
                ref={scrollRef}
                className="flex min-h-0 min-w-0 flex-1 justify-center overflow-y-auto overscroll-contain px-6 pt-3 pb-10 sm:px-8"
              >
                <div className={`w-full ${contentMaxWidthClass}`}>
                  <Outlet />
                </div>
              </div>
            </main>
          </div>

          <AlertDialog
            open={Boolean(pendingLeave)}
            onOpenChange={(open) => {
              if (!open) setPendingLeave(null);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("settings.layout.unsaved.title")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {guard?.message ?? t("settings.layout.unsaved.fallbackDescription")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("settings.layout.unsaved.keepEditing")}</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={handleConfirmDiscard}>
                  {t("settings.layout.unsaved.discard")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </SettingsHeaderActionContext>
      </SettingsGuardContext>
    </TooltipProvider>
  );
}

function NavItem({
  to,
  icon: Icon,
  children,
  onAttemptLeave,
}: {
  to: SettingsRoutePath;
  icon: LucideIcon;
  children: string;
  onAttemptLeave: (event: MouseEvent<HTMLAnchorElement>, to: SettingsRoutePath) => void;
}) {
  const matchRoute = useMatchRoute();
  const isActive = Boolean(matchRoute({ to, fuzzy: true }));
  return (
    <Link
      to={to}
      replace
      onClick={(event) => {
        if (!isActive) onAttemptLeave(event, to);
      }}
      className={`flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] no-underline transition-colors ${
        isActive
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "font-normal text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
      }`}
    >
      <Icon
        aria-hidden="true"
        className={`size-[15px] shrink-0 stroke-[1.7] ${
          isActive ? "text-foreground" : "text-muted-foreground"
        }`}
      />
      <span className="truncate">{children}</span>
    </Link>
  );
}

/** 侧栏底部极简版本号与更新状态栏，把旧版占空间的 About & Updates 卡片收进这里。 */
function SidebarUpdaterFooter() {
  const { t } = useT();
  const { state: updater, checkForUpdates, quitAndInstall } = useAppUpdater();
  const [installing, setInstalling] = useState(false);

  const version = updater.currentVersion || __APP_VERSION__;
  const busy =
    updater.phase === "checking" ||
    updater.phase === "available" ||
    updater.phase === "downloading" ||
    installing;
  const ready = updater.phase === "downloaded";
  const disabled = updater.phase === "disabled";

  const handleClick = async () => {
    if (busy || disabled) return;
    if (ready) {
      setInstalling(true);
      try {
        await quitAndInstall();
      } catch {
        setInstalling(false);
      }
      return;
    }
    await checkForUpdates().catch(() => {});
  };

  let label: string;
  if (installing) {
    label = t("settings.layout.updater.restarting");
  } else if (ready) {
    label = t("settings.layout.updater.restart", {
      version: updater.availableVersion ?? "",
    });
  } else if (updater.phase === "checking" || updater.phase === "available") {
    label = t("settings.layout.updater.checking");
  } else if (updater.phase === "downloading") {
    label = t("settings.layout.updater.downloading", {
      progress: Math.round(updater.progress ?? 0),
    });
  } else if (updater.phase === "not-available") {
    label = t("settings.layout.updater.upToDate");
  } else if (updater.phase === "error") {
    label = t("settings.layout.updater.retry");
  } else {
    label = t("settings.layout.updater.check");
  }

  return (
    <div className="flex shrink-0 items-center justify-between gap-2 px-2 pt-3 pb-1 text-[11px]">
      <span className="font-mono text-muted-foreground/80">v{version}</span>
      {disabled ? (
        <span className="text-muted-foreground/60">
          {t("settings.general.update.btnUnavailable")}
        </span>
      ) : ready ? (
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleClick()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-status-success-subtle px-2 py-0.5 text-[11px] font-medium text-status-success transition-opacity hover:opacity-85 disabled:cursor-default disabled:opacity-60"
        >
          <span aria-hidden="true" className="size-1.5 rounded-full bg-status-success" />
          <span className="truncate">{label}</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleClick()}
          title={updater.message}
          className={`cursor-pointer truncate text-[11px] font-medium transition-colors disabled:cursor-default ${
            updater.phase === "not-available"
              ? "text-muted-foreground/70 hover:text-foreground"
              : updater.phase === "error"
                ? "text-destructive hover:opacity-85"
                : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {label}
        </button>
      )}
    </div>
  );
}
