import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ScreenshotSettingsStore } from "../src/main/screenshot-settings.ts";
import {
  DEFAULT_SCREENSHOT_SHORTCUT,
  formatShortcutForDisplay,
  isValidScreenshotAccelerator,
} from "../src/shared/screenshot.ts";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("截屏快捷键与配置", () => {
  it("validates Electron accelerators accurately", () => {
    expect(isValidScreenshotAccelerator(DEFAULT_SCREENSHOT_SHORTCUT)).toBe(true);
    expect(isValidScreenshotAccelerator("CommandOrControl+Shift+S")).toBe(true);
    expect(isValidScreenshotAccelerator("Control+Alt+F12")).toBe(true);
    expect(isValidScreenshotAccelerator("Command+[")).toBe(true);

    expect(isValidScreenshotAccelerator("")).toBe(false);
    expect(isValidScreenshotAccelerator("A")).toBe(false);
    expect(isValidScreenshotAccelerator("Space")).toBe(false);
    expect(isValidScreenshotAccelerator("Command+Command+A")).toBe(false);
    expect(isValidScreenshotAccelerator("Foo+A")).toBe(false);
  });

  it("formats accelerators into macOS glyph arrays", () => {
    expect(formatShortcutForDisplay("Alt+Command+A")).toEqual(["⌥", "⌘", "A"]);
    expect(formatShortcutForDisplay("Command+Shift+Control+Space")).toEqual([
      "⌃",
      "⇧",
      "⌘",
      "Space",
    ]);
  });

  it("loads defaults, saves valid shortcut, preserves saveDir, and rejects invalid shortcut", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-shot-"));
    tempDirs.push(dir);
    const store = new ScreenshotSettingsStore(join(dir, "screenshot.json"));

    expect(await store.load()).toEqual({
      enabled: true,
      shortcut: DEFAULT_SCREENSHOT_SHORTCUT,
    });

    await store.updateSaveDir("/tmp/shots");
    const saved = await store.save({
      enabled: false,
      shortcut: "Command+Shift+4",
    });
    expect(saved).toEqual({
      enabled: false,
      shortcut: "Command+Shift+4",
      saveDir: "/tmp/shots",
    });

    await expect(store.save({ enabled: true, shortcut: "A" })).rejects.toThrow(
      "截屏快捷键格式不正确",
    );
  });
});
