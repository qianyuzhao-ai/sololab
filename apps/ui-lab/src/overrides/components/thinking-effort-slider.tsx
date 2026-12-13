import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

export type ThinkingEffortStop = {
  value: string;
  label: string;
};

export type ThinkingEffortTier = "off" | "low" | "medium" | "high" | "max";

export const THINKING_EFFORT_TEXT_CLASS: Record<ThinkingEffortTier, string> = {
  off: "text-muted-foreground",
  low: "text-blue-500 dark:text-blue-400",
  medium: "text-indigo-500 dark:text-indigo-400",
  high: "text-violet-500 dark:text-violet-400",
  max: "text-purple-500 dark:text-purple-400",
};

const CARD_TIER_CLASS: Record<ThinkingEffortTier, string> = {
  off: "border-border/55 bg-muted/25 dark:border-white/[0.08] dark:bg-white/[0.03]",
  low: "border-blue-500/25 bg-blue-500/[0.04] dark:border-blue-400/25 dark:bg-blue-500/[0.05]",
  medium:
    "border-indigo-500/30 bg-indigo-500/[0.04] dark:border-indigo-400/28 dark:bg-indigo-500/[0.06]",
  high: "border-violet-500/35 bg-violet-500/[0.05] dark:border-violet-400/35 dark:bg-violet-500/[0.07]",
  max: "border-purple-500/45 bg-purple-500/[0.06] shadow-[0_0_22px_-8px_rgba(168,85,247,0.45)] dark:border-purple-400/40 dark:bg-purple-500/[0.08]",
};

/** 按值名或档位比例映射到 5 档视觉主题，兼容不同 Agent 的自定义选项名。 */
export function resolveThinkingEffortTier(
  value: string | undefined,
  index: number,
  total: number,
): ThinkingEffortTier {
  const key = value?.trim().toLowerCase();
  if (key === "off" || key === "none" || key === "disabled") return "off";
  if (key === "minimal" || key === "low") return "low";
  if (key === "medium" || key === "med" || key === "default" || key === "normal") return "medium";
  if (key === "high") return "high";
  if (key === "xhigh" || key === "max" || key === "ultra" || key === "highest") return "max";
  if (total <= 1) return "medium";
  const ratio = index / (total - 1);
  if (ratio <= 0.25) return "low";
  if (ratio <= 0.55) return "medium";
  if (ratio <= 0.8) return "high";
  return "max";
}

function isOffValue(value: string | undefined): boolean {
  const key = value?.trim().toLowerCase();
  return key === "off" || key === "none" || key === "disabled";
}

type StarSpec = {
  id: string;
  left: number;
  top: number;
  size: number;
  kind: "dot" | "sparkle";
  delay: number;
  duration: number;
};

/** 固定伪随机星场分布，避免每次渲染闪烁跳位。 */
const STARFIELD: readonly StarSpec[] = [
  { id: "s1", left: 7, top: 28, size: 5, kind: "sparkle", delay: 0.1, duration: 2.4 },
  { id: "s2", left: 13, top: 68, size: 2, kind: "dot", delay: 0.9, duration: 2.1 },
  { id: "s3", left: 19, top: 44, size: 7, kind: "sparkle", delay: 1.4, duration: 2.9 },
  { id: "s4", left: 25, top: 76, size: 2, kind: "dot", delay: 0.4, duration: 2.5 },
  { id: "s5", left: 31, top: 22, size: 6, kind: "sparkle", delay: 1.8, duration: 2.7 },
  { id: "s6", left: 37, top: 62, size: 5, kind: "sparkle", delay: 0.6, duration: 2.2 },
  { id: "s7", left: 43, top: 34, size: 2, kind: "dot", delay: 1.1, duration: 1.9 },
  { id: "s8", left: 49, top: 74, size: 6, kind: "sparkle", delay: 2.0, duration: 3.1 },
  { id: "s9", left: 55, top: 24, size: 2, kind: "dot", delay: 0.3, duration: 2.4 },
  { id: "s10", left: 60, top: 56, size: 7, kind: "sparkle", delay: 1.5, duration: 2.6 },
  { id: "s11", left: 66, top: 26, size: 5, kind: "sparkle", delay: 0.8, duration: 2.8 },
  { id: "s12", left: 71, top: 72, size: 2, kind: "dot", delay: 1.9, duration: 2.0 },
  { id: "s13", left: 77, top: 40, size: 6, kind: "sparkle", delay: 0.2, duration: 3.0 },
  { id: "s14", left: 82, top: 68, size: 5, kind: "sparkle", delay: 1.2, duration: 2.3 },
  { id: "s15", left: 88, top: 30, size: 2, kind: "dot", delay: 0.5, duration: 2.5 },
  { id: "s16", left: 93, top: 58, size: 6, kind: "sparkle", delay: 1.7, duration: 2.7 },
];

