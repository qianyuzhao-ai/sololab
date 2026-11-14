import { type ComponentProps, useEffect, useRef, useState } from "react";
import { cn } from "../lib/utils.ts";

function scrollShadowEdges(
  element: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">,
) {
  return {
    top: element.scrollTop > 1,
    bottom: element.scrollHeight - element.clientHeight - element.scrollTop > 1,
  };
}

/** 观察视口和内容尺寸；短内容、滚动到边界时自动去掉对应的阴影。 */
export function ScrollShadow({
  children,
  className,
  contentClassName,
  ...props
}: ComponentProps<"div"> & { contentClassName?: string }) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });
  useEffect(() => {
    const element = viewport.current;
    const inner = content.current;
    if (!element || !inner) return;
    const update = () => {
      const next = scrollShadowEdges(element);
      setEdges((previous) =>
        previous.top === next.top && previous.bottom === next.bottom ? previous : next,
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(inner);
    element.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, []);

  return (
    <div
      className={cn("relative grid min-h-0 min-w-0", className)}
      data-slot="scroll-shadow"
      data-top-shadow={edges.top}
      data-bottom-shadow={edges.bottom}
    >
      <div {...props} ref={viewport} className="min-h-0 min-w-0 overflow-y-auto overscroll-contain">
        <div ref={content} className={contentClassName}>
          {children}
        </div>
      </div>
      {edges.top && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-5 bg-linear-to-b from-[var(--scroll-shadow-color,var(--background))] to-transparent"
        />
      )}
      {edges.bottom && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-5 bg-linear-to-t from-[var(--scroll-shadow-color,var(--background))] to-transparent"
        />
      )}
    </div>
  );
}
