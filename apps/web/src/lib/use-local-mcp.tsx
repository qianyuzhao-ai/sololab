import type { LocalCall } from "@sololab/protocol";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { LocalMcpConfirm } from "../components/local-mcp-confirm.tsx";
import type { AgentConnection } from "./agent-connection.ts";
import { localMcp, mcpErrorText } from "./local-mcp.ts";
import { isDesktop } from "./platform.ts";

const LocalMcpContext = createContext({ owner: "", publish: async () => {}, error: "" });
export const useLocalMcp = () => useContext(LocalMcpContext);

export function LocalMcpProvider({
  owner,
  connection,
  children,
}: {
  owner: string;
  connection: AgentConnection;
  children: ReactNode;
}) {
  const [pending, setPending] = useState<LocalCall[]>([]);
  const [error, setError] = useState("");
  const refresh = useRef<() => Promise<void>>(async () => {});
  const respond = useRef<(call: LocalCall, accepted: boolean) => void>(() => {});

  useEffect(() => {
    if (!isDesktop) return;
    const active = new Map<string, { running: boolean }>();
    let epoch = 0;
    let registered = false;
    let chain = Promise.resolve();
    let disposed = false;
    function publish() {
      const current = epoch;
      chain = chain
        .catch(() => {})
        .then(async () => {
          if (disposed || current !== epoch || connection.getSnapshot().status.kind !== "ready")
            return;
          if (!registered) {
            const device = await localMcp.device();
            if (disposed || current !== epoch) return;
            registered = connection.sendEvent({ type: "device.hello", ...device });
            if (!registered) return;
          }
          const configs = await localMcp.list(owner);
          if (disposed || current !== epoch) return;
          const servers = configs.map(({ confirmations: _local, ...server }) => server);
          if (!connection.sendEvent({ type: "device.tools", servers })) return;
          setError("");
        })
        .catch((failure) => {
          if (!disposed && current === epoch) setError(mcpErrorText(failure));
        });
      return chain;
    }

    function cancel(callId: string) {
      const entry = active.get(callId);
      active.delete(callId);
      if (entry?.running) void localMcp.cancel(owner, callId).catch(() => {});
    }

    function disconnect() {
      epoch++;
      registered = false;
      for (const id of active.keys()) cancel(id);
      setPending([]);
    }

    async function execute(call: LocalCall, approved: boolean) {
      const entry = active.get(call.callId);
      if (!entry || entry.running || connection.getSnapshot().status.kind !== "ready") return;
      entry.running = true;
      try {
        const result = await localMcp.call(owner, call, approved);
        if (active.get(call.callId) === entry)
          connection.sendEvent({ type: "local.result", callId: call.callId, result });
      } catch (failure) {
        if (active.get(call.callId) === entry)
          connection.sendEvent({
            type: "local.result",
            callId: call.callId,
            error: mcpErrorText(failure),
          });
      } finally {
        if (active.get(call.callId) === entry) active.delete(call.callId);
      }
    }

    const offEvent = connection.onEvent((event) => {
      if (event.type === "local.cancel") {
        cancel(event.callId);
        setPending((calls) => calls.filter((call) => call.callId !== event.callId));
      } else if (event.type === "local.call" && !active.has(event.callId)) {
        const entry = { running: false };
        active.set(event.callId, entry);
        void localMcp
          .list(owner)
          .then((configs) => {
            if (active.get(event.callId) !== entry) return;
            const config = configs.find(
              (server) =>
                server.enabled &&
                server.id === event.serverId &&
                server.revision === event.revision,
            );
            const tool = config?.tools.find((candidate) => candidate.name === event.tool);
            if (!tool) throw new Error("本机 MCP 已停用或配置已更新");
            if (tool.confirm || event.confirm) setPending((calls) => [...calls, event]);
            else void execute(event, false);
          })
          .catch((failure) => {
            if (active.get(event.callId) !== entry) return;
            active.delete(event.callId);
            connection.sendEvent({
              type: "local.result",
              callId: event.callId,
              error: mcpErrorText(failure),
            });
          });
      }
    });
    const offStatus = connection.subscribe(() => {
      if (connection.getSnapshot().status.kind !== "ready" && registered) disconnect();
    });
    const offReady = connection.onReady(() => void publish());
    if (connection.getSnapshot().status.kind === "ready") void publish();
    refresh.current = publish;
    respond.current = (call, accepted) => {
      if (!active.has(call.callId) || active.get(call.callId)?.running) return;
      setPending((calls) => calls.filter((item) => item.callId !== call.callId));
      if (!connection.sendEvent({ type: "local.confirm", callId: call.callId, accepted })) {
        cancel(call.callId);
        return;
      }
      if (accepted) void execute(call, true);
      else {
        active.delete(call.callId);
        if (!call.confirm)
          connection.sendEvent({
            type: "local.result",
            callId: call.callId,
            error: "用户拒绝了这次调用",
          });
      }
    };
    return () => {
      disposed = true;
      offEvent();
      offStatus();
      offReady();
      disconnect();
      void localMcp.stop(owner).catch(() => {});
    };
  }, [owner, connection]);

  return (
    <LocalMcpContext value={{ owner, publish: () => refresh.current(), error }}>
      {children}
      {pending[0] && (
        <LocalMcpConfirm
          key={pending[0].callId}
          call={pending[0]}
          onAnswer={(accepted) => pending[0] && respond.current(pending[0], accepted)}
        />
      )}
    </LocalMcpContext>
  );
}
