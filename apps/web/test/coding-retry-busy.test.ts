import { CodexDisconnectedError, CodexError } from "@sololab/codex-protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { retryCodexBusy } from "../src/lib/coding/retry-busy.ts";

describe("Coding 服务忙重试", () => {
  afterEach(() => vi.useRealTimers());

  it("只在明确的服务忙响应后退避，最多重试两次", async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockRejectedValue(new CodexError(-32001, "busy"));
    const result = expect(retryCodexBusy(request)).rejects.toMatchObject({ code: -32001 });
    await vi.advanceTimersByTimeAsync(249);
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(500);
    await result;
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("断线时只发送一次请求", async () => {
    const request = vi.fn().mockRejectedValue(new CodexDisconnectedError("closed"));
    await expect(retryCodexBusy(request)).rejects.toBeInstanceOf(CodexDisconnectedError);
    expect(request).toHaveBeenCalledTimes(1);
  });
});
