import { useT } from "../lib/i18n/index.ts";
import { type LaunchSplashStage, launchSplashStageLabel } from "../lib/launch-splash.ts";
import { cn } from "../lib/utils.ts";
import { SoloLabMascot } from "./sololab-mascot.tsx";
import { Button } from "./ui/button.tsx";

export type LaunchSplashProps = {
  /** 当前所处的冷启动阶段，用来切底部的简短提示文案。 */
  stage: LaunchSplashStage;
  /** 进入离场淡出态：平滑透出底下已经加载好的工作台，同时立刻放开鼠标穿透。 */
  exiting?: boolean;
  /** 加载时间较长时显出逃生入口，让用户可以不等直接进页面。 */
  showSkipAction?: boolean;
  onSkip?: () => void;
  /** Storybook 或局部预览时可改为 relative/absolute 容器内展示。 */
  className?: string;
};

/**
 * App 冷启动过渡页：先展示 SoloLab 小人动效，等本地项目与对话就绪后平滑淡出进入工作台。
 * 整块背景挂 data-drag-region，启动期间依然可以拖动 Mac 窗口；按钮会自动排除在拖动区外。
 */
export function LaunchSplash({
  stage,
  exiting = false,
  showSkipAction = false,
  onSkip,
  className,
}: LaunchSplashProps) {
  const { t, locale } = useT();
  const statusText = launchSplashStageLabel(stage, locale);

  return (
    <div
      data-slot="launch-splash"
      data-state={exiting ? "exiting" : "visible"}
      data-drag-region
      aria-busy={!exiting}
      className={cn(
        "fixed inset-0 z-50 grid place-items-center bg-background text-foreground select-none transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
        exiting ? "pointer-events-none opacity-0" : "opacity-100",
        className,
      )}
    >
      <div
        className={cn(
          "sololab-launch-enter -mt-6 flex flex-col items-center gap-5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          exiting
            ? "-translate-y-1.5 scale-[0.97] opacity-0"
            : "translate-y-0 scale-100 opacity-100",
        )}
      >
        {/* 小人舞台：柔和紫色光晕 + 跳跃小人 + 与跳跃节奏同步的落地投影。 */}
        <div className="relative flex flex-col items-center">
          <div
            aria-hidden="true"
            className="sololab-launch-aura pointer-events-none absolute -inset-5 rounded-full bg-purple-500/12 blur-2xl dark:bg-purple-500/18"
          />
          <SoloLabMascot animated={!exiting} className="relative z-10 size-16" />
          <div
            aria-hidden="true"
            className="sololab-launch-shadow mt-1.5 h-1.5 w-10 rounded-full bg-foreground/12 blur-[2px] dark:bg-black/45"
          />
        </div>

        {/* 品牌名 + 阶段文案 + 极简进度条。 */}
        <div className="flex flex-col items-center gap-2.5">
          <span className="text-base font-semibold tracking-tight text-foreground">SoloLab</span>
          <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
            <span className="shimmer motion-reduce:shimmer-none">{statusText}</span>
          </p>
          <div aria-hidden="true" className="mt-0.5 h-1 w-28 overflow-hidden rounded-full bg-muted">
            <div className="sololab-launch-progress h-full w-1/2 rounded-full bg-purple-500/75 dark:bg-purple-400/80" />
          </div>
        </div>

        {/* 预留固定高度，慢启动时淡入「先进入页面」，避免突然撑开造成小人上下跳动。 */}
        <div className="flex h-8 items-center justify-center">
          {showSkipAction && onSkip && !exiting && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={onSkip}
            >
              {t("splash.skipAction")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
