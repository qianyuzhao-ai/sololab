import type { v2 } from "@sololab/codex-protocol";
import { Badge } from "../../components/ui/badge.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/tooltip.tsx";

function durationLabel(minutes: number | null, fallback: string) {
  if (!minutes) return fallback;
  if (minutes % 1440 === 0) return `${minutes / 1440} 天`;
  if (minutes % 60 === 0) return `${minutes / 60} 小时`;
  return `${minutes} 分钟`;
}

export function RateLimitBadge({
  primary,
  secondary,
}: {
  primary?: v2.RateLimitWindow | null;
  secondary?: v2.RateLimitWindow | null;
}) {
  const windows = [
    { name: "主要额度", window: primary },
    { name: "次要额度", window: secondary },
  ];
  return (
    <>
      {windows.map(({ name, window }) => {
        if (!window) return null;
        const label = durationLabel(window.windowDurationMins, name);
        const reset =
          window.resetsAt === null
            ? "重置时间未知"
            : `重置于 ${new Date(window.resetsAt * 1000).toLocaleString()}`;
        return (
          <Tooltip key={name}>
            <TooltipTrigger asChild>
              <Badge
                variant="secondary"
                tabIndex={0}
                aria-label={`${label}额度已用 ${window.usedPercent}%，${reset}`}
              >
                {label}已用 {window.usedPercent}%
              </Badge>
            </TooltipTrigger>
            <TooltipContent>{reset}</TooltipContent>
          </Tooltip>
        );
      })}
    </>
  );
}
