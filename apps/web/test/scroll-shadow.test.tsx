import { getDocument } from "@blocknote/server-util/dom";
import { act } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ScrollShadow } from "../src/components/scroll-shadow.tsx";

const document = getDocument();
const window = document.defaultView;
if (!window) throw new Error("测试 DOM 缺少 window");
const observers: {
  update: () => void;
  observe: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}[] = [];
beforeAll(() => {
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("navigator", window.navigator);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
      update: () => void;
      constructor(update: () => void) {
        this.update = update;
        observers.push(this);
      }
    },
  );
});
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  observers.length = 0;
});

async function fixture() {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<ScrollShadow aria-label="正文">测试正文</ScrollShadow>));
  const wrapper = host.querySelector<HTMLElement>('[data-slot="scroll-shadow"]');
  const viewport = host.querySelector<HTMLElement>('[aria-label="正文"]');
  const observer = observers[0];
  if (!wrapper || !viewport || !observer) throw new Error("滚动组件未挂载");
  const metrics = { scrollTop: 0, clientHeight: 100, scrollHeight: 100 };
  for (const key of ["scrollTop", "clientHeight", "scrollHeight"] as const) {
    Object.defineProperty(viewport, key, { configurable: true, get: () => metrics[key] });
  }
  const unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  cleanups.push(unmount);
  return { wrapper, viewport, metrics, observer, unmount };
}

describe("ScrollShadow 自动显隐", () => {
  it("无溢出不显示；滚动到顶部、中部、底部时显示对应边缘", async () => {
    const { wrapper, viewport, metrics, observer } = await fixture();
    const edges = () => [wrapper.dataset.topShadow, wrapper.dataset.bottomShadow];
    act(() => observer.update());
    expect(edges()).toEqual(["false", "false"]);
    metrics.scrollHeight = 300;
    act(() => observer.update());
    expect(edges()).toEqual(["false", "true"]);
    metrics.scrollTop = 50;
    act(() => viewport.dispatchEvent(new window.Event("scroll")));
    expect(edges()).toEqual(["true", "true"]);
    metrics.scrollTop = 199.5;
    act(() => viewport.dispatchEvent(new window.Event("scroll")));
    expect(edges()).toEqual(["true", "false"]);
  });

  it("内容缩短或视口放大时重新检测，卸载后清理观察器", async () => {
    const { wrapper, metrics, observer, unmount } = await fixture();
    expect(observer.observe).toHaveBeenCalledTimes(2);
    metrics.scrollHeight = 400;
    act(() => observer.update());
    expect(wrapper.dataset.bottomShadow).toBe("true");
    metrics.clientHeight = 500;
    act(() => observer.update());
    expect(wrapper.dataset.bottomShadow).toBe("false");
    metrics.clientHeight = 100;
    metrics.scrollHeight = 50;
    act(() => observer.update());
    expect(wrapper.dataset.topShadow).toBe("false");
    expect(wrapper.dataset.bottomShadow).toBe("false");
    unmount();
    cleanups.length = 0;
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });
});
