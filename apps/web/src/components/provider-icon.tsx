import type { AgentPresetId } from "@sololab/desktop/api";
import { Cpu, Sparkles } from "lucide-react";
import { useId } from "react";
import { cn } from "../lib/utils.ts";

type IconProps = {
  className?: string;
};

const GEMINI_PATH =
  "M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z";

const ANTIGRAVITY_PATH =
  "M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z";

const CLAUDE_PATH =
  "M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z";

const GROK_PATH =
  "M9.27 15.29l7.978-5.897c.391-.29.95-.177 1.137.272.98 2.369.542 5.215-1.41 7.169-1.951 1.954-4.667 2.382-7.149 1.406l-2.711 1.257c3.889 2.661 8.611 2.003 11.562-.953 2.341-2.344 3.066-5.539 2.388-8.42l.006.007c-.983-4.232.242-5.924 2.75-9.383.06-.082.12-.164.179-.248l-3.301 3.305v-.01L9.267 15.292M7.623 16.723c-2.792-2.67-2.31-6.801.071-9.184 1.761-1.763 4.647-2.483 7.166-1.425l2.705-1.25a7.808 7.808 0 00-1.829-1A8.975 8.975 0 005.984 5.83c-2.533 2.536-3.33 6.436-1.962 9.764 1.022 2.487-.653 4.246-2.34 6.022-.599.63-1.199 1.259-1.682 1.925l7.62-6.815";

const OPENAI_PATH =
  "M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z";

const DEEPSEEK_PATH =
  "M21.79 5.88c-.21-.1-.3.09-.43.2c-.04.03-.08.08-.11.11c-.31.33-.67.55-1.14.52c-.69-.04-1.28.18-1.8.71c-.11-.65-.48-1.04-1.04-1.29c-.29-.13-.59-.26-.8-.54c-.14-.2-.18-.42-.25-.64c-.05-.13-.09-.27-.24-.29c-.17-.03-.23.11-.3.23c-.26.48-.36 1-.35 1.53c.02 1.2.53 2.15 1.53 2.83c.11.08.14.16.11.27c-.07.23-.15.46-.22.69c-.05.15-.11.18-.27.12a4.8 4.8 0 0 1-1.45-.98c-.71-.69-1.36-1.45-2.16-2.05q-.285-.21-.57-.39c-.82-.8.11-1.45.32-1.53c.23-.08.08-.36-.65-.36s-1.39.25-2.24.57a2 2 0 0 1-.39.11a7.7 7.7 0 0 0-2.4-.08c-1.57.17-2.82.92-3.75 2.19c-1.11 1.52-1.37 3.25-1.05 5.06c.34 1.9 1.31 3.48 2.8 4.71c1.55 1.28 3.33 1.9 5.36 1.78c1.23-.07 2.61-.24 4.16-1.55c.39.2.8.27 1.48.33c.53.05 1.03-.03 1.7-.13c.74-.16.69-.84.42-.96c-2.16-1-1.68-.6-2.11-.93c1.1-1.3 2.75-2.64 3.4-7.01c.05-.35 0-.57-.01-.85c-.01-.17.03-.24.23-.26c.55-.05 1.1-.23 1.55-.47c1.4-.76 1.96-2.02 2.1-3.52c.02-.23-.02-.47-.26-.59zM11.58 18c-2.09-1.64-3.1-2.18-3.52-2.16c-.39.02-.32.47-.23.76c.09.29.21.49.37.74c.11.17.19.42-.11.6c-.67.42-1.84-.14-1.9-.17c-1.36-.8-2.5-1.86-3.3-3.31c-.78-1.39-1.23-2.89-1.3-4.48c-.02-.39.09-.52.48-.6c.5-.08 1.03-.06 1.53-.04c2.13.31 3.94 1.27 5.47 2.77c.87.86 1.52 1.89 2.2 2.89c.72 1.07 1.49 2.08 2.48 2.91c.35.3.62.51.89.68c-.8.1-2.14.11-3.05-.62zm1-6.44a.31.31 0 1 1 .61 0a.31.31 0 1 1-.61 0zm3.11 1.6c-.2.08-.4.15-.59.16c-.28.01-.54-.11-.8-.25c-.27-.23-.47-.36-.55-.76c-.05-.22 0-.42.02-.58c.07-.33-.01-.54-.24-.73c-.19-.16-.43-.2-.69-.2c-.18 0-.27-.03-.31-.08s-.05-.12-.04-.19c.03-.21.13-.39.29-.53c.27-.24.58-.33.95-.33c.4 0 .76.12 1.08.35c.34.24.62.54.89.84c.3.34.6.68.91 1.01c.14.15.28.29.42.44c-.21.08-.42.15-.63.24Z";

