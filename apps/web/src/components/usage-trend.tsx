export function UsageTrend({ days }: { days: { day: string; tokens: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.tokens));
  const width = 600,
    height = 140,
    step = width / Math.max(days.length, 1);
  return (
    <figure className="m-0 flex flex-col gap-2 rounded-lg bg-muted p-4">
      <figcaption className="text-sm font-semibold">每日已知 token</figcaption>
      {days.length === 0 ? (
        <p className="m-0 py-6 text-center text-muted-foreground">这个时间范围还没有调用记录</p>
      ) : (
        <>
          <svg
            role="img"
            aria-label="每日 token 用量柱状图，下方明细表提供具体数值"
            viewBox={`0 0 ${width} ${height}`}
            className="h-40 w-full"
            preserveAspectRatio="none"
          >
            {days.map((d, i) => (
              <rect
                key={d.day}
                x={i * step + (step - Math.min(step * 0.7, 32)) / 2}
                y={height - (d.tokens / max) * height}
                width={Math.min(step * 0.7, 32)}
                height={(d.tokens / max) * height}
                className="fill-primary"
              >
                <title>
                  {d.day}：{d.tokens.toLocaleString("zh-CN")} token
                </title>
              </rect>
            ))}
          </svg>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{days[0]?.day}</span>
            <span>{days.at(-1)?.day}</span>
          </div>
        </>
      )}
    </figure>
  );
}
