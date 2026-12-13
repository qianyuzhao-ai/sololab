import { overrideFiles, overridesEnabled } from "virtual:ui-lab-meta";
import { FlaskConical, Layers, Monitor, Moon, Sun, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { setPreferences, usePreferences } from "@/lib/preferences.ts";

/**
 * 极简悬浮调试胶囊：
 * - 不改动、不包裹真实页面的 DOM 布局，浮在窗口上层；
 * - 可选在左上角(pl-20 留白处)叠加模拟 macOS 红黄绿交通灯圆点，方便核对顶栏对齐比例；
 * - 展示 src/overrides/ 下生效的同名覆写文件，并支持一键热切换「覆写版 / 现网原版」原地对比；
 * - 可收起或隐藏（按 Option/Alt + L 重新唤出）。
 */
export function UiLabHud() {
  const prefs = usePreferences();
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [showTrafficLights, setShowTrafficLights] = useState(true);
  const [toggling, setToggling] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && event.code === "KeyL") {
        event.preventDefault();
        setHidden(false);
        setExpanded((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleToggleOverrides = async () => {
    setToggling(true);
    try {
      await fetch("/__ui_lab/toggle-overrides", { method: "POST" });
      window.location.reload();
    } finally {
      setToggling(false);
    }
  };

  return (
    <>
      {/* 模拟 macOS 原生窗口左上角红黄绿按钮（仅纯视觉参考，pointer-events-none 不挡任何点击） */}
      {showTrafficLights && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-[16px] left-[20px] z-50 flex items-center gap-2"
        >
          <span className="size-3 rounded-full bg-[#ff5f57] ring-1 ring-black/12" />
          <span className="size-3 rounded-full bg-[#febc2e] ring-1 ring-black/12" />
          <span className="size-3 rounded-full bg-[#28c840] ring-1 ring-black/12" />
        </div>
      )}

      {!hidden && (
        <div className="fixed right-3 bottom-3 z-50 select-none">
          {!expanded ? (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              title="打开 UI Lab 调试面板（Option + L）"
              className="flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-popover/90 px-2.5 text-xs font-medium text-popover-foreground shadow-md backdrop-blur-md transition-colors hover:bg-accent"
            >
              <FlaskConical className="size-3.5 text-muted-foreground" />
              <span>UI Lab</span>
              {overrideFiles.length > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                    overridesEnabled
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground line-through"
                  }`}
                >
                  {overrideFiles.length}
                </span>
              )}
            </button>
          ) : (
            <div className="w-72 rounded-xl border border-border bg-popover/95 p-3 text-xs text-popover-foreground shadow-xl backdrop-blur-md">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <FlaskConical className="size-3.5" />
                  <span>SoloLab UI Lab</span>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      setExpanded(false);
                      setHidden(true);
                    }}
                    title="彻底隐藏（按 Option + L 重新唤出）"
                  >
                    隐藏
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    onClick={() => setExpanded(false)}
                    title="收起为小胶囊"
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              </div>

              {/* 主题与模拟红绿灯 */}
              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
                  <Button
                    size="icon-xs"
                    variant={prefs.theme === "light" ? "secondary" : "ghost"}
                    onClick={() => setPreferences({ theme: "light" })}
                    title="浅色"
                  >
                    <Sun className="size-3.5" />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant={prefs.theme === "dark" ? "secondary" : "ghost"}
                    onClick={() => setPreferences({ theme: "dark" })}
                    title="深色"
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

                <Button
                  size="xs"
                  variant={showTrafficLights ? "secondary" : "outline"}
                  onClick={() => setShowTrafficLights((prev) => !prev)}
                >
                  红绿灯：{showTrafficLights ? "开" : "关"}
                </Button>
              </div>

              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">菜单风格</span>
                <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
                  <Button
                    size="xs"
                    variant={prefs.menuStyle === "system" ? "secondary" : "ghost"}
                    onClick={() => setPreferences({ menuStyle: "system" })}
                  >
                    跟随系统
                  </Button>
                  <Button
                    size="xs"
                    variant={prefs.menuStyle === "sololab" ? "secondary" : "ghost"}
                    onClick={() => setPreferences({ menuStyle: "sololab" })}
                  >
                    SoloLab
                  </Button>
                </div>
              </div>

              {/* 同名影子覆写状态与一键对比 */}
              <div className="mt-2.5 border-t border-border/60 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 font-medium text-foreground">
                    <Layers className="size-3.5 text-muted-foreground" />
                    同名覆写（{overrideFiles.length}）
                  </span>
                  {overrideFiles.length > 0 && (
                    <Button
                      size="xs"
                      variant={overridesEnabled ? "default" : "outline"}
                      disabled={toggling}
                      onClick={handleToggleOverrides}
                    >
                      {overridesEnabled ? "当前：覆写版" : "当前：现网原版"}
                    </Button>
                  )}
                </div>

                {overrideFiles.length === 0 ? (
                  <p className="mt-1.5 leading-relaxed text-muted-foreground">
                    当前为 100% 现网原版。把{" "}
                    <code className="rounded bg-muted px-1 py-0.5">apps/web/src/</code>{" "}
                    下要改的文件拷到{" "}
                    <code className="rounded bg-muted px-1 py-0.5">src/overrides/</code>{" "}
                    同路径下即可生效。
                  </p>
                ) : (
                  <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto rounded-lg bg-muted/50 p-2 font-mono text-[11px]">
                    {overrideFiles.map((file) => (
                      <li key={file} className="truncate text-foreground" title={file}>
                        {file}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
