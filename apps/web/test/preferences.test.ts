import { describe, expect, it } from "vitest";
import { parsePreferences, shouldSendOnEnter } from "../src/lib/preferences.ts";

const enter = { key: "Enter", shiftKey: false, isComposing: false, keyCode: 13 };
describe("偏好设置", () => {
  it("损坏的存储恢复为跟随系统，不开启通知", () => {
    expect(parsePreferences("{")).toEqual({
      theme: "system",
      notifications: false,
      codingFollowUp: "steer",
    });
  });
  it("只接受已知设置值", () => {
    expect(
      parsePreferences('{"theme":"invalid","sendMode":"random","notifications":"yes"}'),
    ).toEqual({
      theme: "system",
      notifications: false,
      codingFollowUp: "steer",
    });
  });
  it("恢复配色与后续消息偏好，并忽略旧的快捷键设置", () => {
    expect(
      parsePreferences(
        '{"theme":"dark","sendMode":"modifier-enter","notifications":true,"codingFollowUp":"queue"}',
      ),
    ).toEqual({
      theme: "dark",
      notifications: true,
      codingFollowUp: "queue",
    });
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
