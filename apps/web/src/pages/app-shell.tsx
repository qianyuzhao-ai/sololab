import {
  DEFAULT_SCREENSHOT_SHORTCUT,
  formatShortcutForDisplay,
  type ScreenshotSettings,
} from "@sololab/desktop/api";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, PanelLeft, Scissors, Settings } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../components/ui/button.tsx";
import { Kbd, KbdGroup } from "../components/ui/kbd.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../components/ui/tooltip.tsx";
import { useT } from "../lib/i18n/index.ts";
import { desktop, isDesktop } from "../lib/platform.ts";
import { matchAppShortcut } from "../lib/shortcuts.ts";
import { useAppUpdater } from "../lib/use-app-updater.ts";

type Shell = {
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  codingTitlebar: HTMLDivElement | null;
  registerRightSidebarToggle: (handler: (() => void) | null) => void;
};
const ShellContext = createContext<Shell>({
  sidebarOpen: true,
  setSidebarOpen: () => {},
  codingTitlebar: null,
  registerRightSidebarToggle: () => {},
});

export type AppModule = "coding" | "notes" | "canvas";

/**
 * 现在在哪个功能里。看地址：/notes 开头是笔记，/canvas 开头是画布，其他是 Coding。
 * 设置是盖在上面的弹窗，开着的时候底下还是原来那个功能，所以在 /settings 时沿用之前的。
 */
export function useActiveModule(): AppModule {
  const pathname = useLocation({ select: (location) => location.pathname });
  const last = useRef<AppModule>("coding");
  if (!pathname.startsWith("/settings")) {
    if (pathname.startsWith("/notes")) last.current = "notes";
    else if (pathname.startsWith("/canvas")) last.current = "canvas";
    else last.current = "coding";
  }
  return last.current;
}

/** 工作台里的页面用它读外框的状态，比如左栏现在是不是收起来了；把左栏拖到底时也用它收起左栏。 */
export function useShell() {
  return useContext(ShellContext);
}

/**
 * Mac 端的窗口外框（v3.0 全高统一侧栏架构）。
 *
 * - 去掉顶部横切灰条和旧版 44px 左侧功能栏，让左侧 Sidebar 直接贯通到窗口最顶端与 macOS 交通灯融为一体。
 * - 右侧主内容区以圆角实色面板悬浮在柔和的侧栏底色之中。
 */
