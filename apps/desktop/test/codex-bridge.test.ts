import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CodexBridge,
  type Launch,
  MAX_MESSAGE_BYTES,
  STDERR_LINES,
} from "../src/main/codex-bridge.ts";
import { verify } from "../src/main/codex-runtime.ts";

/** 用 sh 假装 app-server。 */
const shell =
  (script: string): (() => Promise<Launch>) =>
  async () => ({
    bin: "/bin/sh",
    args: ["-c", script],
  });

function recorder() {
  const lines: string[] = [];
  const reasons: string[] = [];
  let wake = () => {};
  const changed = () =>
    new Promise<void>((resolve) => {
      wake = resolve;
    });
  const bridge = new CodexBridge({
    onMessage: (line) => {
      lines.push(line);
      wake();
    },
    onClose: (reason) => {
      reasons.push(reason);
      wake();
    },
  });
  async function until(check: () => boolean) {
    while (!check()) await Promise.race([changed(), new Promise((r) => setTimeout(r, 50))]);
  }
  return { bridge, lines, reasons, until };
}

describe("CodexBridge", () => {
  it("按行转发，退出只报一次", async () => {
    const { bridge, lines, reasons, until } = recorder();
    await bridge.start(
      shell(`while IFS= read -r line; do
        [ "$line" = quit ] && exit 17
        printf '%s\\n' "$line"
      done`),
    );
    // 已经在跑，再 start 不应该再拉起一次。
    await bridge.start(() => {
      throw new Error("重复启动不应执行命令");
    });

    await expect(bridge.send("a\nb")).rejects.toThrow("单行");
    await expect(bridge.send("字".repeat(MAX_MESSAGE_BYTES / 3 + 1))).rejects.toThrow("8 MB");

    for (const line of ['{"id":1}', '{"text":"中文\\n第二行"}']) {
      await bridge.send(line);
      await until(() => lines.includes(line));
    }
    await bridge.send("quit");
    await until(() => reasons.length === 1);
    expect(reasons[0]).toContain("退出码 17");
    await bridge.stop();
    expect(reasons).toHaveLength(1);
    await expect(bridge.send("after exit")).rejects.toThrow("没有运行");
  });

  it("stderr 只留最近 500 行；shutdown 以后不能再启动", async () => {
    const { bridge, lines, reasons, until } = recorder();
    await bridge.start(
      shell(`i=1
      while [ "$i" -le 503 ]; do printf '%s\\n' "$i" >&2; i=$((i + 1)); done
      printf 'ready\\n'
      sleep 60`),
    );
    await until(() => lines.includes("ready"));
    await bridge.shutdown();
    expect(reasons).toEqual(["Codex 已停止"]);
    const stderr = bridge.stderr();
    expect(stderr).toHaveLength(STDERR_LINES);
    expect(stderr[0]).toBe("4");
    expect(stderr.at(-1)).toBe("503");
    await expect(bridge.start(shell("true"))).rejects.toThrow("正在退出");
  });

  it("启动失败时报错，之后还能重新启动", async () => {
    const { bridge } = recorder();
    await expect(bridge.start(async () => ({ bin: "/没有这个程序", args: [] }))).rejects.toThrow(
      "无法启动 Codex",
    );
    expect(bridge.running).toBe(false);
    await bridge.start(shell("sleep 60"));
    expect(bridge.running).toBe(true);
    await bridge.stop();
  });
});

describe("Codex 下载包校验", () => {
  it("内容被改过就拒绝", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-verify-"));
    const archive = join(dir, "codex.tgz");
    writeFileSync(archive, "trusted contents");
    const integrity = `sha512-${createHash("sha512").update("trusted contents").digest("base64")}`;
    await expect(verify(archive, integrity)).resolves.toBeUndefined();
    writeFileSync(archive, "trusted contentsunexpected bytes");
    await expect(verify(archive, integrity)).rejects.toThrow("校验失败");
  });
});