const THUMB_SIZE = 34;
const THUMB_INSET = 1;
const TRACK_INSET_TOTAL = THUMB_SIZE + THUMB_INSET * 2; // 36px

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 靠近离散档位时施加柔和磁吸阻尼，拉过中段后顺滑脱吸过渡到下一档。 */
function applyMagneticDetent(raw: number, maxIndex: number): number {
  const clamped = clamp(raw, 0, maxIndex);
  const nearest = Math.round(clamped);
  const delta = clamped - nearest;
  const absDelta = Math.abs(delta);
  if (absDelta < 0.0001) return nearest;
  const curved = (absDelta * 2) ** 1.38 * 0.5;
  return clamp(nearest + (delta < 0 ? -curved : curved), 0, maxIndex);
}

/**
 * 带连续磁吸阻尼、弹簧平滑吸附与星尘渐变反馈的思考等级滑块。
 */
export function ThinkingEffortSlider({
  label,
  stops,
  valueIndex,
  disabled = false,
  onLiveIndexChange,
  onCommit,
}: {
  label: string;
  stops: readonly ThinkingEffortStop[];
  valueIndex: number;
  disabled?: boolean;
  onLiveIndexChange?: (index: number | null) => void;
  onCommit: (index: number) => void;
}) {
  const maxIndex = Math.max(0, stops.length - 1);
  const safeValueIndex = clamp(valueIndex, 0, maxIndex);

  const trackRef = useRef<HTMLDivElement>(null);
  const posRef = useRef(safeValueIndex);
  const velRef = useRef(0);
  const targetRef = useRef(safeValueIndex);
  const draggingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const liveIndexRef = useRef(safeValueIndex);

  const [renderPos, setRenderPos] = useState(safeValueIndex);
  const [dragging, setDragging] = useState(false);
  const [liveIndex, setLiveIndex] = useState(safeValueIndex);

  const stopAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastFrameRef.current = null;
  }, []);

  const startSpringLoop = useCallback(() => {
    if (rafRef.current !== null) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      posRef.current = targetRef.current;
      velRef.current = 0;
      setRenderPos(posRef.current);
      return;
    }

    const tick = (now: number) => {
      const prev = lastFrameRef.current ?? now;
      lastFrameRef.current = now;
      // 钳制 dt 防止切后台回来产生大幅跳动
      const dt = Math.min(0.032, Math.max(0.001, (now - prev) / 1000));

      const isDragging = draggingRef.current;
      // 拖拽中紧跟手势但保留丝滑微阻尼；松手后用柔和临界弹簧平滑吸附到档位
      const stiffness = isDragging ? 540 : 340;
      const damping = isDragging ? 38 : 28;

      const displacement = posRef.current - targetRef.current;
      const acceleration = -stiffness * displacement - damping * velRef.current;
      velRef.current += acceleration * dt;
      posRef.current += velRef.current * dt;

      const settled =
        !isDragging &&
        Math.abs(posRef.current - targetRef.current) < 0.0015 &&
        Math.abs(velRef.current) < 0.004;

      if (settled) {
        posRef.current = targetRef.current;
        velRef.current = 0;
        setRenderPos(posRef.current);
        rafRef.current = null;
        lastFrameRef.current = null;
        return;
      }

      setRenderPos(posRef.current);
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
  }, []);

  // 外部受控值变化（例如切换模型或服务端确认后）同步平滑滑动到新档位
  useEffect(() => {
    if (draggingRef.current) return;
    targetRef.current = safeValueIndex;
    liveIndexRef.current = safeValueIndex;
    setLiveIndex(safeValueIndex);
    if (Math.abs(posRef.current - safeValueIndex) > 0.001) {
      startSpringLoop();
    } else {
      posRef.current = safeValueIndex;
      setRenderPos(safeValueIndex);
    }
  }, [safeValueIndex, startSpringLoop]);

  useEffect(() => stopAnimation, [stopAnimation]);

  const computeRawFromClientX = useCallback(
    (clientX: number): number => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || maxIndex === 0) return 0;
      const usableWidth = Math.max(1, rect.width - TRACK_INSET_TOTAL);
      const localX = clientX - rect.left - TRACK_INSET_TOTAL / 2;
      return clamp((localX / usableWidth) * maxIndex, 0, maxIndex);
    },
    [maxIndex],
  );

  const updateLiveIndex = useCallback(
    (nextIndex: number) => {
      if (liveIndexRef.current === nextIndex) return;
      liveIndexRef.current = nextIndex;
      setLiveIndex(nextIndex);
      onLiveIndexChange?.(nextIndex);
    },
    [onLiveIndexChange],
  );

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (disabled || maxIndex === 0 || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus({ preventScroll: true });

    draggingRef.current = true;
    setDragging(true);

    const raw = computeRawFromClientX(event.clientX);
    targetRef.current = applyMagneticDetent(raw, maxIndex);
    updateLiveIndex(Math.round(raw));
    startSpringLoop();
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    event.stopPropagation();
    const raw = computeRawFromClientX(event.clientX);
    targetRef.current = applyMagneticDetent(raw, maxIndex);
    updateLiveIndex(Math.round(raw));
    startSpringLoop();
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    draggingRef.current = false;
    setDragging(false);

    const raw = computeRawFromClientX(event.clientX);
    const snapped = clamp(Math.round(raw), 0, maxIndex);
    targetRef.current = snapped;
    liveIndexRef.current = snapped;
    setLiveIndex(snapped);
    startSpringLoop();
    onLiveIndexChange?.(null);
    onCommit(snapped);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || maxIndex === 0) return;
    let next: number | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      next = clamp(liveIndexRef.current - 1, 0, maxIndex);
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      next = clamp(liveIndexRef.current + 1, 0, maxIndex);
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = maxIndex;
    }
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    targetRef.current = next;
    liveIndexRef.current = next;
    setLiveIndex(next);
    startSpringLoop();
    onCommit(next);
  };

  const activeStop = stops[liveIndex] ?? stops[0];
  const tier = resolveThinkingEffortTier(activeStop?.value, liveIndex, stops.length);
  const fraction = maxIndex > 0 ? clamp(renderPos / maxIndex, 0, 1) : 0;
  const startsWithOff = isOffValue(stops[0]?.value);
  const fillOpacity = startsWithOff ? clamp(renderPos / 0.22, 0, 1) : 1;

  const showVioletLayer = tier === "medium" ? 0.55 : tier === "high" || tier === "max" ? 1 : 0;
  const showMaxLayer = tier === "max" ? 1 : 0;
  const starOpacity = tier === "max" ? 1 : tier === "high" ? 0.88 : tier === "medium" ? 0.3 : 0;
  const showMeteors = tier === "max";

  return (
    <div
      className={`flex flex-col gap-2.5 rounded-[14px] border p-2.5 transition-[background-color,border-color,box-shadow] duration-300 ${CARD_TIER_CLASS[tier]}`}
    >
      <div className="flex items-center justify-between gap-2 px-0.5 text-xs">
        <span className="font-medium text-foreground/85">{label}</span>
        {activeStop && (
          <span
            className={`font-semibold transition-colors duration-200 ${THINKING_EFFORT_TEXT_CLASS[tier]}`}
          >
            {activeStop.label}
          </span>
        )}
      </div>

      {stops.length > 1 && (
        <div
          ref={trackRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={maxIndex}
          aria-valuenow={liveIndex}
          aria-valuetext={activeStop?.label}
          aria-disabled={disabled || undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onKeyDown={handleKeyDown}
          className={`relative h-9 w-full touch-none overflow-hidden rounded-[11px] bg-black/[0.08] shadow-[inset_0_1px_2px_rgba(0,0,0,0.12)] outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-white/[0.07] dark:shadow-[inset_0_1px_3px_rgba(0,0,0,0.38)] ${
            disabled
              ? "cursor-not-allowed opacity-50"
              : dragging
                ? "cursor-grabbing"
                : "cursor-pointer"
          }`}
        >
          {/* 底部刻度圆点：落在每个档位滑块正中心 */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {stops.map((entry, idx) => {
              const stopRatio = maxIndex > 0 ? idx / maxIndex : 0;
              return (
                <span
                  key={entry.value}
                  style={{
                    left: `calc(${TRACK_INSET_TOTAL / 2}px + ${stopRatio} * (100% - ${TRACK_INSET_TOTAL}px))`,
                  }}
                  className="absolute top-1/2 size-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/25 dark:bg-white/25"
                />
              );
            })}
          </div>

          {/* 彩色渐变填充条：多层叠加交叉淡入淡出，切档时无颜色断层 */}
          <div
            aria-hidden="true"
            style={{
              width: `calc(${TRACK_INSET_TOTAL}px + ${fraction} * (100% - ${TRACK_INSET_TOTAL}px))`,
              opacity: fillOpacity,
            }}
            className="pointer-events-none absolute inset-y-0 left-0 overflow-hidden rounded-[11px]"
          >
            {/* Low：通透电光蓝 */}
            <div
              className="absolute inset-0"
              style={{
                background: "linear-gradient(90deg, #3b82f6 0%, #60a5fa 100%)",
              }}
            />
            {/* Medium / High：蓝紫星云渐变 */}
            <div
              className="absolute inset-0 transition-opacity duration-300"
              style={{
                opacity: showVioletLayer,
                background: "linear-gradient(90deg, #3b5bdb 0%, #7c3aed 55%, #a855f7 100%)",
              }}
            />
            {/* Max：深空星河紫渐变 */}
            <div
              className="absolute inset-0 transition-opacity duration-300"
              style={{
                opacity: showMaxLayer,
                background:
                  "linear-gradient(90deg, #2e1065 0%, #6d28d9 40%, #9333ea 74%, #c084fc 100%)",
              }}
            />

            {/* 星光粒子层（High / Max 逐级显现） */}
            <div
              className="absolute inset-0 transition-opacity duration-300"
              style={{ opacity: starOpacity }}
            >
              {STARFIELD.map((star) =>
                star.kind === "sparkle" ? (
                  <svg
                    key={star.id}
                    aria-hidden="true"
                    viewBox="0 0 12 12"
                    width={star.size}
                    height={star.size}
                    style={{
                      left: `${star.left}%`,
                      top: `${star.top}%`,
                      animationDelay: `${star.delay}s`,
                      animationDuration: `${star.duration}s`,
                    }}
                    className="sololab-star-twinkle absolute -translate-x-1/2 -translate-y-1/2 text-white"
                  >
                    <path
                      d="M6 0.5 L7.2 4.8 L11.5 6 L7.2 7.2 L6 11.5 L4.8 7.2 L0.5 6 L4.8 4.8 Z"
                      fill="currentColor"
                    />
                  </svg>
                ) : (
                  <span
                    key={star.id}
                    style={{
                      left: `${star.left}%`,
                      top: `${star.top}%`,
                      width: `${star.size}px`,
                      height: `${star.size}px`,
                      animationDelay: `${star.delay}s`,
                      animationDuration: `${star.duration}s`,
                    }}
                    className="sololab-star-twinkle absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/90"
                  />
                ),
              )}
            </div>

            {/* 流星划过效果（Max 专属） */}
            {showMeteors && (
              <div className="absolute inset-0 overflow-hidden">
                <span
                  className="sololab-shooting-star absolute top-[32%] left-0 h-[1.5px] w-8 rounded-full"
                  style={{
                    animationDuration: "2.8s",
                    animationDelay: "0.3s",
                  }}
                />
                <span
                  className="sololab-shooting-star absolute top-[68%] left-0 h-[1.5px] w-6 rounded-full"
                  style={{
                    animationDuration: "3.9s",
                    animationDelay: "1.9s",
                  }}
                />
              </div>
            )}

            {/* 顶部极细高光边，增加玻璃立体感 */}
            <div className="absolute inset-x-0 top-0 h-px bg-white/25" />
          </div>

          {/* 白色圆角滑块拇指 */}
          <div
            aria-hidden="true"
            style={{
              width: `${THUMB_SIZE}px`,
              height: `${THUMB_SIZE}px`,
              top: `${THUMB_INSET}px`,
              left: `calc(${THUMB_INSET}px + ${fraction} * (100% - ${TRACK_INSET_TOTAL}px))`,
            }}
            className={`pointer-events-none absolute rounded-[10px] bg-white shadow-[0_2px_8px_rgba(0,0,0,0.28),0_0_0_0.5px_rgba(0,0,0,0.08)] transition-transform duration-150 ${
              dragging ? "scale-[0.96]" : "scale-100"
            }`}
          />
        </div>
      )}
    </div>
  );
}