/** Google Gemini 官方四色渐变四角星。 */
function GeminiStarIcon({ className }: IconProps) {
  const id = useId();
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={cn("size-3.5 shrink-0", className)}>
      <path d={GEMINI_PATH} fill="#3186FF" />
      <path d={GEMINI_PATH} fill={`url(#${id}-g0)`} />
      <path d={GEMINI_PATH} fill={`url(#${id}-g1)`} />
      <path d={GEMINI_PATH} fill={`url(#${id}-g2)`} />
      <defs>
        <linearGradient
          id={`${id}-g0`}
          gradientUnits="userSpaceOnUse"
          x1="7"
          x2="11"
          y1="15.5"
          y2="12"
        >
          <stop stopColor="#08B962" />
          <stop offset="1" stopColor="#08B962" stopOpacity="0" />
        </linearGradient>
        <linearGradient
          id={`${id}-g1`}
          gradientUnits="userSpaceOnUse"
          x1="8"
          x2="11.5"
          y1="5.5"
          y2="11"
        >
          <stop stopColor="#F94543" />
          <stop offset="1" stopColor="#F94543" stopOpacity="0" />
        </linearGradient>
        <linearGradient
          id={`${id}-g2`}
          gradientUnits="userSpaceOnUse"
          x1="3.5"
          x2="17.5"
          y1="13.5"
          y2="12"
        >
          <stop stopColor="#FABC12" />
          <stop offset="0.46" stopColor="#FABC12" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** Google Antigravity 官方标志（叠加官方四色渐变）。 */
function AntigravityIcon({ className }: IconProps) {
  const id = useId();
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={cn("size-3.5 shrink-0", className)}>
      <path d={ANTIGRAVITY_PATH} fill="#3186FF" />
      <path d={ANTIGRAVITY_PATH} fill={`url(#${id}-g0)`} />
      <path d={ANTIGRAVITY_PATH} fill={`url(#${id}-g1)`} />
      <path d={ANTIGRAVITY_PATH} fill={`url(#${id}-g2)`} />
      <defs>
        <linearGradient
          id={`${id}-g0`}
          gradientUnits="userSpaceOnUse"
          x1="2"
          x2="12"
          y1="18"
          y2="10"
        >
          <stop stopColor="#00B95C" />
          <stop offset="1" stopColor="#00B95C" stopOpacity="0" />
        </linearGradient>
        <linearGradient
          id={`${id}-g1`}
          gradientUnits="userSpaceOnUse"
          x1="12"
          x2="21"
          y1="4"
          y2="14"
        >
          <stop stopColor="#FC413D" />
          <stop offset="1" stopColor="#FC413D" stopOpacity="0" />
        </linearGradient>
        <linearGradient
          id={`${id}-g2`}
          gradientUnits="userSpaceOnUse"
          x1="5"
          x2="14"
          y1="5"
          y2="13"
        >
          <stop stopColor="#FFE432" />
          <stop offset="0.7" stopColor="#FFE432" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** xAI Grok 官方标志。 */
function GrokIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      fillRule="evenodd"
      className={cn("size-3.5 shrink-0 text-foreground", className)}
    >
      <path d={GROK_PATH} />
    </svg>
  );
}

/** Anthropic Claude 官方星芒标志。 */
function ClaudeIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={cn("size-3.5 shrink-0", className)}>
      <path d={CLAUDE_PATH} fill="#D97757" fillRule="nonzero" />
    </svg>
  );
}

/** OpenAI 官方标志。 */
function OpenAIIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      fillRule="evenodd"
      className={cn("size-3.5 shrink-0 text-foreground", className)}
    >
      <path d={OPENAI_PATH} />
    </svg>
  );
}

/** Pi Coding Agent 几何 π 标志。 */
function PiIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-3.5 shrink-0 text-foreground", className)}
    >
      <path d="M5 7h14" />
      <path d="M9.5 7v11" />
      <path d="M15 7v8.5c0 1.4.8 2.5 2 2.5h1" />
    </svg>
  );
}

/** DeepSeek 官方鲸鱼标志。 */
function DeepSeekIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={cn("size-3.5 shrink-0", className)}>
      <path d={DEEPSEEK_PATH} fill="#4D6BFE" />
    </svg>
  );
}

/** 按 ACP Agent 预设渲染对应官方品牌小图标。 */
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
    case "pi":
      return <PiIcon className={className} />;
    case "deepseek":
      return <DeepSeekIcon className={className} />;
    default:
      return <Cpu aria-hidden="true" className={cn("size-3.5 shrink-0", className)} />;
  }
}

/** 按模型 ID / 名称渲染对应官方模型家族小图标，未命中时回退到所属 Agent 图标。 */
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
  if (
    text.includes("gemini") ||
    text.includes("neon") ||
    text.includes("carbon") ||
    text.includes("argon") ||
    text.includes("hydrogen")
  ) {
    return <GeminiStarIcon className={className} />;
  }
  if (text.includes("grok")) {
    return <GrokIcon className={className} />;
  }
  if (text.includes("gpt") || text.includes("codex") || /\bo[134]\b/.test(text)) {
    return <OpenAIIcon className={className} />;
  }
  if (text.includes("deepseek")) {
    return <DeepSeekIcon className={className} />;
  }
  if (presetId) {
    return <AgentIcon presetId={presetId} className={className} />;
  }
  return <Sparkles aria-hidden="true" className={cn("size-3.5 shrink-0", className)} />;
}
