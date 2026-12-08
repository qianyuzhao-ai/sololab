import type { MenuItemConstructorOptions } from "electron";
import { describe, expect, it, vi } from "vitest";
import { buildAppMenuTemplate } from "../src/main/app-menu.ts";

function collectLabels(items: MenuItemConstructorOptions[]): string[] {
  const labels: string[] = [];
  for (const item of items) {
    if (typeof item.label === "string") labels.push(item.label);
    if (Array.isArray(item.submenu)) {
      labels.push(...collectLabels(item.submenu));
    }
  }
  return labels;
}

describe("buildAppMenuTemplate", () => {
  it("macOS 下生成完整的中文顶部菜单栏并保留原生角色与设置入口", () => {
    const onOpenSettings = vi.fn();
    const template = buildAppMenuTemplate({
      appName: "SoloLab",
      isMac: true,
      onOpenSettings,
    });

    expect(template.map((item) => item.label)).toEqual(["SoloLab", "文件", "编辑", "显示", "窗口"]);

    const labels = collectLabels(template);
    expect(labels).toContain("关于 SoloLab");
    expect(labels).toContain("设置…");
    expect(labels).toContain("退出 SoloLab");
    expect(labels).toContain("关闭窗口");
    expect(labels).toContain("粘贴并匹配样式");
    expect(labels).toContain("切换开发者工具");
    expect(labels).toContain("前置全部窗口");

    // 确认所有非应用名菜单项均不包含常见英文默认文案
    const nonAppLabels = labels.filter((label) => label !== "SoloLab");
    for (const english of ["File", "Edit", "View", "Window", "Help", "Quit", "Reload"]) {
      expect(nonAppLabels).not.toContain(english);
    }

    const appSubmenu = template[0]?.submenu;
    expect(Array.isArray(appSubmenu)).toBe(true);
    const settingsItem = Array.isArray(appSubmenu)
      ? appSubmenu.find((item) => item.label === "设置…")
      : undefined;
    expect(settingsItem?.click).toBeTypeOf("function");
    settingsItem?.click?.(undefined as never, undefined as never, undefined as never);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("英文模式下生成完整的英文顶部菜单栏并保留设置入口", () => {
    const onOpenSettings = vi.fn();
    const template = buildAppMenuTemplate({
      appName: "SoloLab",
      isMac: true,
      locale: "en",
      onOpenSettings,
    });

    expect(template.map((item) => item.label)).toEqual([
      "SoloLab",
      "File",
      "Edit",
      "View",
      "Window",
    ]);

    const labels = collectLabels(template);
    expect(labels).toContain("About SoloLab");
    expect(labels).toContain("Settings…");
    expect(labels).toContain("Quit SoloLab");
    expect(labels).toContain("Close Window");
    expect(labels).toContain("Paste and Match Style");
    expect(labels).toContain("Toggle Developer Tools");
    expect(labels).toContain("Bring All to Front");

    // 确认英文菜单不包含任何中文字符
    for (const label of labels) {
      expect(label).not.toMatch(/[\u4e00-\u9fff]/);
    }

    const appSubmenu = template[0]?.submenu;
    const settingsItem = Array.isArray(appSubmenu)
      ? appSubmenu.find((item) => item.label === "Settings…")
      : undefined;
    expect(settingsItem?.click).toBeTypeOf("function");
    settingsItem?.click?.(undefined as never, undefined as never, undefined as never);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});
