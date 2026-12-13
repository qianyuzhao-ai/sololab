import type { SVGProps } from "react";

/**
 * 极简侧栏开关图标（大圆角横向矩形 + 悬空圆头短竖线）。
 * lucide-react 的 PanelLeft/PanelRight 是直角感较强的正方形通高竖线，
 * 这里手写 2 个几何图元以还原更轻盈圆润的桌面端视觉风格，并沿用 currentColor 与侧栏线宽。
 */
export function SidebarLeftIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <rect x={2.5} y={4.5} width={19} height={15} rx={4.5} />
      <line x1={8.5} y1={8.5} x2={8.5} y2={15.5} />
    </svg>
  );
}

export function SidebarRightIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <rect x={2.5} y={4.5} width={19} height={15} rx={4.5} />
      <line x1={15.5} y1={8.5} x2={15.5} y2={15.5} />
    </svg>
  );
}
