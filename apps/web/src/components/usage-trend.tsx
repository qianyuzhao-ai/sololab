import { Bar, BarChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "./ui/chart.tsx";

const chartConfig = { tokens: { label: "已知 token", color: "var(--sl-color-primary)" } };

export function UsageTrend({ days }: { days: { day: string; tokens: number }[] }) {
  return (
    <figure className="m-0 flex flex-col gap-2 rounded-lg bg-muted p-4">
      <figcaption className="text-sm font-semibold">每日已知 token</figcaption>
      {days.length === 0 ? (
        <p className="m-0 py-6 text-center text-muted-foreground">这个时间范围还没有调用记录</p>
      ) : (
        <>
          <ChartContainer
            config={chartConfig}
            className="h-40 w-full aspect-auto"
            aria-label="每日 token 用量柱状图，下方明细表提供具体数值"
          >
            <BarChart
              accessibilityLayer
              data={days}
              margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
            >
              <XAxis dataKey="day" hide />
              <YAxis hide domain={[0, (max: number) => Math.max(1, max)]} />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(label) => String(label)}
                    formatter={(value) => `${Number(value).toLocaleString("zh-CN")} token`}
                  />
                }
              />
              <Bar
                dataKey="tokens"
                fill="var(--color-tokens)"
                maxBarSize={32}
                isAnimationActive={false}
              />
            </BarChart>
          </ChartContainer>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{days[0]?.day}</span>
            <span>{days.at(-1)?.day}</span>
          </div>
        </>
      )}
    </figure>
  );
}
