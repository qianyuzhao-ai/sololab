import { afterEach, describe, expect, it } from "vitest";
import { __setDesktopForTest, authHeaders, getToken, setToken } from "../src/lib/platform.ts";

afterEach(() => __setDesktopForTest(null));

describe("Mac App 的会话 token", () => {
  it("网页版不读钥匙串，不加登录头", async () => {
    expect(await getToken()).toBeNull();
    expect(await authHeaders()).toEqual({});
  });

  it("启动时好几个请求同时要 token，钥匙串只读一次", async () => {
    const calls: string[] = [];
    __setDesktopForTest(async <T>(command: string) => {
      calls.push(command);
      return "tok" as T;
    });
    const all = await Promise.all([getToken(), getToken(), authHeaders()]);
    expect(all).toEqual(["tok", "tok", { authorization: "Bearer tok" }]);
    expect(calls).toEqual(["auth_token_get"]);
  });

  it("读钥匙串失败（比如用户拒绝）当没登录，不卡住", async () => {
    __setDesktopForTest(async () => {
      throw new Error("denied");
    });
    expect(await getToken()).toBeNull();
  });

  it("登录后存进钥匙串并直接用新的；退出后清掉", async () => {
    const calls: [string, unknown][] = [];
    __setDesktopForTest(async <T>(command: string, args?: unknown) => {
      calls.push([command, args]);
      return null as T;
    });
    await setToken("new");
    expect(await getToken()).toBe("new");
    await setToken(null);
    expect(await getToken()).toBeNull();
    expect(calls).toEqual([
      ["auth_token_set", { token: "new" }],
      ["auth_token_clear", undefined],
    ]);
  });
});
