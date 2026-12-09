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
 * Mac 端的窗口外框（v3.0 去掉了旧版左侧功能栏，全部入口收进统一侧栏）。
 *
 * - 外框在 Mac 上透出原生材质，并叠 sidebar 底色；内部侧栏与主区保持实色。
 * - 顶部保留 macOS 交通灯避让区、侧栏折叠按钮与 Coding 标题栏挂载点。
 */
export function AppShell({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [codingTitlebar, setCodingTitlebar] = useState<HTMLDivElement | null>(null);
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
      value={{ sidebarOpen, setSidebarOpen, codingTitlebar, registerRightSidebarToggle }}
    >
      <TooltipProvider>
        <div data-window-shell className="flex h-dvh flex-col bg-sidebar text-sidebar-foreground">
          <TitleBar
            module={module}
            sidebarOpen={sidebarOpen}
            showCodingTitlebar={module === "coding"}
            onCodingTitlebar={setCodingTitlebar}
            onToggleSidebar={() => setSidebarOpen((open) => !open)}
          />
          <div className="flex min-h-0 flex-1">
            <div
              data-workspace-frame
              className="mx-1.5 mb-1.5 flex min-w-0 flex-1 overflow-hidden rounded-xl bg-background text-foreground shadow-xs ring-1 ring-border"
            >
              {children}
            </div>
          </div>
        </div>
      </TooltipProvider>
    </ShellContext>
  );
}

/**
 * 顶部标题栏：紧跟 macOS 交通灯放侧栏展开/隐藏按钮，其余空白给 Coding 页面挂载标题与工具栏。
 * 当用户停在 Notes / Canvas 且收起侧栏时，这里顺手提供一个返回按钮，避免切不回主视图。
 */
function TitleBar({
  module,
  sidebarOpen,
  showCodingTitlebar,
  onToggleSidebar,
  onCodingTitlebar,
}: {
  module: AppModule;
  sidebarOpen: boolean;
  /** Coding 往标题栏里放的东西（当前会话、面板开关），切到别的功能时藏起来。 */
  showCodingTitlebar: boolean;
  onToggleSidebar: () => void;
  onCodingTitlebar: (node: HTMLDivElement | null) => void;
}) {
  const { t } = useT();
  return (
    <header
      data-window-chrome
      data-surface="sidebar"
      data-drag-region
      className={`relative flex h-10.75 shrink-0 items-center gap-1 select-none [&_[data-slot=button]:enabled:hover]:bg-foreground/15! ${isDesktop ? "pl-20" : "pl-2"}`}
    >
      <ShellButton
        label={sidebarOpen ? t("shell.collapseSidebar") : t("shell.expandSidebar")}
        shortcut="["
        onClick={onToggleSidebar}
      >
        <PanelLeft />
      </ShellButton>
      {!sidebarOpen && module !== "coding" && (
        <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" asChild>
          <Link to="/">
            <ArrowLeft className="size-3.5" />
            {t("shell.nav.back")}
          </Link>
        </Button>
      )}
      <div
        ref={onCodingTitlebar}
        hidden={!showCodingTitlebar}
        className="flex h-full min-w-0 flex-1 items-center"
        data-drag-region
      />
    </header>
  );
}

/**
 * 统一侧栏底部工具栏（设置 icon + 截屏 icon），在 Coding / Notes / Canvas 侧栏底部复用。
 * 原来放在左侧功能栏底部的入口全部收口到这里。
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
          <Button variant="ghost" size="icon-sm" className="relative" asChild>
            <Link
              to="/settings/general"
              state={{ settingsReturnTo: href }}
              aria-label={t("shell.nav.settings")}
            >
              <Settings />
              {hasReadyUpdate && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 right-1 size-2 rounded-full bg-green-600 dark:bg-green-400"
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

/** 标题栏上的小图标按钮，带悬停提示。 */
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
          size="icon"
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
