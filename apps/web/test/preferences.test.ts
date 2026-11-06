import { describe, expect, it } from "vitest";
import { parsePreferences, shouldSendOnEnter } from "../src/lib/preferences.ts";

const enter = { key: "Enter", shiftKey: false, metaKey: false, ctrlKey: false, isComposing: false };
describe("偏好设置", () => {
  it("损坏的存储恢复为跟随系统，不开启通知", () => {
    expect(parsePreferences("{")).toEqual({
      theme: "system",
      sendMode: "enter",
      notifications: false,
    });
  });
  it("只接受已知设置值", () => {
    expect(
      parsePreferences('{"theme":"invalid","sendMode":"random","notifications":"yes"}'),
    ).toEqual({ theme: "system", sendMode: "enter", notifications: false });
  });
  it("恢复手动选择的配色和发送方式", () => {
    expect(
      parsePreferences('{"theme":"dark","sendMode":"modifier-enter","notifications":true}'),
    ).toEqual({ theme: "dark", sendMode: "modifier-enter", notifications: true });
  });
  it("中文选字和换行不发送", () => {
    expect(shouldSendOnEnter("enter", { ...enter, isComposing: true })).toBe(false);
    expect(shouldSendOnEnter("enter", { ...enter, shiftKey: true })).toBe(false);
  });
  it("修饰键发送模式下 Enter 换行，Cmd/Ctrl Enter 发送", () => {
    expect(shouldSendOnEnter("modifier-enter", enter)).toBe(false);
    expect(shouldSendOnEnter("modifier-enter", { ...enter, metaKey: true })).toBe(true);
    expect(shouldSendOnEnter("modifier-enter", { ...enter, ctrlKey: true })).toBe(true);
    expect(shouldSendOnEnter("enter", enter)).toBe(true);
  });
});
