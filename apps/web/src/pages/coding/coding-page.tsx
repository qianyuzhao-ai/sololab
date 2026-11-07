import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { useCodex } from "../../lib/coding/use-codex.tsx";
import { AppShell } from "../chat/app-shell.tsx";
import { CodexAccount } from "./codex-account.tsx";
import { CodexLoginFrame } from "./codex-login-panel.tsx";

export function CodingPage() {
  const { state, connect } = useCodex();
  const [checkingLocalLogin, setCheckingLocalLogin] = useState(false);
  useEffect(() => {
    if (state.status === "idle") void connect().catch(() => {});
  }, [connect, state.status]);

  return (
    <AppShell coding>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {state.status === "ready" ? (
          <CodexAccount
            client={state.client}
            checkingLocalLogin={checkingLocalLogin}
            onReuseLocalLogin={() => {
              setCheckingLocalLogin(true);
              void connect({ reloadLocalAuth: true }).catch(() => {});
            }}
            onDismissLocalLoginResult={() => setCheckingLocalLogin(false)}
          />
        ) : (
          <CodexLoginFrame>
            {state.status === "unavailable" && (
              <p className="text-center text-muted-foreground">只在 Mac App 里可用</p>
            )}
            {(state.status === "idle" || state.status === "connecting") && (
              <p role="status" className="text-center text-sm text-muted-foreground">
                {checkingLocalLogin ? "正在检测本机 Codex 登录…" : "正在连接 Codex…"}
              </p>
            )}
            {(state.status === "closed" || state.status === "error") && (
              <div className="flex flex-col gap-3">
                <p role="alert" className="text-center text-sm text-destructive">
                  无法连接 Codex，请重试。
                </p>
                <p className="text-center text-xs text-muted-foreground wrap-break-word">
                  {state.message}
                </p>
                <Button
                  onClick={() => {
                    setCheckingLocalLogin(false);
                    void connect().catch(() => {});
                  }}
                >
                  重新连接
                </Button>
              </div>
            )}
          </CodexLoginFrame>
        )}
      </main>
    </AppShell>
  );
}
