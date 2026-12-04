import { useId } from "react";
import { cn } from "../lib/utils.ts";

/**
 * SoloLab 桌面端 Logo 小人（源自 apps/desktop/resources/sololab-logo.icon/Assets/Avatar.svg）。
 *
 * 将身体和镂空双眼拆成 SVG mask，既保证在浅色/深色背景上眼睛都是真实镂空，
 * 也能在 `animated` 状态下分别驱动身体轻跳摇摆、眼神左右打量与自然眨眼。
 */
const BODY_PATH =
  "M36 5.76004C50.4 4.32004 66.24 12.96 66.96 30.24C67.68 41.76 61.92 47.52 63.36 56.16C64.8 66.24 53.28 69.12 43.2 66.24C34.56 64.08 28.8 68.4 20.16 66.24C8.63999 63.36 4.31999 53.28 6.47999 43.2C7.91999 36 4.31999 30.24 6.47999 23.04C9.35999 11.52 23.04 6.48004 36 5.76004Z";

const LEFT_EYE_PATH =
  "M30.1473 38.0185C32.2865 37.5638 33.4175 34.3574 32.6735 30.8568C31.9294 27.3562 29.592 24.887 27.4527 25.3417C25.3135 25.7964 24.1824 29.0028 24.9265 32.5034C25.6706 36.004 28.008 38.4732 30.1473 38.0185Z";

const RIGHT_EYE_PATH =
  "M45.9873 36.5783C48.1265 36.1236 49.2575 32.9172 48.5134 29.4166C47.7694 25.916 45.432 23.4468 43.2927 23.9015C41.1535 24.3562 40.0224 27.5627 40.7665 31.0633C41.5106 34.5639 43.848 37.033 45.9873 36.5783Z";

export type SoloLabMascotProps = {
  /** 开启回复中的动态效果（轻跳、摇摆、眼神转动与眨眼）。 */
  animated?: boolean;
  className?: string;
};

export function SoloLabMascot({ animated = false, className }: SoloLabMascotProps) {
  const maskId = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 72 72"
      fill="none"
      className={cn("size-5 shrink-0 overflow-visible", className)}
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="-16" y="-16" width="104" height="104">
          <rect x="-16" y="-16" width="104" height="104" fill="white" />
          <g className={animated ? "sololab-mascot-gaze" : undefined}>
            <g className={animated ? "sololab-mascot-blink" : undefined}>
              <path d={LEFT_EYE_PATH} fill="black" />
              <path d={RIGHT_EYE_PATH} fill="black" />
            </g>
          </g>
        </mask>
      </defs>
      <g className={animated ? "sololab-mascot-body" : undefined}>
        <path d={BODY_PATH} fill="#9259F5" mask={`url(#${maskId})`} />
      </g>
    </svg>
  );
}
