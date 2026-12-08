import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BrowserFocusGuard,
  type FocusableWebContents,
  type HostWindowLike,
} from "../src/main/browser-focus-guard.ts";

class FakeWebContents extends EventEmitter implements FocusableWebContents {
  destroyed = false;
  focused = false;
  devToolsFocused = false;
  focusCalls = 0;
  onFocusSwitch?: () => void;

  isDestroyed(): boolean {
    return this.destroyed;
  }

  isFocused(): boolean {
    return this.focused;
  }

  isDevToolsFocused(): boolean {
    return this.devToolsFocused;
  }

  focus(): void {
    this.focusCalls += 1;
    if (this.focused) return;
    this.onFocusSwitch?.();
    this.focused = true;
    this.emit("focus");
  }

  blur(): void {
    if (!this.focused) return;
    this.focused = false;
    this.emit("blur");
  }
}

function createHarness() {
  const mainContents = new FakeWebContents();
  const tabContents = new FakeWebContents();
  let windowFocused = true;

  mainContents.onFocusSwitch = () => {
    tabContents.blur();
  };
  tabContents.onFocusSwitch = () => {
    mainContents.blur();
  };

  const window: HostWindowLike = {
    isDestroyed: () => false,
    isFocused: () => windowFocused,
    webContents: mainContents,
  };

  const guard = new BrowserFocusGuard(() => window);
  const disposeTab = guard.trackTab("tab-1", tabContents);

  return {
    mainContents,
    tabContents,
    guard,
    disposeTab,
    setWindowFocused: (focused: boolean) => {
      windowFocused = focused;
      if (!focused) {
        mainContents.blur();
        tabContents.blur();
      }
    },
  };
}

describe("内置浏览器焦点守卫", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("主窗口打字时浏览器刷新或 autofocus 抢焦点，会在下一 tick 自动还给主窗口", () => {
    vi.useFakeTimers();
    const { mainContents, tabContents, guard } = createHarness();
    mainContents.focus();
    expect(mainContents.isFocused()).toBe(true);

    // 模拟 Agent 刷新后 Chromium 把焦点拉到右侧浏览器
    expect(guard.captureMainFocus()).toBe(true);
    tabContents.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
    tabContents.focus();
    expect(mainContents.isFocused()).toBe(false);
    expect(tabContents.isFocused()).toBe(true);

    vi.runAllTimers();
    expect(mainContents.isFocused()).toBe(true);
    expect(tabContents.isFocused()).toBe(false);
    guard.dispose();
  });

  it("开发服务热重载（HMR）在页面加载完成后抢焦点时，同样归还主窗口", () => {
    vi.useFakeTimers();
    const { mainContents, tabContents, guard } = createHarness();
    mainContents.focus();

    // 没有调用过 captureMainFocus，而是网页自己触发刷新后在 dom-ready 抢焦点
    tabContents.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
    tabContents.emit("dom-ready");
    mainContents.blur();
    tabContents.focused = true;
    tabContents.emit("did-finish-load");

    vi.runAllTimers();
    expect(mainContents.isFocused()).toBe(true);
    guard.dispose();
  });

  it("用户亲手点击浏览器时（即便 focus 先于 mouseDown 到达），不会把焦点抢回主窗口", () => {
    vi.useFakeTimers();
    const { mainContents, tabContents, guard } = createHarness();
    mainContents.focus();

    // 模拟 macOS AppKit 在同一原生事件栈里先触发 focus，紧接着发出 mouseDown
    tabContents.focus();
    tabContents.emit("input-event", {}, { type: "mouseDown" });

    vi.runAllTimers();
    expect(tabContents.isFocused()).toBe(true);
    expect(mainContents.isFocused()).toBe(false);

    // 焦点已归用户操作的浏览器，后续页面内跳转也不会抢回主窗口
    tabContents.emit("did-finish-load");
    vi.runAllTimers();
    expect(tabContents.isFocused()).toBe(true);

    // 用户再点回主窗口后，保护重新生效
    mainContents.focus();
    tabContents.focus();
    vi.runAllTimers();
    expect(mainContents.isFocused()).toBe(true);
    guard.dispose();
  });

  it("Agent 执行合成点击/输入（含嵌套调用）后立刻归还主窗口焦点，不把合成 mouseDown 当成用户点击", async () => {
    vi.useFakeTimers();
    const { mainContents, tabContents, guard } = createHarness();
    mainContents.focus();

    await guard.runWithSyntheticFocus("tab-1", true, async () => {
      expect(tabContents.isFocused()).toBe(true);
      tabContents.emit("input-event", {}, { type: "mouseDown" });
      await guard.runWithSyntheticFocus("tab-1", true, async () => {
        expect(tabContents.isFocused()).toBe(true);
      });
    });

    expect(mainContents.isFocused()).toBe(true);
    vi.runAllTimers();
    expect(mainContents.isFocused()).toBe(true);

    // 之后再次刷新依然保持保护（说明合成 mouseDown 没把焦点归属改成浏览器）
    tabContents.focus();
    vi.runAllTimers();
    expect(mainContents.isFocused()).toBe(true);
    guard.dispose();
  });

  it("切到别的 App 或打开 DevTools 或点击系统菜单时，不会误抢焦点", () => {
    vi.useFakeTimers();
    const { mainContents, tabContents, guard, setWindowFocused } = createHarness();
    mainContents.focus();

    // 场景 1：切去别的 App
    setWindowFocused(false);
    tabContents.emit("did-finish-load");
    vi.runAllTimers();
    expect(mainContents.isFocused()).toBe(false);

    // 场景 2：回到主窗口，但焦点进了系统菜单栏（非浏览器获得焦点）
    setWindowFocused(true);
    mainContents.focus();
    mainContents.blur();
    vi.runAllTimers();
    expect(mainContents.isFocused()).toBe(false);

    // 场景 3：焦点在 DevTools 里
    mainContents.focus();
    mainContents.blur();
    mainContents.devToolsFocused = true;
    tabContents.emit("did-finish-load");
    vi.runAllTimers();
    expect(mainContents.isFocused()).toBe(false);
    guard.dispose();
  });
});
