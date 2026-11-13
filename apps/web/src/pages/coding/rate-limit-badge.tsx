import type { CodexConnection, v2 } from "@sololab/codex-protocol";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "../../components/ui/badge.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";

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

/**
 * Codex 订阅额度。缓存键以 ["codex", "rate-limits"] 开头：账号面板收到 account/rateLimits/updated
 * 时会刷新所有这个前缀的查询。cacheKey 用来区分不同的地方（账号面板按邮箱，输入框圆环用 "composer"）。
 */
export function useCodexRateLimits(client: CodexConnection, cacheKey: string | null) {
  return useQuery({
    queryKey: ["codex", "rate-limits", cacheKey],
    queryFn: () =>
      client.request<v2.GetAccountRateLimitsResponse>("account/rateLimits/read", undefined),
    staleTime: 60_000,
    retry: false,
  });
}

/** 额度明细：本周、5 小时剩余额度和重置时间，以及可用的额度重置次数。账号面板和输入框圆环共用。 */
export function AccountRateLimits({
  client,
  cacheKey,
}: {
  client: CodexConnection;
  cacheKey: string | null;
}) {
  const { data, isError, isPending } = useCodexRateLimits(client, cacheKey);

  if (isPending)
    return (
      <div role="status" className="w-full border-t border-border py-2">
        <span className="sr-only">正在读取额度…</span>
        <div aria-hidden="true" className="grid grid-cols-[1fr_auto] items-center gap-2">
          <Skeleton className="h-4 w-24 motion-reduce:animate-none" />
          <Skeleton className="h-5 w-10 rounded-full motion-reduce:animate-none" />
          <Skeleton className="col-span-2 h-3 w-32 motion-reduce:animate-none" />
        </div>
      </div>
    );
  if (isError && !data)
    return (
      <p className="w-full border-t border-border py-2 text-xs text-muted-foreground">
        额度暂不可用
      </p>
    );
  return (
    <>
      <RateLimitBadge primary={data?.rateLimits.primary} secondary={data?.rateLimits.secondary} />
      {data?.rateLimitResetCredits && (
        <div className="flex w-full items-center justify-between gap-2 border-t border-border py-2 text-sm">
          <span>可用额度重置次数</span>
          <Badge variant="secondary" className="tabular-nums">
            {String(data.rateLimitResetCredits.availableCount)} 次
          </Badge>
        </div>
      )}
    </>
  );
}
