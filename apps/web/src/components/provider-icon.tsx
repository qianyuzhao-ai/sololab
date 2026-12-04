import type { AgentPresetId } from "@sololab/desktop/api";
import { Cpu, Sparkles } from "lucide-react";
import { useId } from "react";
import { cn } from "../lib/utils.ts";

type IconProps = {
  className?: string;
};

/** Google Gemini 四角星（渐变配色，贴合官方视觉）。 */
function GeminiStarIcon({ className }: IconProps) {
  const gradId = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className={cn("size-3.5 shrink-0", className)}
    >
      <defs>
        <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4285F4" />
          <stop offset="50%" stopColor="#9B72CB" />
          <stop offset="100%" stopColor="#D96570" />
        </linearGradient>
      </defs>
      <path
        d="M12 2C12.9 7.4 16.6 11.1 22 12C16.6 12.9 12.9 16.6 12 22C11.1 16.6 7.4 12.9 2 12C7.4 11.1 11.1 7.4 12 2Z"
        fill={`url(#${gradId})`}
      />
    </svg>
  );
}

/** Antigravity 悬浮弧形 A 标志。 */
function AntigravityIcon({ className }: IconProps) {
  const gradId = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className={cn("size-3.5 shrink-0", className)}
    >
      <defs>
        <linearGradient id={gradId} x1="4" y1="20" x2="20" y2="4" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4285F4" />
          <stop offset="55%" stopColor="#34A853" />
          <stop offset="100%" stopColor="#FBBC05" />
        </linearGradient>
      </defs>
      <path
        d="M5 19.5C7.6 12.5 9.8 5.5 12 4.5C14.2 5.5 16.4 12.5 19 19.5C16.8 16.4 14.5 14.8 12 14.8C9.5 14.8 7.2 16.4 5 19.5Z"
        stroke={`url(#${gradId})`}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** xAI Grok 斜轨环标志。 */
function GrokIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className={cn("size-3.5 shrink-0 text-foreground", className)}
    >
      <path
        d="M18.6 8.2A7.5 7.5 0 1 1 14.8 5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path d="M6.5 17.5L19.5 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/** Anthropic Claude 放射星芒标志。 */
function ClaudeIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className={cn("size-3.5 shrink-0 text-orange-600 dark:text-orange-400", className)}
    >
      <path
        d="M12 2.5V21.5M2.5 12H21.5M5.3 5.3L18.7 18.7M18.7 5.3L5.3 18.7"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** OpenAI Codex 六瓣结标志。 */
function OpenAIIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className={cn("size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400", className)}
    >
      <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M12 4.5L15.8 11.1L12 19.5L8.2 12.9L12 4.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 按 ACP Agent 预设渲染对应品牌小图标。 */
export function AgentIcon({
  presetId,
  className,
}: {
  presetId?: AgentPresetId | string;
  className?: string;
}) {
  switch (presetId) {
    case "agy":
      return <AntigravityIcon className={className} />;
    case "grok":
      return <GrokIcon className={className} />;
    case "claude":
      return <ClaudeIcon className={className} />;
    case "codex":
      return <OpenAIIcon className={className} />;
    case "gemini":
      return <GeminiStarIcon className={className} />;
    default:
      return <Cpu aria-hidden="true" className={cn("size-3.5 shrink-0", className)} />;
  }
}

/** 按模型 ID / 名称渲染对应模型家族小图标，未命中时回退到所属 Agent 图标。 */
export function ModelIcon({
  modelId,
  modelName,
  presetId,
  className,
}: {
  modelId?: string;
  modelName?: string;
  presetId?: AgentPresetId | string;
  className?: string;
}) {
  const text = `${modelId ?? ""} ${modelName ?? ""}`.toLowerCase();
  if (text.includes("orchestrator")) {
    return <AntigravityIcon className={className} />;
  }
  if (
    text.includes("claude") ||
    text.includes("opus") ||
    text.includes("sonnet") ||
    text.includes("haiku")
  ) {
    return <ClaudeIcon className={className} />;
  }
  if (text.includes("gemini")) {
    return <GeminiStarIcon className={className} />;
  }
  if (text.includes("grok")) {
    return <GrokIcon className={className} />;
  }
  if (text.includes("gpt") || text.includes("codex") || /\bo[134]\b/.test(text)) {
    return <OpenAIIcon className={className} />;
  }
  if (presetId) {
    return <AgentIcon presetId={presetId} className={className} />;
  }
  return <Sparkles aria-hidden="true" className={cn("size-3.5 shrink-0", className)} />;
}
