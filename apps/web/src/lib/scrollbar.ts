// 默认滚动停顿后多久收起滚动条（毫秒）。
export const DEFAULT_SCROLLBAR_HIDE_DELAY_MS = 850;

// 按 document 记录正在运行的清理函数，防止热更新或测试重复挂载监听器。
const activeDisposers = new WeakMap<Document, () => void>();

/** 从 scroll 事件里捞出真正滚动的 HTML 元素，兼容非浏览器全局环境的 DOM 实现。 */
function resolveScrollTarget(target: EventTarget | null, doc: Document): HTMLElement | null {
  const candidate = target === doc ? doc.scrollingElement : target;
  if (
    candidate &&
    typeof candidate === "object" &&
    "nodeType" in candidate &&
    candidate.nodeType === 1 &&
    "setAttribute" in candidate
  ) {
    return candidate as HTMLElement;
  }
  return null;
}

/**
 * 启用全局自动隐藏滚动条。
 * DOM 的 scroll 事件不冒泡，但会走捕获阶段，所以在 document 上挂一个捕获监听就能管住全站滚动容器。
 */
export function initAutoHideScrollbars(
  doc: Document = document,
  hideDelayMs = DEFAULT_SCROLLBAR_HIDE_DELAY_MS,
): () => void {
  activeDisposers.get(doc)?.();

  const timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

  const handleScroll = (event: Event) => {
    // 用户在设置里选择完全隐藏滚动条时，直接跳过标记与计时。
    if (doc.documentElement?.dataset.scrollbar === "hidden") return;

    const el = resolveScrollTarget(event.target, doc);
    if (!el) return;

    // 消息列表在程序自动滚底或组件显式隐藏滚动条时，不要弹出细条。
    if (
      el.hasAttribute("data-autoscrolling") ||
      el.classList.contains("no-scrollbar") ||
      el.classList.contains("scrollbar-none")
    ) {
      return;
    }

    if (el.dataset.scrolling !== "true") {
      el.dataset.scrolling = "true";
    }

    const existingTimer = timers.get(el);
    if (existingTimer !== undefined) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      delete el.dataset.scrolling;
      timers.delete(el);
    }, hideDelayMs);
    timers.set(el, timer);
  };

  doc.addEventListener("scroll", handleScroll, { capture: true, passive: true });

  const dispose = () => {
    doc.removeEventListener("scroll", handleScroll, { capture: true });
    for (const [el, timer] of timers) {
      clearTimeout(timer);
      delete el.dataset.scrolling;
    }
    timers.clear();
    if (activeDisposers.get(doc) === dispose) {
      activeDisposers.delete(doc);
    }
  };

  activeDisposers.set(doc, dispose);
  return dispose;
}
