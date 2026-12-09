import { getDocument } from "@blocknote/server-util/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SCROLLBAR_HIDE_DELAY_MS, initAutoHideScrollbars } from "../src/lib/scrollbar.ts";

describe("initAutoHideScrollbars 自动隐藏滚动条", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    vi.useRealTimers();
  });

  function setup(hideDelayMs = DEFAULT_SCROLLBAR_HIDE_DELAY_MS) {
    vi.useFakeTimers();
    const doc = getDocument();
    const win = doc.defaultView;
    if (!win) throw new Error("测试 DOM 缺少 window");
    const dispose = initAutoHideScrollbars(doc, hideDelayMs);
    cleanups.push(() => {
      dispose();
      doc.body.innerHTML = "";
    });
    const dispatchScroll = (target: EventTarget) => {
      target.dispatchEvent(new win.Event("scroll"));
    };
    return { doc, win, dispose, dispatchScroll };
  }

  it("滚动时标记 data-scrolling，继续滚动会续期，停顿后自动移除", () => {
    const { doc, dispatchScroll } = setup(800);
    const scroller = doc.createElement("div");
    doc.body.append(scroller);

    expect(scroller.dataset.scrolling).toBeUndefined();
    dispatchScroll(scroller);
    expect(scroller.dataset.scrolling).toBe("true");

    vi.advanceTimersByTime(500);
    expect(scroller.dataset.scrolling).toBe("true");

    // 停顿未超时前再次滚动，重新从当前时刻计时。
    dispatchScroll(scroller);
    vi.advanceTimersByTime(500);
    expect(scroller.dataset.scrolling).toBe("true");

    vi.advanceTimersByTime(300);
    expect(scroller.dataset.scrolling).toBeUndefined();
  });

  it("多个容器各自独立计时，互不干扰", () => {
    const { doc, dispatchScroll } = setup(500);
    const first = doc.createElement("div");
    const second = doc.createElement("div");
    doc.body.append(first, second);

    dispatchScroll(first);
    vi.advanceTimersByTime(300);
    dispatchScroll(second);
    expect(first.dataset.scrolling).toBe("true");
    expect(second.dataset.scrolling).toBe("true");

    vi.advanceTimersByTime(200);
    expect(first.dataset.scrolling).toBeUndefined();
    expect(second.dataset.scrolling).toBe("true");

    vi.advanceTimersByTime(300);
    expect(second.dataset.scrolling).toBeUndefined();
  });

  it("document 自身触发滚动时作用在 scrollingElement 上", () => {
    const { doc, dispatchScroll } = setup(400);
    const scrollingElement = doc.scrollingElement ?? doc.documentElement;
    if (!doc.scrollingElement) {
      Object.defineProperty(doc, "scrollingElement", {
        configurable: true,
        value: scrollingElement,
      });
    }

    dispatchScroll(doc);
    expect((scrollingElement as HTMLElement).dataset.scrolling).toBe("true");

    vi.advanceTimersByTime(400);
    expect((scrollingElement as HTMLElement).dataset.scrolling).toBeUndefined();
  });

  it("忽略自动滚底与显式隐藏滚动条的元素", () => {
    const { doc, dispatchScroll } = setup(400);
    const autoscrolling = doc.createElement("div");
    autoscrolling.setAttribute("data-autoscrolling", "");
    const noScrollbar = doc.createElement("div");
    noScrollbar.className = "no-scrollbar";
    const scrollbarNone = doc.createElement("div");
    scrollbarNone.className = "scrollbar-none";
    doc.body.append(autoscrolling, noScrollbar, scrollbarNone);

    dispatchScroll(autoscrolling);
    dispatchScroll(noScrollbar);
    dispatchScroll(scrollbarNone);

    expect(autoscrolling.dataset.scrolling).toBeUndefined();
    expect(noScrollbar.dataset.scrolling).toBeUndefined();
    expect(scrollbarNone.dataset.scrolling).toBeUndefined();
  });

  it("全局设置为隐藏滚动条时不再标记 data-scrolling", () => {
    const { doc, dispatchScroll } = setup(400);
    doc.documentElement.dataset.scrollbar = "hidden";
    const scroller = doc.createElement("div");
    doc.body.append(scroller);

    dispatchScroll(scroller);
    expect(scroller.dataset.scrolling).toBeUndefined();

    delete doc.documentElement.dataset.scrollbar;
  });

  it("重复初始化会替换旧监听，调用 dispose 会清理残留状态与监听", () => {
    const { doc, dispatchScroll } = setup(1000);
    const scroller = doc.createElement("div");
    doc.body.append(scroller);

    dispatchScroll(scroller);
    expect(scroller.dataset.scrolling).toBe("true");

    // 同一 document 重新初始化，应先清掉旧监听和残留标记，改用新的隐藏延迟。
    const disposeSecond = initAutoHideScrollbars(doc, 200);
    cleanups.push(disposeSecond);
    expect(scroller.dataset.scrolling).toBeUndefined();

    dispatchScroll(scroller);
    expect(scroller.dataset.scrolling).toBe("true");

    vi.advanceTimersByTime(200);
    expect(scroller.dataset.scrolling).toBeUndefined();

    // 再次滚动后调用 dispose，立即清除标记且后续滚动不再触发。
    dispatchScroll(scroller);
    expect(scroller.dataset.scrolling).toBe("true");
    disposeSecond();
    expect(scroller.dataset.scrolling).toBeUndefined();

    dispatchScroll(scroller);
    expect(scroller.dataset.scrolling).toBeUndefined();
  });
});
