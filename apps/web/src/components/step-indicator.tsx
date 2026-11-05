export interface StepIndicatorProps {
  /** 当前第几步，从 1 开始。 */
  current: number;
  /** 每一步的名字，长度就是总步数。 */
  steps: string[];
}

/** 引导页顶部的进度条：已完成和当前步用 accent，当前步那段更长；右边写「第几步 / 共几步 · 步骤名」。 */
export function StepIndicator({ current, steps }: StepIndicatorProps) {
  return (
    // 进度条只是装饰（aria-hidden），右边的文字「2 / 4 · 模型」读屏能直接念出来。
    <div className="flex items-center gap-2">
      {steps.map((name, i) => {
        const n = i + 1;
        return (
          <span
            key={name}
            aria-hidden="true"
            className={`h-1 rounded-full transition-all duration-250 ${n === current ? "w-7" : "w-4"} ${
              n <= current ? "bg-primary" : "bg-accent"
            }`}
          />
        );
      })}
      <span className="text-xs text-muted-foreground">
        {current} / {steps.length} · {steps[current - 1]}
      </span>
    </div>
  );
}
