import {
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { TooltipProvider } from "@/components/ui/tooltip.tsx";
import {
  CODING_FONT_SIZE_OPTIONS,
  CONTENT_WIDTH_OPTIONS,
  setPreferences,
  usePreferences,
} from "@/lib/preferences.ts";
import { PROTOTYPES, type PrototypeStatus } from "./prototypes/registry.ts";

const STATUS_META: Record<
  PrototypeStatus,
  { label: string; variant: "secondary" | "progress" | "warning" }
> = {
  baseline: { label: "基线组件", variant: "secondary" },
  draft: { label: "草稿", variant: "progress" },
  review: { label: "待评审", variant: "warning" },
};

const FONT_SIZE_LABELS = {
  compact: "小",
  standard: "中",
  large: "大",
} as const;

export function UiLabApp() {
  const prefs = usePreferences();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [immersive, setImmersive] = useState(false);
  const [macPlatformMode, setMacPlatformMode] = useState(false);
  const [activeId, setActiveId] = useState(() => {
    const hash = window.location.hash.replace(/^#/, "");
    return PROTOTYPES.some((item) => item.id === hash) ? hash : (PROTOTYPES[0]?.id ?? "");
  });

  useEffect(() => {
    if (macPlatformMode) {
      document.documentElement.dataset.platform = "macos";
    } else {
      delete document.documentElement.dataset.platform;
    }
    return () => {
      delete document.documentElement.dataset.platform;
    };
  }, [macPlatformMode]);

  useEffect(() => {
    if (!immersive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setImmersive(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [immersive]);

  const activePrototype = PROTOTYPES.find((item) => item.id === activeId) ?? PROTOTYPES[0];
  const ActiveComponent = activePrototype?.component;

  const handleSelectPrototype = (id: string) => {
    setActiveId(id);
    window.history.replaceState(null, "", `#${id}`);
  };

  if (immersive) {
    return (
      <TooltipProvider>
        <div className="relative h-screen w-screen overflow-hidden bg-background text-foreground">
          {ActiveComponent ? <ActiveComponent /> : null}
          <Button
            size="xs"
            variant="outline"
            onClick={() => setImmersive(false)}
            className="fixed right-3 bottom-3 z-50 shadow-md backdrop-blur-sm"
            title="退出沉浸预览（Esc）"
          >
            <Minimize2 className="size-3" />
            退出沉浸
          </Button>
        </div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
        {/* 顶部全局调试栏：直接复用主应用 preferences.ts，实时同步深浅色、语言、字号与内容宽度 */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={() => setSidebarOpen((prev) => !prev)}
              title={sidebarOpen ? "收起原型目录" : "展开原型目录"}
            >
              {sidebarOpen ? (
                <PanelLeftClose className="size-4" />
              ) : (
                <PanelLeftOpen className="size-4" />
              )}
            </Button>
            <span className="text-sm font-semibold tracking-tight">SoloLab UI Lab</span>
            {activePrototype && (
              <>
                <span className="text-muted-foreground">/</span>
                <span className="truncate text-sm text-muted-foreground">
                  {activePrototype.title}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* 正文宽度 */}
            <div className="hidden items-center gap-0.5 rounded-lg border border-border bg-background p-0.5 md:flex">
              {CONTENT_WIDTH_OPTIONS.map((opt) => (
                <Button
                  key={opt.value}
                  size="xs"
                  variant={prefs.codingContentWidth === opt.value ? "secondary" : "ghost"}
                  onClick={() => setPreferences({ codingContentWidth: opt.value })}
                  title={`${opt.label}（${opt.sizeLabel}）`}
                >
                  {opt.sizeLabel}
                </Button>
              ))}
            </div>

            {/* 字号 */}
            <div className="hidden items-center gap-0.5 rounded-lg border border-border bg-background p-0.5 sm:flex">
              {CODING_FONT_SIZE_OPTIONS.map((opt) => (
                <Button
                  key={opt.value}
                  size="xs"
                  variant={prefs.codingFontSize === opt.value ? "secondary" : "ghost"}
                  onClick={() => setPreferences({ codingFontSize: opt.value })}
                  title={`正文 ${opt.px}px / 代码 ${opt.codePx}px`}
                >
                  {FONT_SIZE_LABELS[opt.value]}
                </Button>
              ))}
            </div>

            {/* 语言 */}
            <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
              <Button
                size="xs"
                variant={prefs.locale !== "en" ? "secondary" : "ghost"}
                onClick={() => setPreferences({ locale: "zh-CN" })}
              >
                中
              </Button>
              <Button
                size="xs"
                variant={prefs.locale === "en" ? "secondary" : "ghost"}
                onClick={() => setPreferences({ locale: "en" })}
              >
                EN
              </Button>
            </div>

            {/* Mac 端样式开关 */}
            <Button
              size="xs"
              variant={macPlatformMode ? "secondary" : "outline"}
              onClick={() => setMacPlatformMode((prev) => !prev)}
              title="给 <html> 挂载 data-platform='macos'，模拟 Mac 端文本禁选与光标行为"
            >
              Mac 样式
            </Button>

            {/* 沉浸全屏预览：隐藏实验台外框，方便无干扰审视窗口整体框架 */}
            <Button
              size="xs"
              variant="outline"
              onClick={() => setImmersive(true)}
              title="隐藏实验台顶栏与目录，全屏审视当前原型（按 Esc 退出）"
            >
              <Maximize2 className="size-3" />
              沉浸
            </Button>

            {/* 主题切换 */}
            <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
              <Button
                size="icon-xs"
                variant={prefs.theme === "light" ? "secondary" : "ghost"}
                onClick={() => setPreferences({ theme: "light" })}
                title="浅色主题"
              >
                <Sun className="size-3.5" />
              </Button>
              <Button
                size="icon-xs"
                variant={prefs.theme === "dark" ? "secondary" : "ghost"}
                onClick={() => setPreferences({ theme: "dark" })}
                title="深色主题"
              >
                <Moon className="size-3.5" />
              </Button>
              <Button
                size="icon-xs"
                variant={prefs.theme === "system" ? "secondary" : "ghost"}
                onClick={() => setPreferences({ theme: "system" })}
                title="跟随系统"
              >
                <Monitor className="size-3.5" />
              </Button>
            </div>
          </div>
        </header>

        {/* 主体：左侧原型目录 + 右侧独立画布 */}
        <div className="flex min-h-0 flex-1">
          {sidebarOpen && (
            <aside className="flex w-64 shrink-0 flex-col border-r border-border bg-card/40">
              <div className="border-b border-border px-4 py-2.5 text-xs font-medium text-muted-foreground">
                原型目录（{PROTOTYPES.length}）
              </div>

              <nav className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
                {PROTOTYPES.map((item) => {
                  const selected = item.id === activePrototype?.id;
                  const status = STATUS_META[item.status];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectPrototype(item.id)}
                      className={`w-full cursor-pointer rounded-lg border p-3 text-left transition-colors ${
                        selected
                          ? "border-border bg-accent text-foreground"
                          : "border-transparent hover:bg-accent/50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium">{item.title}</span>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {item.summary}
                      </p>
                      <p className="mt-1.5 truncate font-mono text-[11px] text-muted-foreground/80">
                        → {item.targetHint}
                      </p>
                    </button>
                  );
                })}
              </nav>

              <div className="border-t border-border p-3 text-xs leading-relaxed text-muted-foreground">
                新增原型：在 <code className="rounded bg-muted px-1 py-0.5">src/prototypes/</code>{" "}
                建目录，并在 <code className="rounded bg-muted px-1 py-0.5">registry.ts</code>{" "}
                注册即可。
              </div>
            </aside>
          )}

          <main className="min-h-0 min-w-0 flex-1">
            {ActiveComponent ? (
              <ActiveComponent />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                暂无已注册的原型
              </div>
            )}
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
