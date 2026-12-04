import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { AppUpdater, type AutoUpdaterLike } from "../src/main/app-updater.ts";
import type { UpdateState } from "../src/shared/updater.ts";

class FakeAutoUpdater extends EventEmitter implements AutoUpdaterLike {
  autoDownload = false;
  autoInstallOnAppQuit = true;
  allowPrerelease = true;
  checkForUpdates = vi.fn<() => Promise<unknown>>(async () => undefined);
  quitAndInstall = vi.fn();
}

describe("AppUpdater 自动更新状态机", () => {
  it("disabled 模式下不加载更新器且 check 返回 disabled 状态", async () => {
    const loadUpdater = vi.fn(async () => new FakeAutoUpdater());
    const updater = new AppUpdater({
      enabled: false,
      currentVersion: "2.0.0",
      disabledReason: "开发模式不检查自动更新",
      loadUpdater,
      prepareForInstall: async () => {},
    });

    updater.start();
    const state = await updater.check();
    expect(state).toEqual({
      phase: "disabled",
      currentVersion: "2.0.0",
      message: "开发模式不检查自动更新",
    });
    expect(loadUpdater).not.toHaveBeenCalled();
    await expect(updater.quitAndInstall()).rejects.toThrow("还没有已下载完成的新版本");
    updater.stop();
  });

  it("完整生命周期：checking -> available -> downloading(去重) -> downloaded -> quitAndInstall", async () => {
    const fake = new FakeAutoUpdater();
    const events: string[] = [];
    const callOrder: string[] = [];

    fake.checkForUpdates.mockImplementation(async () => {
      fake.emit("checking-for-update");
      fake.emit("update-available", { version: "2.0.1", releaseDate: "2026-12-05T00:00:00Z" });
      fake.emit("download-progress", { percent: 12.2 });
      fake.emit("download-progress", { percent: 12.4 });
      fake.emit("download-progress", { percent: 88.6 });
      fake.emit("update-downloaded", { version: "2.0.1", releaseNotes: "修复若干问题" });
    });
    fake.quitAndInstall.mockImplementation(() => {
      callOrder.push("quitAndInstall");
    });

    const states: UpdateState[] = [];
    const updater = new AppUpdater({
      enabled: true,
      currentVersion: "2.0.0",
      loadUpdater: async () => fake,
      prepareForInstall: async () => {
        callOrder.push("prepareForInstall");
      },
    });
    updater.subscribe((state) => {
      states.push(state);
      events.push(state.phase === "downloading" ? `${state.phase}:${state.progress}` : state.phase);
    });

    await expect(updater.quitAndInstall()).rejects.toThrow("还没有已下载完成的新版本");

    const finalState = await updater.check();
    expect(fake.autoDownload).toBe(true);
    expect(fake.autoInstallOnAppQuit).toBe(false);
    expect(fake.allowPrerelease).toBe(false);
    expect(events).toEqual([
      "checking",
      "available",
      "downloading:12",
      "downloading:89",
      "downloaded",
    ]);
    expect(finalState).toMatchObject({
      phase: "downloaded",
      currentVersion: "2.0.0",
      availableVersion: "2.0.1",
      releaseNotes: "修复若干问题",
      progress: 100,
    });

    await updater.quitAndInstall();
    expect(callOrder).toEqual(["prepareForInstall", "quitAndInstall"]);
    expect(fake.quitAndInstall).toHaveBeenCalledWith(false, true);
    expect(states.length).toBe(5);
  });

  it("支持 not-available 与并发 check 去重", async () => {
    const fake = new FakeAutoUpdater();
    let markStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    let resolveCheck: (() => void) | undefined;
    fake.checkForUpdates.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveCheck = () => {
            fake.emit("update-not-available", { version: "2.0.0" });
            resolve();
          };
          markStarted?.();
        }),
    );

    const updater = new AppUpdater({
      enabled: true,
      currentVersion: "2.0.0",
      loadUpdater: async () => fake,
      prepareForInstall: async () => {},
    });

    const p1 = updater.check();
    const p2 = updater.check();
    expect(updater.getState().phase).toBe("checking");

    await started;
    resolveCheck?.();

    const [s1, s2] = await Promise.all([p1, p2]);
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(s1.phase).toBe("not-available");
    expect(s2.phase).toBe("not-available");
  });

  it("检查失败转入 error 状态并支持再次检查恢复", async () => {
    const fake = new FakeAutoUpdater();
    let shouldFail = true;
    fake.checkForUpdates.mockImplementation(async () => {
      if (shouldFail) {
        const err = new Error("net::ERR_CONNECTION_TIMED_OUT\ndetails");
        fake.emit("error", err);
        throw err;
      }
      fake.emit("update-not-available", { version: "2.0.0" });
    });

    const updater = new AppUpdater({
      enabled: true,
      currentVersion: "2.0.0",
      loadUpdater: async () => fake,
      prepareForInstall: async () => {},
    });

    const errState = await updater.check();
    expect(errState.phase).toBe("error");
    expect(errState.message).toBe("net::ERR_CONNECTION_TIMED_OUT");

    shouldFail = false;
    const recovered = await updater.check();
    expect(recovered.phase).toBe("not-available");
    expect(recovered.message).toBeUndefined();
  });
});
