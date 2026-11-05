import { StatusChip, type StatusTone } from "../components/status-chip.tsx";
import type { ConnectionStatus } from "../lib/agent-connection.ts";
import { useAgentConnection } from "../lib/use-agent-connection.ts";

/** 连接调试页：显示和某个 agent 的连接状态，以及最近收发的消息。 */
export function ConnectionPage({ agentId }: { agentId: string }) {
  const { status, log } = useAgentConnection(agentId);

  return (
    <section>
      <h1 className="mb-4 text-2xl font-semibold">连接调试</h1>
      <dl className="m-0 grid grid-cols-[88px_1fr] gap-x-3 gap-y-1.5">
        <dt className="text-muted-foreground">Agent</dt>
        <dd className="m-0">
          <code className="font-mono">{agentId}</code>
        </dd>
        <dt className="text-muted-foreground">状态</dt>
        <dd data-testid="status" data-kind={status.kind} className="m-0">
          <StatusChip tone={statusTone(status)}>{describe(status)}</StatusChip>
        </dd>
        <dt className="text-muted-foreground">往返延迟</dt>
        <dd data-testid="rtt" className="m-0 tabular-nums">
          {status.kind === "ready" && status.rttMs !== null ? `${status.rttMs} ms` : "—"}
        </dd>
      </dl>

      {status.kind === "upgrade_required" && (
        <p className="mt-4 rounded-md border border-primary bg-primary-soft px-3.5 py-2.5">
          当前版本太旧，服务端已不再支持。请刷新页面或更新应用。
        </p>
      )}

      <h2 className="mt-6 mb-2 text-lg font-semibold">最近的消息</h2>
      <ol
        data-testid="log"
        className="m-0 max-h-[360px] list-none overflow-auto rounded-md border border-border bg-muted p-0 text-sm"
      >
        {log
          .slice()
          .reverse()
          .map((entry) => (
            <li
              key={`${entry.at}-${entry.direction}-${entry.text}`}
              className="grid grid-cols-[72px_16px_1fr] gap-2 border-b border-border px-3 py-1.5 last:border-b-0"
            >
              <time className="text-muted-foreground tabular-nums">
                {new Date(entry.at).toLocaleTimeString("zh-CN", { hour12: false })}
              </time>
              <span className="text-muted-foreground">{arrow(entry.direction)}</span>
              <code className="font-mono break-all">{entry.text}</code>
            </li>
          ))}
      </ol>
    </section>
  );
}

/** 连接状态对应的标签语气。 */
function statusTone(status: ConnectionStatus): StatusTone {
  switch (status.kind) {
    case "ready":
      return "done";
    case "connecting":
    case "handshaking":
      return "running";
    case "disconnected":
      return "waiting";
    case "upgrade_required":
      return "failed";
    case "idle":
      return "neutral";
  }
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
