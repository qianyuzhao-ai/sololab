import { Link, useRouter } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Bot, CodeXml, PanelLeft, Settings } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { Avatar, AvatarFallback } from "../../components/ui/avatar.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../components/ui/tooltip.tsx";
import { authClient, signOut } from "../../lib/auth-client.ts";
import { useHistoryNav } from "../../lib/history-nav.ts";
import { isDesktop } from "../../lib/platform.ts";

type Shell = { sidebarOpen: boolean };
const ShellContext = createContext<Shell>({ sidebarOpen: true });

/** 工作台里的页面用它读外框的状态，比如 agent 列表现在是不是收起来了。 */
export function useShell() {
  return useContext(ShellContext);
}

/**
 * Mac 端的窗口外框（Figma：Design mac/ios → lab 对话 → 首页）。
 *
 * - 外面一圈是磨砂玻璃：顶部标题栏（红绿灯、收起侧栏、前进后退）和左边一列图标。
 *   Mac App 里玻璃是系统画的（tauri.conf.json 的 windowEffects），这里只要透明；
 *   浏览器里没有系统材质，用 material-window 颜色当替身。
 * - 里面是一块白色的内容面板，页面（agent 列表 + 对话）放在里面。
 */
export function AppShell({ children, coding = false }: { children: ReactNode; coding?: boolean }) {
  const [sidebarOpen, setSidebarOpen] = useState(true);

  // Mac App 里打开工作台时，让页面背景透明，透出系统的磨砂材质。离开时（比如退出登录）还原。
  useEffect(() => {
    if (!isDesktop) return;
    document.documentElement.setAttribute("data-glass", "");
    return () => document.documentElement.removeAttribute("data-glass");
  }, []);

  return (
    <ShellContext value={{ sidebarOpen }}>
      <TooltipProvider>
        <div className="flex h-dvh flex-col bg-material-window text-foreground glass:bg-transparent">
          <TitleBar
            sidebarOpen={sidebarOpen}
            onToggleSidebar={coding ? undefined : () => setSidebarOpen((o) => !o)}
          />
          <div className="flex min-h-0 flex-1">
            <CodingRail coding={coding} />
            <div className="mr-2 mb-2 flex min-w-0 flex-1 overflow-hidden rounded-xl bg-background shadow-xs ring-1 ring-material-panel-shadow">
              {children}
            </div>
          </div>
        </div>
      </TooltipProvider>
    </ShellContext>
  );
}

/**
 * 标题栏：高 52px，跟 Figma 一样。左边空出红绿灯的位置（tauri.conf.json 的 trafficLightPosition）。
 * 全屏时系统把红绿灯藏起来了，按钮就往左顶过去，跟左边那列图标对齐。
 * 空白处可以拖动窗口（data-tauri-drag-region 只对元素本身生效，按钮上点击不会拖）。
 */
function TitleBar({
  sidebarOpen,
  onToggleSidebar,
}: {
  sidebarOpen: boolean;
  onToggleSidebar?: () => void;
}) {
  const router = useRouter();
  const nav = useHistoryNav();
  const fullscreen = useFullscreen();
  return (
    <header
      data-tauri-drag-region
      className={`flex h-13 shrink-0 items-center gap-1 select-none ${fullscreen ? "pl-2.5" : "pl-24"}`}
    >
      {onToggleSidebar && (
        <ShellButton
          label={sidebarOpen ? "收起 agent 列表" : "展开 agent 列表"}
          onClick={onToggleSidebar}
        >
          <PanelLeft />
        </ShellButton>
      )}
      <ShellButton label="后退" disabled={!nav.canGoBack} onClick={() => router.history.back()}>
        <ArrowLeft />
      </ShellButton>
      <ShellButton
        label="前进"
        disabled={!nav.canGoForward}
        onClick={() => router.history.forward()}
      >
        <ArrowRight />
      </ShellButton>
    </header>
  );
}

/**
 * Mac App 是不是全屏。进出全屏都会触发窗口大小变化，每次变化时问一下窗口。
 * 浏览器里永远是 false（浏览器的全屏跟红绿灯无关）。
 */
function useFullscreen(): boolean {
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    if (!isDesktop) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      const check = async () => {
        const value = await win.isFullscreen();
        if (!cancelled) setFullscreen(value);
      };
      await check();
      const unlisten = await win.onResized(() => void check());
      if (cancelled) unlisten();
      else stop = unlisten;
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  return fullscreen;
}

/** 左边一列：上面是功能入口，下面是设置和账号。 */
function CodingRail({ coding }: { coding: boolean }) {
  const router = useRouter();
  const session = authClient.useSession();
  const email = session.data?.user.email ?? "";

  return (
    <nav
      aria-label="功能"
      data-tauri-drag-region
      className="flex w-13 shrink-0 flex-col items-center gap-2 pt-2.5 pb-2 select-none"
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant={coding ? "ghost" : "default"} size="icon" asChild>
            <Link to="/" activeOptions={{ exact: true }} aria-label="对话">
              <Bot />
            </Link>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right">对话</TooltipContent>
      </Tooltip>

      {isDesktop && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant={coding ? "default" : "ghost"} size="icon" asChild>
              <Link to="/coding" aria-label="Coding 工作台">
                <CodeXml />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">Coding 工作台</TooltipContent>
        </Tooltip>
      )}

      {(!coding || session.data) && (
        <div className="mt-auto flex flex-col items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" asChild>
                <Link to="/settings/general" aria-label="偏好设置">
                  <Settings />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">偏好设置</TooltipContent>
          </Tooltip>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="账号"
                className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Avatar>
                  <AvatarFallback className="text-xs uppercase">{email.slice(0, 2)}</AvatarFallback>
                </Avatar>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="end" className="w-56">
              <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
                {email}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => router.navigate({ to: "/debug/connection" })}>
                连接调试
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={async () => {
                  await signOut();
                  await router.invalidate();
                }}
              >
                退出登录
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </nav>
  );
}

/** 标题栏上的小图标按钮，带悬停提示。 */
/** 没有可走的方向时（disabled）按钮变灰、点不了。 */
function ShellButton({
  label,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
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
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
