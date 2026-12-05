import { describe, expect, it } from "vitest";
import {
  AGENT_STDERR_LINES,
  AgentBridge,
  type AgentLaunch,
  MAX_AGENT_MESSAGE_BYTES,
} from "../src/main/agent-bridge.ts";

const shell =
  (script: string, env?: NodeJS.ProcessEnv): (() => Promise<AgentLaunch>) =>
  async () => ({
    bin: "/bin/sh",
    args: ["-c", script],
    env,
  });

function recorder() {
  const lines: string[] = [];
  const reasons: string[] = [];
  let wake = () => {};
  const changed = () =>
    new Promise<void>((resolve) => {
      wake = resolve;
    });
  const bridge = new AgentBridge({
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

describe("AgentBridge", () => {
  it("按行转发 NDJSON、自动注入 NO_PROXY、校验消息格式并只报一次退出", async () => {
    const { bridge, lines, reasons, until } = recorder();
    await bridge.start(
      shell(
        `printf 'NO_PROXY=%s\\n' "$NO_PROXY"
        while IFS= read -r line; do
          [ "$line" = quit ] && exit 12
          printf '%s\\n' "$line"
        done`,
        { ...process.env, NO_PROXY: "internal.local" },
      ),
    );
    await until(() => lines.length >= 1);
    expect(lines[0]).toBe("NO_PROXY=internal.local,127.0.0.1,localhost,::1");

    // 重复 start 不会二次启动
    await bridge.start(() => {
      throw new Error("不应重复启动");
    });

    await expect(bridge.send("a\nb")).rejects.toThrow("单行");
    await expect(bridge.send("字".repeat(MAX_AGENT_MESSAGE_BYTES / 3 + 1))).rejects.toThrow("8 MB");

    await bridge.send('{"jsonrpc":"2.0","id":1}');
    await until(() => lines.includes('{"jsonrpc":"2.0","id":1}'));

    await bridge.send("quit");
    await until(() => reasons.length === 1);
    expect(reasons[0]).toContain("退出码 12");
    await bridge.stop();
    expect(reasons).toHaveLength(1);
    await expect(bridge.send("after")).rejects.toThrow("没有运行");
  });

  it("stderr 环形缓冲只保留最近 500 行，shutdown 后禁止重启", async () => {
    const { bridge, lines, reasons, until } = recorder();
    await bridge.start(
      shell(`i=1
      while [ "$i" -le 505 ]; do printf '%s\\n' "$i" >&2; i=$((i + 1)); done
      printf 'ready\\n'
      sleep 60`),
    );
    await until(() => lines.includes("ready"));
    await bridge.shutdown();
    expect(reasons).toEqual(["ACP Agent 已停止"]);
    const stderr = bridge.stderr();
    expect(stderr).toHaveLength(AGENT_STDERR_LINES);
    expect(stderr[0]).toBe("6");
    expect(stderr.at(-1)).toBe("505");
    await expect(bridge.start(shell("true"))).rejects.toThrow("正在退出");
  });

  it("启动失败后状态回滚，可重新启动", async () => {
    const { bridge } = recorder();
    await expect(bridge.start(async () => ({ bin: "/不存在的命令", args: [] }))).rejects.toThrow(
      "无法启动 ACP Agent",
    );
    expect(bridge.running).toBe(false);
    await bridge.start(shell("sleep 60"));
    expect(bridge.running).toBe(true);
    await bridge.stop();
  });

  it("严格仅按 LF 分帧，不把 JSON 字符串内的 U+2028/U+2029 拆断", async () => {
    const { bridge, lines, until } = recorder();
    const payload = JSON.stringify({
      text: "第一段\u2028第二段\u2029结束",
    });
    await bridge.start(
      shell(
        `node -e 'process.stdout.write(${JSON.stringify(`${payload}\n`)}); setTimeout(() => process.exit(0), 50)'`,
      ),
    );
    await until(() => lines.length >= 1);
    expect(lines).toEqual([payload]);
    expect(JSON.parse(lines[0] ?? "")).toEqual({ text: "第一段\u2028第二段\u2029结束" });
    await bridge.stop();
  });

  it("shutdown 遇到忽略 SIGTERM 的子进程时快速 SIGKILL 收尾，不拖慢应用退出", async () => {
    const { bridge, lines, until } = recorder();
    await bridge.start(
      shell(`trap '' TERM
      printf 'ready\\n'
      sleep 60`),
    );
    await until(() => lines.includes("ready"));
    const startedAt = Date.now();
    await bridge.shutdown();
    const elapsedMs = Date.now() - startedAt;
    expect(bridge.running).toBe(false);
    expect(elapsedMs).toBeLessThan(2500);
  });
});
