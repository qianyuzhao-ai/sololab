import { describe, expect, it } from "vitest";
import {
  isEmail,
  normalizeCode,
  otpErrorStatus,
  safeRedirect,
  secondsUntil,
  sendErrorMessage,
} from "../src/lib/login-flow.ts";

describe("发验证码失败", () => {
  it("限流和其他错误分开说", () => {
    expect(sendErrorMessage(429)).toContain("等一分钟");
    expect(sendErrorMessage(500)).toContain("稍后再试");
  });
});

describe("验证码错误", () => {
  it("服务端错误码对应到页面状态", () => {
    expect(otpErrorStatus("INVALID_OTP")).toBe("error");
    expect(otpErrorStatus("OTP_EXPIRED")).toBe("expired");
    expect(otpErrorStatus("TOO_MANY_ATTEMPTS")).toBe("locked");
  });

  it("认不出的错误按验证码不对处理", () => {
    expect(otpErrorStatus(undefined)).toBe("error");
    expect(otpErrorStatus("SOMETHING_NEW")).toBe("error");
  });
});

describe("验证码输入", () => {
  it("只留数字，最多 6 位", () => {
    expect(normalizeCode("482 916")).toBe("482916");
    expect(normalizeCode("48a2-91")).toBe("48291");
    expect(normalizeCode("1234567890")).toBe("123456");
  });
});

describe("重发倒计时", () => {
  it("向上取整，到点以后是 0", () => {
    expect(secondsUntil(10_000, 0)).toBe(10);
    expect(secondsUntil(10_000, 9_001)).toBe(1);
    expect(secondsUntil(10_000, 12_000)).toBe(0);
  });
});

describe("邮箱格式", () => {
  it("粗略检查", () => {
    expect(isEmail("you@example.com")).toBe(true);
    expect(isEmail(" you@example.com ")).toBe(true);
    expect(isEmail("you@example")).toBe(false);
    expect(isEmail("you example.com")).toBe(false);
  });
});

describe("登录后跳转", () => {
  it("站内路径照常跳", () => {
    expect(safeRedirect("/agents/main")).toBe("/agents/main");
  });

  it("外部网址、协议相对地址、不是字符串，都回首页", () => {
    expect(safeRedirect("https://evil.example")).toBe("/");
    expect(safeRedirect("//evil.example")).toBe("/");
    expect(safeRedirect("/\\evil.example")).toBe("/");
    expect(safeRedirect(undefined)).toBe("/");
  });

  it("不会跳回登录页自己", () => {
    expect(safeRedirect("/login/verify")).toBe("/");
  });
});
