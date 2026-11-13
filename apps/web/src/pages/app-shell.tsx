import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, CodeXml, PanelLeft, Settings } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { Button } from "../components/ui/button.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../components/ui/tooltip.tsx";
import { useHistoryNav } from "../lib/history-nav.ts";
import { isDesktop } from "../lib/platform.ts";

type Shell = { sidebarOpen: boolean; codingTitlebar: HTMLDivElement | null };
const ShellContext = createContext<Shell>({ sidebarOpen: true, codingTitlebar: null });

/** 工作台里的页面用它读外框的状态，比如左栏现在是不是收起来了。 */
export function useShell() {
  return useContext(ShellContext);
}

/**
 * Mac 端的窗口外框。
 *
 * - 外面一圈是磨砂玻璃：顶部标题栏（红绿灯、前进后退、收起左栏）和左边一列功能图标。
 *   Mac App 里玻璃是系统画的（tauri.conf.json 的 windowEffects），这里只要透明；
 *   浏览器里没有系统材质，用 material-window 颜色当替身。
 * - 里面是一块白色的内容面板，页面放在里面。
 */
export function AppShell({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [codingTitlebar, setCodingTitlebar] = useState<HTMLDivElement | null>(null);

  // Mac App 里让页面背景透明，透出系统的磨砂材质。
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
            onCodingTitlebar={setCodingTitlebar}
            onToggleSidebar={() => setSidebarOpen((open) => !open)}
          />
          <div className="flex min-h-0 flex-1">
            <Rail />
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
 * 导航操作紧跟 macOS 窗口控制按钮，剩下的空白留给 Coding 页面往里放内容。
 * 空白处可以拖动窗口（data-tauri-drag-region 只对元素本身生效，按钮上点击不会拖）。
 */
function TitleBar({
  sidebarOpen,
  onToggleSidebar,
  onCodingTitlebar,
}: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onCodingTitlebar: (node: HTMLDivElement | null) => void;
}) {
  const router = useRouter();
  const nav = useHistoryNav();
  return (
    <header
      data-tauri-drag-region
      className={`relative flex h-10.75 shrink-0 items-center gap-1 select-none [&_[data-slot=button]:enabled:hover]:bg-foreground/20! ${isDesktop ? "pl-24" : "pl-2"}`}
    >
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
      <ShellButton label={sidebarOpen ? "收起左栏" : "展开左栏"} onClick={onToggleSidebar}>
        <PanelLeft />
      </ShellButton>
      <div
        ref={onCodingTitlebar}
        className="flex h-full min-w-0 flex-1 items-center"
        data-tauri-drag-region
      />
    </header>
  );
}

/** 左边一列：上面是功能入口（现在只有 Coding），下面是设置。 */
function Rail() {
  const href = useLocation({ select: (location) => location.href });

  return (
    <nav
      aria-label="功能"
      data-tauri-drag-region
      className="flex w-10.75 shrink-0 flex-col items-center gap-2.5 pt-1.5 pb-3.25 select-none"
    >
      <RailLink label="Coding 工作台" to="/">
        <CodeXml />
      </RailLink>

      <div className="mt-auto flex flex-col items-center gap-2.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="hover:bg-foreground/20!" asChild>
              <Link to="/settings/general" state={{ settingsReturnTo: href }} aria-label="偏好设置">
                <Settings />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">偏好设置</TooltipContent>
        </Tooltip>
      </div>
    </nav>
  );
}

function RailLink({ label, to, children }: { label: string; to: "/"; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon" asChild>
          <Link to={to} aria-label={label}>
            {children}
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/** 标题栏上的小图标按钮，带悬停提示。没有可走的方向时（disabled）按钮变灰、点不了。 */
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
