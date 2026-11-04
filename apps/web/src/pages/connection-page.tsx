import type { ConnectionStatus } from "../lib/agent-connection.ts";
import { useAgentConnection } from "../lib/use-agent-connection.ts";

/** 连接调试页：显示和某个 agent 的连接状态，以及最近收发的消息。 */
export function ConnectionPage({ agentId }: { agentId: string }) {
  const { status, log } = useAgentConnection(agentId);

  return (
    <section className="panel">
      <h1>连接调试</h1>
      <dl className="facts">
        <dt>Agent</dt>
        <dd>
          <code>{agentId}</code>
        </dd>
        <dt>状态</dt>
        <dd data-testid="status" data-kind={status.kind}>
          {describe(status)}
        </dd>
        <dt>往返延迟</dt>
        <dd data-testid="rtt">
          {status.kind === "ready" && status.rttMs !== null ? `${status.rttMs} ms` : "—"}
        </dd>
      </dl>

      {status.kind === "upgrade_required" && (
        <p className="notice">当前版本太旧，服务端已不再支持。请刷新页面或更新应用。</p>
      )}

      <h2>最近的消息</h2>
      <ol className="log" data-testid="log">
        {log
          .slice()
          .reverse()
          .map((entry) => (
            <li key={`${entry.at}-${entry.direction}-${entry.text}`} data-dir={entry.direction}>
              <time>{new Date(entry.at).toLocaleTimeString("zh-CN", { hour12: false })}</time>
              <span className="dir">{arrow(entry.direction)}</span>
              <code>{entry.text}</code>
            </li>
          ))}
      </ol>
    </section>
  );
}

function describe(status: ConnectionStatus): string {
  switch (status.kind) {
    case "idle":
      return "未连接";
    case "connecting":
      return status.attempt > 1 ? `正在重连（第 ${status.attempt} 次）` : "正在连接";
    case "handshaking":
      return "正在握手";
    case "ready":
      return `已连接 · 协议 v${status.protocol}`;
    case "upgrade_required":
      return `需要更新（最低协议 v${status.minProtocol}）`;
    case "disconnected":
      return `已断开，${Math.round(status.retryInMs / 1000)} 秒后重连`;
  }
}

function arrow(direction: "in" | "out" | "info"): string {
  return direction === "in" ? "↓" : direction === "out" ? "↑" : "·";
}
