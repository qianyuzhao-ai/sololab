import { describe, expect, it } from "vitest";
import { authOptions, OTP_ALLOWED_ATTEMPTS, OTP_EXPIRES_IN, OTP_LENGTH } from "../src/auth.ts";
import { readLastOtp, sendOtpToLog } from "../src/dev-otp.ts";
import { AGENT_ID_PATTERN, agentObjectName } from "../src/names.ts";

describe("登录配置", () => {
  it("验证码：6 位、10 分钟、最多 5 次，跟设计稿对得上", () => {
    expect([OTP_LENGTH, OTP_EXPIRES_IN, OTP_ALLOWED_ATTEMPTS]).toEqual([6, 600, 5]);
  });

  it("接口挂在 /api/auth 下，限流记录存数据库", () => {
    const options = authOptions({
      database: undefined,
      secret: "x".repeat(32),
      baseURL: "http://localhost:5173",
      trustedOrigins: [],
      sendOtp: async () => {},
    });
    expect(options.basePath).toBe("/api/auth");
    expect(options.rateLimit).toEqual({ enabled: true, storage: "database" });
    expect(options.plugins.map((p) => p.id)).toEqual(["email-otp", "bearer"]);
  });
});

describe("本地验证码", () => {
  it("记住最近一次，邮箱不分大小写", async () => {
    await sendOtpToLog("Me@Example.com", "123456");
    await sendOtpToLog("me@example.com", "654321");
    expect(readLastOtp("ME@example.com")).toBe("654321");
    expect(readLastOtp("other@example.com")).toBeUndefined();
  });
});

describe("AgentDO 名字", () => {
  it("由用户 id 和 agent id 拼成，不同用户同一个 agent id 不会撞", () => {
    expect(agentObjectName("u1", "main")).not.toBe(agentObjectName("u2", "main"));
  });

  it("agent id 里不能带冒号，没法伪造别人的前缀", () => {
    expect(AGENT_ID_PATTERN.test("u2:main")).toBe(false);
    expect(AGENT_ID_PATTERN.test("main-agent_1")).toBe(true);
  });
});
