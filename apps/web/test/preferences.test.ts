import { describe, expect, it } from "vitest";
import {
  codingContentWidthClass,
  getCodingFontSizeOption,
  isDarkTheme,
  notesContentWidthClass,
  parsePreferences,
  shouldSendOnEnter,
} from "../src/lib/preferences.ts";

const enter = { key: "Enter", shiftKey: false, isComposing: false, keyCode: 13 };
describe("偏好设置", () => {
  it("损坏的存储恢复为默认值", () => {
    expect(parsePreferences("{")).toEqual({
      theme: "system",
      locale: "system",
      scrollbarVisibility: "system",
      menuStyle: "system",
      codingFollowUp: "queue",
      codingRestoreLastSession: true,
      codingDefaultPermission: "agent",
      codingDesktopNotifications: true,
      codingDesktopNotificationSound: true,
      codingFontSize: "standard",
      codingContentWidth: "720",
      notesContentWidth: "720",
    });
  });
  it("只接受已知设置值", () => {
    expect(
      parsePreferences(
        '{"theme":"invalid","locale":"ja-JP","scrollbarVisibility":"always","menuStyle":"glass","sendMode":"random","notifications":"yes","codingRestoreLastSession":"nope","codingDefaultPermission":"sudo","codingDesktopNotifications":"yes","codingDesktopNotificationSound":1,"codingFontSize":"huge","codingContentWidth":"wide","notesContentWidth":123}',
      ),
    ).toEqual({
      theme: "system",
      locale: "system",
      scrollbarVisibility: "system",
      menuStyle: "system",
      codingFollowUp: "queue",
      codingRestoreLastSession: true,
      codingDefaultPermission: "agent",
      codingDesktopNotifications: true,
      codingDesktopNotificationSound: true,
      codingFontSize: "standard",
      codingContentWidth: "720",
      notesContentWidth: "720",
    });
  });
  it("恢复配色、语言、后续消息、启动恢复、默认权限、文字大小、内容宽度与桌面通知偏好，并忽略旧的快捷键和通知设置", () => {
    expect(
      parsePreferences(
        '{"theme":"dark","locale":"en","scrollbarVisibility":"hidden","menuStyle":"sololab","sendMode":"modifier-enter","notifications":false,"codingFollowUp":"steer","codingRestoreLastSession":false,"codingDefaultPermission":"auto","codingDesktopNotifications":false,"codingDesktopNotificationSound":false,"codingFontSize":"large","codingContentWidth":"1200","notesContentWidth":"full"}',
      ),
    ).toEqual({
      theme: "dark",
      locale: "en",
      scrollbarVisibility: "hidden",
      menuStyle: "sololab",
      codingFollowUp: "steer",
      codingRestoreLastSession: false,
      codingDefaultPermission: "auto",
      codingDesktopNotifications: false,
      codingDesktopNotificationSound: false,
      codingFontSize: "large",
      codingContentWidth: "1200",
      notesContentWidth: "full",
    });
  });
  it("按档位映射 Coding 文字大小像素值", () => {
    expect(getCodingFontSizeOption("compact")).toEqual({ value: "compact", px: 12, codePx: 11 });
    expect(getCodingFontSizeOption("standard")).toEqual({ value: "standard", px: 14, codePx: 13 });
    expect(getCodingFontSizeOption("large")).toEqual({ value: "large", px: 16, codePx: 14 });
  });
  it("按档位映射 Coding 与笔记内容宽度类名", () => {
    expect(codingContentWidthClass("720")).toBe("max-w-[792px]");
    expect(codingContentWidthClass("960")).toBe("max-w-[1032px]");
    expect(codingContentWidthClass("1200")).toBe("max-w-[1272px]");
    expect(codingContentWidthClass("full")).toBe("max-w-full");
    expect(notesContentWidthClass("720")).toBe("max-w-[844px]");
    expect(notesContentWidthClass("960")).toBe("max-w-[1084px]");
    expect(notesContentWidthClass("1200")).toBe("max-w-[1324px]");
    expect(notesContentWidthClass("full")).toBe("max-w-full");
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
