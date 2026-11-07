import { useEffect } from "react";
import { Button } from "../../components/ui/button.tsx";
import { useCodex } from "../../lib/coding/use-codex.tsx";
import { AppShell } from "../chat/app-shell.tsx";
import { CodexAccount } from "./codex-account.tsx";

export function CodingPage() {
  const { state, connect } = useCodex();
  useEffect(() => {
    if (state.status === "idle") void connect().catch(() => {});
  }, [connect, state.status]);

  return (
    <AppShell coding>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {state.status === "ready" ? (
          <CodexAccount client={state.client} />
        ) : (
          <div className="flex flex-col gap-4 overflow-auto p-6">
            <h1 className="text-2xl font-semibold">Coding 工作台</h1>
            {state.status === "unavailable" && <p>只在 Mac App 里可用</p>}
            {(state.status === "idle" || state.status === "connecting") && (
              <p role="status">正在连接 Codex…</p>
            )}
            {(state.status === "closed" || state.status === "error") && (
              <div className="flex flex-col items-start gap-3">
                <p role="alert">{state.message}</p>
                <Button onClick={() => void connect().catch(() => {})}>重新连接</Button>
              </div>
            )}
          </div>
        )}
      </main>
    </AppShell>
  );
}
