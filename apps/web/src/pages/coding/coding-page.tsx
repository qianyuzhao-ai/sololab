import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "../../components/ui/alert.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Progress } from "../../components/ui/progress.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { useCodex } from "../../lib/coding/use-codex.tsx";
import { AppShell } from "../chat/app-shell.tsx";
import { CodexAccount } from "./codex-account.tsx";
import { CodexLoginFrame } from "./codex-login-panel.tsx";
import type { CodingSessionSelection } from "./codex-projects.tsx";

export function CodingPage() {
  const { state, connect, install } = useCodex();
  const [selection, setSelection] = useState<CodingSessionSelection>();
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
            restoreThread={selection}
            onThreadChange={setSelection}
            checkingLocalLogin={checkingLocalLogin}
            onReuseLocalLogin={() => {
              setCheckingLocalLogin(true);
              void connect({ reloadLocalAuth: true }).catch(() => {});
            }}
            onDismissLocalLoginResult={() => setCheckingLocalLogin(false)}
          />
        ) : (
          <CodexLoginFrame>
            {state.status === "needsRuntime" && (
              <div className="flex flex-col gap-3">
                <p className="text-center text-sm text-muted-foreground">
                  首次使用需要下载 Codex {state.runtime.version} 运行时，约{" "}
                  {Math.round(state.runtime.downloadBytes / 1_000_000)} MB。
                </p>
                {state.error && (
                  <Alert variant="destructive">
                    <AlertDescription>{state.error}</AlertDescription>
                  </Alert>
                )}
                <Button type="button" onClick={() => void install().catch(() => {})}>
                  {state.error ? "重试下载" : "下载 Codex"}
                </Button>
              </div>
            )}
            {state.status === "installing" && (
              <div className="flex flex-col gap-3">
                <p
                  role="status"
                  className="flex items-center justify-center gap-2 text-sm text-muted-foreground"
                >
                  <Spinner aria-hidden="true" className="motion-reduce:animate-none" />
                  {state.progress.stage === "downloading"
                    ? `正在下载 Codex · ${(state.progress.bytes / 1_000_000).toFixed(1)} MB`
                    : state.progress.stage === "verifying"
                      ? "正在校验下载包…"
                      : "正在安装 Codex…"}
                </p>
                {state.progress.stage === "downloading" && (
                  <Progress
                    aria-label="Codex 下载进度"
                    value={Math.min(99, (state.progress.bytes / state.runtime.downloadBytes) * 100)}
                  />
                )}
              </div>
            )}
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
                  {state.status === "closed" ? "Codex 已停止。" : "无法连接 Codex，请重试。"}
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
