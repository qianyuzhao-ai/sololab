import {
  DEFAULT_SCREENSHOT_SHORTCUT,
  formatShortcutForDisplay,
  type ScreenshotSettings,
} from "@sololab/desktop/api";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { CodeXml, NotebookText, PanelLeft, PenTool, Scissors, Settings } from "lucide-react";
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
 * Mac 端的窗口外框。
 *
 * - 外框在 Mac 上透出原生材质，并叠 sidebar 底色；内部侧栏保持实色。
 * - 里面是一块内容面板，页面放在里面。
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
            sidebarOpen={sidebarOpen}
            showCodingTitlebar={module === "coding"}
            onCodingTitlebar={setCodingTitlebar}
            onToggleSidebar={() => setSidebarOpen((open) => !open)}
          />
          <div className="flex min-h-0 flex-1">
            <Rail module={module} />
            <div
              data-workspace-frame
              className="mr-1.5 mb-1.5 flex min-w-0 flex-1 overflow-hidden rounded-xl bg-background text-foreground shadow-xs ring-1 ring-border"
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
 * 导航操作紧跟 macOS 窗口控制按钮，剩下的空白留给 Coding 页面往里放内容。
 * 空白处可以拖动窗口（data-drag-region，样式见 styles.css；里面的按钮点击不会拖）。
 */
function TitleBar({
  sidebarOpen,
  showCodingTitlebar,
  onToggleSidebar,
  onCodingTitlebar,
}: {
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
      className={`relative flex h-10.75 shrink-0 items-center gap-1 select-none [&_[data-slot=button]:enabled:hover]:bg-foreground/20! ${isDesktop ? "pl-20" : "pl-2"}`}
    >
      <ShellButton
        label={sidebarOpen ? t("shell.collapseSidebar") : t("shell.expandSidebar")}
        shortcut="["
        onClick={onToggleSidebar}
      >
        <PanelLeft />
      </ShellButton>
      <div
        ref={onCodingTitlebar}
        hidden={!showCodingTitlebar}
        className="flex h-full min-w-0 flex-1 items-center"
        data-drag-region
      />
    </header>
  );
}

/** 左边一列：上面是功能入口，下面是截屏与设置。 */
function Rail({ module }: { module: AppModule }) {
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
    <nav
      data-window-chrome
      data-surface="sidebar"
      aria-label={t("shell.navAria")}
      data-drag-region
      className="flex w-10.75 shrink-0 flex-col items-center gap-2.5 pt-1.5 pb-3.25 select-none"
    >
      <RailLink label={t("shell.nav.coding")} to="/" shortcut="1" active={module === "coding"}>
        <CodeXml />
      </RailLink>
      <RailLink label={t("shell.nav.notes")} to="/notes" shortcut="2" active={module === "notes"}>
        <NotebookText />
      </RailLink>
      <RailLink
        label={t("shell.nav.canvas")}
        to="/canvas"
        shortcut="3"
        active={module === "canvas"}
      >
        <PenTool />
      </RailLink>

      <div className="mt-auto flex flex-col items-center gap-2.5">
        {isDesktop && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("shell.nav.screenshot")}
                className="hover:bg-foreground/20!"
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
            <TooltipContent side="right">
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
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative hover:bg-foreground/20!"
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
                    className="pointer-events-none absolute top-1.5 right-1.5 size-2 rounded-full bg-green-600 dark:bg-green-400"
                  />
                )}
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">
            {settingsTooltip}
            <KbdGroup>
              <Kbd>⌘</Kbd>
              <Kbd>,</Kbd>
            </KbdGroup>
          </TooltipContent>
        </Tooltip>
      </div>
    </nav>
  );
}

/** 功能入口。当前所在的那个是实心按钮，其他的跟设置按钮一个样子。 */
function RailLink({
  label,
  to,
  shortcut,
  active,
  children,
}: {
  label: string;
  to: "/" | "/notes" | "/canvas";
  shortcut?: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon"
          variant={active ? "default" : "ghost"}
          className={
            active
              ? "dark:bg-sidebar-accent dark:text-sidebar-accent-foreground"
              : "hover:bg-foreground/20!"
          }
          asChild
        >
          <Link to={to} aria-label={label} aria-current={active ? "page" : undefined}>
            {children}
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">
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

/** 标题栏上的小图标按钮，带悬停提示。没有可走的方向时（disabled）按钮变灰、点不了。 */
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
