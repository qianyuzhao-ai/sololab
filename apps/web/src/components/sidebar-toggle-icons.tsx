import type { SVGProps } from "react";

/**
 * 顶部通栏左右侧栏开关图标：
 * - 展开态（open = true）：对应一侧显示圆角实心侧栏块，直观表达该侧栏当前处于打开状态；
 * - 隐藏态（open = false）：对应一侧退回轻盈的悬空细竖线，一眼区分收起状态。
 */
export function SidebarToggleIcon({
  side,
  open,
  className,
  ...props
}: SVGProps<SVGSVGElement> & {
  side: "left" | "right";
  open: boolean;
}) {
  const isLeft = side === "left";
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
      <rect x={2.5} y={4.5} width={19} height={15} rx={4} />
      {open ? (
        <rect
          x={isLeft ? 5 : 14.5}
          y={7}
          width={4.5}
          height={10}
          rx={1.5}
          fill="currentColor"
          stroke="none"
        />
      ) : (
        <line x1={isLeft ? 8 : 16} y1={8} x2={isLeft ? 8 : 16} y2={16} />
      )}
    </svg>
  );
}