export function AppShell({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const module = useActiveModule();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const href = useLocation({ select: (location) => location.href });
  const isSettingsOpen = pathname.startsWith("/settings");
  const lastNonSettingsHref = useRef("/");
  if (!isSettingsOpen && href.startsWith("/") && !href.startsWith("//")) {
    lastNonSettingsHref.current = href;
  }

  const rightSidebarToggle = useRef<(() => void) | null>(null);
  const registerRightSidebarToggle = useCallback((handler: (() => void) | null) => {
    rightSidebarToggle.current = handler;
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = matchAppShortcut(event);
      if (!action) return;

      switch (action) {
        case "toggle-left-sidebar": {
          if (isSettingsOpen) return;
          event.preventDefault();
          event.stopPropagation();
          setSidebarOpen((open) => !open);
          return;
        }
        case "toggle-right-sidebar": {
          if (isSettingsOpen || module !== "coding" || !rightSidebarToggle.current) return;
          event.preventDefault();
          event.stopPropagation();
          rightSidebarToggle.current();
          return;
        }
        case "toggle-settings": {
          event.preventDefault();
          event.stopPropagation();
          if (isSettingsOpen) {
            void navigate({ href: lastNonSettingsHref.current });
          } else {
            void navigate({ to: "/settings/general", state: { settingsReturnTo: href } });
          }
          return;
        }
        case "switch-coding": {
          event.preventDefault();
          event.stopPropagation();
          if (pathname !== "/") void navigate({ to: "/" });
          return;
        }
        case "switch-notes": {
          event.preventDefault();
          event.stopPropagation();
          if (pathname !== "/notes") void navigate({ to: "/notes" });
          return;
        }
        case "switch-canvas": {
          event.preventDefault();
          event.stopPropagation();
          if (pathname !== "/canvas") void navigate({ to: "/canvas" });
          return;
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [href, isSettingsOpen, module, navigate, pathname]);

  return (
    <ShellContext
      value={{ sidebarOpen, setSidebarOpen, codingTitlebar: null, registerRightSidebarToggle }}
    >
      <TooltipProvider>
        <div
          data-window-shell
          className="flex h-dvh w-full overflow-hidden bg-sidebar text-sidebar-foreground"
        >
          {children}
        </div>
      </TooltipProvider>
    </ShellContext>
  );
}

/**
 * 全高侧栏顶部 44px 栏：左侧留给 macOS 红黄绿交通灯（桌面端 `pl-20`），右侧靠边放侧栏折叠按钮。
 * 空白处挂 `data-drag-region`，按住可直接拖动窗口。
 */
export function SidebarTopBar() {
  const { sidebarOpen, setSidebarOpen } = useShell();
  const { t } = useT();
  return (
    <div
      data-drag-region
      className={`flex h-11 shrink-0 items-center justify-end pr-2.5 select-none ${isDesktop ? "pl-20" : "pl-2.5"}`}
    >
      <ShellButton
        label={sidebarOpen ? t("shell.collapseSidebar") : t("shell.expandSidebar")}
        shortcut="["
        onClick={() => setSidebarOpen(!sidebarOpen)}
      >
        <PanelLeft />
      </ShellButton>
    </div>
  );
}

/**
 * 侧栏收起时放在主内容区顶栏最左侧的控制组：桌面端先让出交通灯位置，再放展开侧栏按钮（及可选返回入口）。
 */
export function CollapsedSidebarHeaderLead({
  showBack = false,
  children,
}: {
  showBack?: boolean;
  children?: ReactNode;
}) {
  const { setSidebarOpen } = useShell();
  const { t } = useT();
  return (
    <div
      data-drag-region
      className={`flex shrink-0 items-center gap-1 select-none ${isDesktop ? "pl-18" : ""}`}
    >
      <ShellButton
        label={t("shell.expandSidebar")}
        shortcut="["
        onClick={() => setSidebarOpen(true)}
      >
        <PanelLeft />
      </ShellButton>
      {showBack && (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
          asChild
        >
          <Link to="/">
            <ArrowLeft className="size-3.5" />
            {t("shell.nav.back")}
          </Link>
        </Button>
      )}
      {children}
    </div>
  );
}

/**
 * 统一侧栏底部工具栏（设置 icon + 截屏 icon），在 Coding / Notes / Canvas 侧栏底部复用。
 */
export function SidebarFooterBar() {
  const { t } = useT();
  const href = useLocation({ select: (location) => location.href });
  const navigate = useNavigate();
  const { state: updater } = useAppUpdater();
  const [screenshotSettings, setScreenshotSettings] = useState<ScreenshotSettings>();

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void desktop()
      .screenshot.settings()
      .then((value) => {
        if (active) setScreenshotSettings(value);
      })
      .catch(() => {});
    const off = desktop().screenshot.onSettingsChanged((next) => setScreenshotSettings(next));
    return () => {
      active = false;
      off();
    };
  }, []);

  const hasReadyUpdate = updater.phase === "downloaded";
  const settingsTooltip = hasReadyUpdate
    ? t("shell.nav.settingsWithUpdate", { version: updater.availableVersion ?? "" })
    : t("shell.nav.settings");
  const shortcutGlyphs =
    screenshotSettings?.enabled !== false
      ? formatShortcutForDisplay(screenshotSettings?.shortcut ?? DEFAULT_SCREENSHOT_SHORTCUT)
      : [];

  return (
    <footer className="flex h-11 shrink-0 items-center gap-1 border-t border-sidebar-border px-2.5 select-none">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="relative text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            asChild
          >
            <Link
              to="/settings/general"
              state={{ settingsReturnTo: href }}
              aria-label={t("shell.nav.settings")}
            >
              <Settings />
              {hasReadyUpdate && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 right-1 size-2 rounded-full bg-status-success"
                />
              )}
            </Link>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" align="start">
          {settingsTooltip}
          <KbdGroup>
            <Kbd>⌘</Kbd>
            <Kbd>,</Kbd>
          </KbdGroup>
        </TooltipContent>
      </Tooltip>
      {isDesktop && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              aria-label={t("shell.nav.screenshot")}
              onClick={async () => {
                const res = await desktop()
                  .screenshot.start()
                  .catch(() => null);
                if (res && !res.ok && res.reason === "permission-denied") {
                  void navigate({
                    to: "/settings/screenshot",
                    state: { settingsReturnTo: href },
                  });
                }
              }}
            >
              <Scissors />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" align="start">
            {t("shell.nav.screenshot")}
            {shortcutGlyphs.length > 0 && (
              <KbdGroup>
                {shortcutGlyphs.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </KbdGroup>
            )}
          </TooltipContent>
        </Tooltip>
      )}
    </footer>
  );
}

/** 标题栏 / 侧栏顶部的小图标按钮，带悬停提示。 */
function ShellButton({
  label,
  shortcut,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {shortcut && (
          <KbdGroup>
            <Kbd>⌘</Kbd>
            <Kbd>{shortcut}</Kbd>
          </KbdGroup>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
