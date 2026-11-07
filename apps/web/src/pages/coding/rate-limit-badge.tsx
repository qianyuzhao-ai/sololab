import type { v2 } from "@sololab/codex-protocol";
import { Badge } from "../../components/ui/badge.tsx";

const quotaWindows = [
  { minutes: 5 * 60, label: "5 小时剩余额度" },
  { minutes: 7 * 24 * 60, label: "本周剩余额度" },
];

const resetFormat = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function RateLimitBadge({
  primary,
  secondary,
}: {
  primary?: v2.RateLimitWindow | null;
  secondary?: v2.RateLimitWindow | null;
}) {
  const windows = quotaWindows.flatMap(({ minutes, label }) => {
    const window = [primary, secondary].find((entry) => entry?.windowDurationMins === minutes);
    return window ? [{ label, window }] : [];
  });

  if (!windows.length)
    return (
      <p className="w-full border-t border-border py-2 text-xs text-muted-foreground">
        额度暂不可用
      </p>
    );

  return (
    <dl className="flex w-full flex-col divide-y divide-border border-t border-border">
      {windows.map(({ label, window }) => {
        const remaining = Math.round(Math.min(100, Math.max(0, 100 - window.usedPercent)));
        const reset = window.resetsAt === null ? null : new Date(window.resetsAt * 1000);
        return (
          <div key={label} className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 py-2">
            <dt className="text-sm">{label}</dt>
            <dd>
              <Badge variant="secondary" className="tabular-nums">
                {remaining}%
              </Badge>
            </dd>
            <dd className="col-span-2 text-xs text-muted-foreground">
              {reset ? (
                <>
                  重置于 <time dateTime={reset.toISOString()}>{resetFormat.format(reset)}</time>
                </>
              ) : (
                "重置时间未知"
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
