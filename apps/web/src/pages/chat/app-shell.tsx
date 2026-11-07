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

type Shell = { sidebarOpen: boolean; codingTitlebar: HTMLDivElement | null };
const ShellContext = createContext<Shell>({ sidebarOpen: true, codingTitlebar: null });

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
  const [codingTitlebar, setCodingTitlebar] = useState<HTMLDivElement | null>(null);

  // Mac App 里打开工作台时，让页面背景透明，透出系统的磨砂材质。离开时（比如退出登录）还原。
  useEffect(() => {
    if (!isDesktop) return;
    document.documentElement.setAttribute("data-glass", "");
    return () => document.documentElement.removeAttribute("data-glass");
  }, []);

  return (
    <ShellContext value={{ sidebarOpen, codingTitlebar }}>
      <TooltipProvider>
        <div className="flex h-dvh flex-col bg-material-window text-foreground glass:bg-transparent">
          <TitleBar
            sidebarOpen={sidebarOpen}
            coding={coding}
            onCodingTitlebar={setCodingTitlebar}
            onToggleSidebar={() => setSidebarOpen((open) => !open)}
          />
          <div className="flex min-h-0 flex-1">
            <CodingRail coding={coding} />
            <div className="mr-1.5 mb-1.5 flex min-w-0 flex-1 overflow-hidden rounded-bubble bg-background shadow-xs ring-1 ring-material-panel-shadow">
              {children}
            </div>
          </div>
        </div>
      </TooltipProvider>
    </ShellContext>
  );
}

/**
 * Coding 的导航操作紧跟 macOS 窗口控制按钮，对话页的操作靠右。
 * 空白处可以拖动窗口（data-tauri-drag-region 只对元素本身生效，按钮上点击不会拖）。
 */
function TitleBar({
  coding,
  sidebarOpen,
  onToggleSidebar,
  onCodingTitlebar,
}: {
  coding: boolean;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onCodingTitlebar: (node: HTMLDivElement | null) => void;
}) {
  const router = useRouter();
  const nav = useHistoryNav();
  const sidebarToggle = (
    <ShellButton
      label={
        sidebarOpen
          ? coding
            ? "收起左栏"
            : "收起 agent 列表"
          : coding
            ? "展开左栏"
            : "展开 agent 列表"
      }
      onClick={onToggleSidebar}
    >
      <PanelLeft />
    </ShellButton>
  );
  return (
    <header
      data-tauri-drag-region
      className={`relative flex h-10.75 shrink-0 items-center select-none ${coding ? `gap-1 [&_[data-slot=button]:enabled:hover]:bg-foreground/20! ${isDesktop ? "pl-24" : "pl-2"}` : "justify-end gap-2.5 pr-1.5"}`}
    >
      {!coding && sidebarToggle}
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
      {coding && (
        <>
          {sidebarToggle}
          <div
            ref={onCodingTitlebar}
            className="flex h-full min-w-0 flex-1 items-center"
            data-tauri-drag-region
          />
        </>
      )}
    </header>
  );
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
      className="flex w-10.75 shrink-0 flex-col items-center gap-2.5 pt-1.5 pb-3.25 select-none"
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant={coding ? "ghost" : "default"}
            className={coding ? "hover:bg-foreground/20!" : undefined}
            size="icon"
            asChild
          >
            <Link to="/" activeOptions={{ exact: true }} aria-label="Bots">
              <Bot />
            </Link>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right">Bots</TooltipContent>
      </Tooltip>

      {isDesktop && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={coding ? "default" : "ghost"}
              className={coding ? undefined : "hover:bg-foreground/20!"}
              size="icon"
              asChild
            >
              <Link to="/coding" aria-label="Coding 工作台">
                <CodeXml />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">Coding 工作台</TooltipContent>
        </Tooltip>
      )}

      {(!coding || session.data) && (
        <div className="mt-auto flex flex-col items-center gap-2.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" className="hover:bg-foreground/20!" asChild>
                <Link
                  to={coding ? "/settings/coding/editor" : "/settings/general"}
                  state={coding ? { settingsFromCoding: true } : undefined}
                  aria-label="偏好设置"
                >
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
