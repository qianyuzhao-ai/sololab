import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import {
  DesktopNotificationManager,
  type NativeNotificationLike,
} from "../src/main/notifications.ts";

class FakeNativeNotification extends EventEmitter implements NativeNotificationLike {
  readonly options: { title: string; subtitle?: string; body: string; silent: boolean };
  shown = false;
  closed = false;

  constructor(options: { title: string; subtitle?: string; body: string; silent: boolean }) {
    super();
    this.options = options;
  }

  show(): void {
    this.shown = true;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    // 模拟 macOS 同步发出 close 事件，验证管理器替换同 tag 通知时不会误删新实例。
    this.emit("close");
  }
}

describe("DesktopNotificationManager", () => {
  it("系统不支持通知时返回 unsupported 且不创建通知实例", () => {
    const createNotification = vi.fn((options) => new FakeNativeNotification(options));
    const manager = new DesktopNotificationManager({
      isSupported: () => false,
      createNotification,
      isMainWindowForeground: () => false,
      onActivate: () => {},
    });

    const result = manager.show({
      kind: "completed",
      title: "Agent 已完成任务",
      body: "搞定了",
    });

    expect(result).toEqual({ shown: false, reason: "unsupported" });
    expect(createNotification).not.toHaveBeenCalled();
  });

  it("窗口在前台且正停留在目标对话时不打扰，切到后台或不在当前对话时正常弹通知", () => {
    let foreground = true;
    const created: FakeNativeNotification[] = [];
    const manager = new DesktopNotificationManager({
      isSupported: () => true,
      createNotification: (options) => {
        const instance = new FakeNativeNotification(options);
        created.push(instance);
        return instance;
      },
      isMainWindowForeground: () => foreground,
      onActivate: () => {},
    });

    // 用户就在这个对话框里，跳过通知。
    expect(
      manager.show({
        kind: "completed",
        title: "Agent 已完成任务",
        body: "回复内容",
        sessionId: "s1",
        isSessionActiveInUi: true,
      }),
    ).toEqual({ shown: false, reason: "focused" });
    expect(created).toHaveLength(0);

    // 窗口切到别的 App（或最小化/隐藏）：哪怕之前在看该对话，也应该发通知。
    foreground = false;
    expect(
      manager.show({
        kind: "completed",
        title: "Agent 已完成任务",
        body: "回复内容",
        sessionId: "s1",
        isSessionActiveInUi: true,
      }),
    ).toEqual({ shown: true });
    expect(created).toHaveLength(1);
    expect(created[0]?.shown).toBe(true);

    // 窗口回到前台，但用户停在其他对话或别的模块（笔记/画布/设置）：也要发通知。
    foreground = true;
    expect(
      manager.show({
        kind: "permission",
        title: "需要允许运行命令",
        body: "pnpm test",
        sessionId: "s2",
        isSessionActiveInUi: false,
      }),
    ).toEqual({ shown: true });
    expect(created).toHaveLength(2);

    // force=true（测试通知）无视焦点抑制。
    expect(
      manager.show({
        kind: "test",
        title: "测试通知",
        body: "测试内容",
        isSessionActiveInUi: true,
        force: true,
      }),
    ).toEqual({ shown: true });
    expect(created).toHaveLength(3);
  });

  it("oncePerTag 去重生效，且同 tag 新通知会关掉旧通知并不误删新通知", () => {
    const created: FakeNativeNotification[] = [];
    const manager = new DesktopNotificationManager({
      isSupported: () => true,
      createNotification: (options) => {
        const instance = new FakeNativeNotification(options);
        created.push(instance);
        return instance;
      },
      isMainWindowForeground: () => false,
      onActivate: () => {},
    });

    expect(
      manager.show({
        kind: "permission",
        tag: "perm:1",
        title: "需要权限",
        body: "git status",
        sessionId: "s1",
        oncePerTag: true,
      }),
    ).toEqual({ shown: true });
    expect(
      manager.show({
        kind: "permission",
        tag: "perm:1",
        title: "需要权限",
        body: "git status",
        sessionId: "s1",
        oncePerTag: true,
      }),
    ).toEqual({ shown: false, reason: "duplicate" });
    expect(created).toHaveLength(1);

    // 同 tag（无 oncePerTag）替换：旧通知关闭，新通知保持活跃并能按 sessionId 关掉。
    expect(
      manager.show({
        kind: "completed",
        tag: "session:s1",
        title: "第一次完成",
        body: "第一段",
        sessionId: "s1",
      }),
    ).toEqual({ shown: true });
    expect(
      manager.show({
        kind: "decision",
        tag: "session:s1",
        title: "需要你的决策",
        body: "第二段",
        sessionId: "s1",
      }),
    ).toEqual({ shown: true });

    expect(created[1]?.closed).toBe(true);
    expect(created[2]?.closed).toBe(false);

    manager.dismiss({ sessionId: "s1" });
    expect(created[0]?.closed).toBe(true);
    expect(created[2]?.closed).toBe(true);
  });

  it("点击通知触发 onActivate 并支持 dismiss tag、closeAll 与超长文案截断清洗", () => {
    const created: FakeNativeNotification[] = [];
    const activated: Array<{ tag?: string; sessionId?: string }> = [];
    const manager = new DesktopNotificationManager({
      isSupported: () => true,
      createNotification: (options) => {
        const instance = new FakeNativeNotification(options);
        created.push(instance);
        return instance;
      },
      isMainWindowForeground: () => false,
      onActivate: (event) => activated.push(event),
    });

    const longBody = `${"a".repeat(250)}\n\n换行`;
    manager.show({
      kind: "completed",
      tag: "session:s9",
      title: `  ${"标题".repeat(50)}  `,
      subtitle: "   会话名称\n副标题   ",
      body: longBody,
      sessionId: "s9",
      silent: true,
    });

    const first = created[0];
    expect(first?.options.title.length).toBeLessThanOrEqual(80);
    expect(first?.options.title.endsWith("…")).toBe(true);
    expect(first?.options.subtitle).toBe("会话名称 副标题");
    expect(first?.options.body.length).toBeLessThanOrEqual(200);
    expect(first?.options.body.endsWith("…")).toBe(true);
    expect(first?.options.silent).toBe(true);

    first?.emit("click");
    expect(activated).toEqual([{ tag: "session:s9", sessionId: "s9" }]);

    // 已经因点击释放，后续 dismiss 不应报错也不会再次 close。
    manager.dismiss({ tag: "session:s9" });
    expect(first?.closed).toBe(false);

    manager.show({
      kind: "completed",
      tag: "session:s10",
      title: "完成",
      body: "内容",
      sessionId: "s10",
    });
    manager.show({
      kind: "failed",
      tag: "session:s11",
      title: "出错",
      body: "错误",
      sessionId: "s11",
    });
    expect(created).toHaveLength(3);
    manager.closeAll();
    expect(created[1]?.closed).toBe(true);
    expect(created[2]?.closed).toBe(true);
  });
});
