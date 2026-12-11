import type { BrowserRect } from "@sololab/desktop/api";
import { describe, expect, it, vi } from "vitest";
import { type BrowserBackdrop, BrowserVisibilityController } from "./browser-visibility.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(turns = 6) {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

describe("内置浏览器显隐与定格底图协调", () => {
  const rect: BrowserRect = { x: 800, y: 100, width: 480, height: 700 };

  it("被菜单/弹窗遮住时先截定格底图并完成绘制，再隐藏原生视图", async () => {
    const events: string[] = [];
    const capture = deferred<string | null>();
    const paintBackdrop = deferred<void>();
    let backdrop: BrowserBackdrop | null = null;

    const controller = new BrowserVisibilityController({
      setBounds: vi.fn(async () => {
        events.push("setBounds");
      }),
      setVisible: vi.fn(async (visible) => {
        events.push(`setVisible:${visible}`);
      }),
      captureSnapshot: vi.fn(() => {
        events.push("captureSnapshot");
        return capture.promise;
      }),
      setBackdrop: vi.fn((next) => {
        backdrop = next;
        events.push(next ? "setBackdrop:show" : "setBackdrop:clear");
      }),
      decodeImage: vi.fn(async () => {
        events.push("decodeImage");
      }),
      waitForBackdropPaint: vi.fn(() => {
        events.push("waitForBackdropPaint");
        return paintBackdrop.promise;
      }),
      waitForRestorePaint: vi.fn(async () => {
        events.push("waitForRestorePaint");
      }),
    });

    controller.markOpened(rect);
    events.length = 0;

    // 浮层盖住浏览器：连续多帧只触发一次截图，且底图画好前不藏原生视图。
    controller.sync({ mode: "occluded", rect, responsive: true });
    controller.sync({ mode: "occluded", rect, responsive: true });
    expect(events).toEqual(["captureSnapshot"]);

    capture.resolve("data:image/jpeg;base64,AAA");
    await flushMicrotasks();
    expect(events).toEqual([
      "captureSnapshot",
      "decodeImage",
      "setBackdrop:show",
      "waitForBackdropPaint",
    ]);
    expect(backdrop).toEqual({
      dataUrl: "data:image/jpeg;base64,AAA",
      width: 480,
      height: 700,
      responsive: true,
    });

    // 底图绘制完成后，才藏起原生视图。
    paintBackdrop.resolve();
    await flushMicrotasks();
    expect(events).toEqual([
      "captureSnapshot",
      "decodeImage",
      "setBackdrop:show",
      "waitForBackdropPaint",
      "setVisible:false",
    ]);
  });

  it("截图失败或返回空时照常隐藏原生视图，不会挡住菜单和弹窗", async () => {
    const setVisible = vi.fn(async () => {});
    const setBackdrop = vi.fn();

    const controller = new BrowserVisibilityController({
      setBounds: vi.fn(async () => {}),
      setVisible,
      captureSnapshot: vi.fn(async () => null),
      setBackdrop,
      decodeImage: vi.fn(async () => {}),
      waitForBackdropPaint: vi.fn(async () => {}),
      waitForRestorePaint: vi.fn(async () => {}),
    });

    controller.markOpened(rect);
    setBackdrop.mockClear();

    controller.sync({ mode: "occluded", rect, responsive: true });
    await flushMicrotasks();

    expect(setBackdrop).not.toHaveBeenCalled();
    expect(setVisible).toHaveBeenCalledTimes(1);
    expect(setVisible).toHaveBeenCalledWith(false);
  });

  it("遮挡解除回到可见时先显示原生视图并等一帧合成，再撤掉底图", async () => {
    const events: string[] = [];
    const restorePaint = deferred<void>();

    const controller = new BrowserVisibilityController({
      setBounds: vi.fn(async () => {
        events.push("setBounds");
      }),
      setVisible: vi.fn(async (visible) => {
        events.push(`setVisible:${visible}`);
      }),
      captureSnapshot: vi.fn(async () => "data:image/jpeg;base64,BBB"),
      setBackdrop: vi.fn((next) => {
        events.push(next ? "setBackdrop:show" : "setBackdrop:clear");
      }),
      decodeImage: vi.fn(async () => {}),
      waitForBackdropPaint: vi.fn(async () => {}),
      waitForRestorePaint: vi.fn(() => {
        events.push("waitForRestorePaint");
        return restorePaint.promise;
      }),
    });

    controller.markOpened(rect);
    controller.sync({ mode: "occluded", rect, responsive: false });
    await flushMicrotasks();
    events.length = 0;

    controller.sync({ mode: "live", rect, responsive: false });
    await flushMicrotasks();
    // 原生视图先显示，但底图还没清掉，防止闪白。
    expect(events).toEqual(["setVisible:true", "waitForRestorePaint"]);

    restorePaint.resolve();
    await flushMicrotasks();
    expect(events).toEqual(["setVisible:true", "waitForRestorePaint", "setBackdrop:clear"]);
  });

  it("截图还在进行中就关掉弹窗时，取消隐藏且不残留底图", async () => {
    const capture = deferred<string | null>();
    const setVisible = vi.fn(async () => {});
    const setBackdrop = vi.fn();

    const controller = new BrowserVisibilityController({
      setBounds: vi.fn(async () => {}),
      setVisible,
      captureSnapshot: vi.fn(() => capture.promise),
      setBackdrop,
      decodeImage: vi.fn(async () => {}),
      waitForBackdropPaint: vi.fn(async () => {}),
      waitForRestorePaint: vi.fn(async () => {}),
    });

    controller.markOpened(rect);
    setBackdrop.mockClear();

    controller.sync({ mode: "occluded", rect, responsive: true });
    controller.sync({ mode: "live", rect, responsive: true });
    capture.resolve("data:image/jpeg;base64,STALE");
    await flushMicrotasks();

    expect(setVisible).not.toHaveBeenCalled();
    expect(setBackdrop).toHaveBeenCalledWith(null);
    expect(setBackdrop).not.toHaveBeenCalledWith(
      expect.objectContaining({ dataUrl: "data:image/jpeg;base64,STALE" }),
    );
  });

  it("进入 hidden 状态（切标签/收起面板/加载失败）时立刻清底图并隐藏原生视图", async () => {
    const setVisible = vi.fn(async () => {});
    const setBackdrop = vi.fn();
    const capture = deferred<string | null>();

    const controller = new BrowserVisibilityController({
      setBounds: vi.fn(async () => {}),
      setVisible,
      captureSnapshot: vi.fn(() => capture.promise),
      setBackdrop,
      decodeImage: vi.fn(async () => {}),
      waitForBackdropPaint: vi.fn(async () => {}),
      waitForRestorePaint: vi.fn(async () => {}),
    });

    controller.markOpened(rect);
    setBackdrop.mockClear();

    controller.sync({ mode: "occluded", rect, responsive: true });
    controller.sync({ mode: "hidden" });
    capture.resolve("data:image/jpeg;base64,LATE");
    await flushMicrotasks();

    expect(setVisible).toHaveBeenCalledTimes(1);
    expect(setVisible).toHaveBeenCalledWith(false);
    expect(setBackdrop).toHaveBeenLastCalledWith(null);
  });

  it("仅尺寸变化时只更新 bounds，不重复开关可见状态", async () => {
    const setBounds = vi.fn(async () => {});
    const setVisible = vi.fn(async () => {});

    const controller = new BrowserVisibilityController({
      setBounds,
      setVisible,
      captureSnapshot: vi.fn(async () => null),
      setBackdrop: vi.fn(),
    });

    controller.markOpened(rect);
    controller.sync({ mode: "live", rect, responsive: true });
    expect(setBounds).not.toHaveBeenCalled();

    const resized: BrowserRect = { x: 800, y: 100, width: 520, height: 700 };
    controller.sync({ mode: "live", rect: resized, responsive: true });
    controller.sync({ mode: "live", rect: resized, responsive: true });

    expect(setBounds).toHaveBeenCalledTimes(1);
    expect(setBounds).toHaveBeenCalledWith(resized);
    expect(setVisible).not.toHaveBeenCalled();
  });
});
