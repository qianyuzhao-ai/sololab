import { describe, expect, it } from "vitest";
import { isDarkTheme, parsePreferences, shouldSendOnEnter } from "../src/lib/preferences.ts";

const enter = { key: "Enter", shiftKey: false, isComposing: false, keyCode: 13 };
describe("偏好设置", () => {
  it("损坏的存储恢复为默认值", () => {
    expect(parsePreferences("{")).toEqual({
      theme: "system",
      codingFollowUp: "queue",
      codingRestoreLastSession: true,
      codingDefaultPermission: "agent",
      codingDesktopNotifications: true,
      codingDesktopNotificationSound: true,
    });
  });
  it("只接受已知设置值", () => {
    expect(
      parsePreferences(
        '{"theme":"invalid","sendMode":"random","notifications":"yes","codingRestoreLastSession":"nope","codingDefaultPermission":"sudo","codingDesktopNotifications":"yes","codingDesktopNotificationSound":1}',
      ),
    ).toEqual({
      theme: "system",
      codingFollowUp: "queue",
      codingRestoreLastSession: true,
      codingDefaultPermission: "agent",
      codingDesktopNotifications: true,
      codingDesktopNotificationSound: true,
    });
  });
  it("恢复配色、后续消息、启动恢复、默认权限与桌面通知偏好，并忽略旧的快捷键和通知设置", () => {
    expect(
      parsePreferences(
        '{"theme":"dark","sendMode":"modifier-enter","notifications":false,"codingFollowUp":"steer","codingRestoreLastSession":false,"codingDefaultPermission":"auto","codingDesktopNotifications":false,"codingDesktopNotificationSound":false}',
      ),
    ).toEqual({
      theme: "dark",
      codingFollowUp: "steer",
      codingRestoreLastSession: false,
      codingDefaultPermission: "auto",
      codingDesktopNotifications: false,
      codingDesktopNotificationSound: false,
    });
  });
  it("深色：手动选深色，或者跟随系统且系统是深色", () => {
    expect(isDarkTheme("dark", false)).toBe(true);
    expect(isDarkTheme("light", true)).toBe(false);
    expect(isDarkTheme("system", true)).toBe(true);
    expect(isDarkTheme("system", false)).toBe(false);
  });
  it("中文选字和换行不发送", () => {
    expect(shouldSendOnEnter({ ...enter, isComposing: true })).toBe(false);
    expect(shouldSendOnEnter({ ...enter, shiftKey: true })).toBe(false);
  });
  it("Enter 发送", () => {
    expect(shouldSendOnEnter(enter)).toBe(true);
  });
  it("WebKit 结束组字后，确认候选词的回车不发送", () => {
    expect(shouldSendOnEnter({ ...enter, keyCode: 229 })).toBe(false);
  });
});
