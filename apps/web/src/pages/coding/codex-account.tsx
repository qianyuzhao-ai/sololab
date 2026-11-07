import type { CodexClient, v2 } from "@sololab/codex-protocol";
import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { CodexLoginPanel } from "./codex-login-panel.tsx";
import { CodexProjects } from "./codex-projects.tsx";
import { CodexRecorder } from "./codex-recorder.tsx";
import { RateLimitBadge } from "./rate-limit-badge.tsx";

export function CodexAccount({ client }: { client: CodexClient }) {
  // 账号可能在 SoloLab 之外变化。每次进入工作台都重新读。
  const account = useQuery({
    queryKey: ["codex", "account"],
    queryFn: () => client.request<v2.GetAccountResponse>("account/read", { refreshToken: false }),
    gcTime: 0,
    retry: false,
  });
  const { refetch } = account;
  const [loginId, setLoginId] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const pending = useRef<string | undefined>(undefined);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const offUpdated = client.on("account/updated", () => void refetch());
    const offLogin = client.on("account/login/completed", (event) => {
      if (pending.current && event.loginId === pending.current) {
        pending.current = undefined;
        setLoginId(undefined);
        if (!event.success) setError("ChatGPT 登录未完成，请重试。");
      }
      if (event.success) void refetch();
    });
    return () => {
      mounted.current = false;
      offUpdated();
      offLogin();
      if (pending.current) {
        void client.request("account/login/cancel", { loginId: pending.current }).catch(() => {});
        pending.current = undefined;
      }
    };
  }, [client, refetch]);

  async function run(action: () => Promise<void>, failure: string) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch {
      // 错误响应可能包含请求数据，界面只显示本地文案。
      setError(failure);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  async function loginWithChatgpt() {
    const response = await client.request<v2.LoginAccountResponse>("account/login/start", {
      type: "chatgpt",
    });
    if (response.type !== "chatgpt") throw new Error("登录方式不匹配");
    const { loginId, authUrl } = response;
    if (!mounted.current) {
      await client.request("account/login/cancel", { loginId });
      return;
    }
    pending.current = loginId;
    try {
      if (new URL(authUrl).protocol !== "https:") throw new Error("登录地址无效");
      await invoke("plugin:opener|open_url", { url: authUrl });
      if (pending.current === loginId) setLoginId(loginId);
    } catch (error) {
      if (pending.current === loginId) {
        pending.current = undefined;
        await client.request("account/login/cancel", { loginId }).catch(() => {});
      }
      throw error;
    }
  }

  if (account.isPending) return <p role="status">正在读取 Codex 账号…</p>;
  if (account.isError) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert">无法读取 Codex 账号。</p>
        <Button variant="outline" onClick={() => void refetch()}>
          重试
        </Button>
      </div>
    );
  }

  const identity = account.data.account;
  return (
    <>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {identity ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm">
              {identity.type === "chatgpt"
                ? "已通过 ChatGPT 登录"
                : identity.type === "apiKey"
                  ? "已通过 API Key 登录"
                  : "已通过 Amazon Bedrock 登录"}
            </span>
            {identity.type === "chatgpt" && <AccountRateLimits client={client} />}
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await client.request("account/logout", undefined);
                  await refetch();
                }, "无法退出 Codex，请重试。")
              }
            >
              退出 Codex
            </Button>
            {import.meta.env.DEV && <CodexRecorder client={client} />}
          </div>
          <CodexProjects client={client} />
        </>
      ) : (
        <CodexLoginPanel
          busy={busy}
          waiting={loginId !== undefined}
          onChatgpt={() => void run(loginWithChatgpt, "无法打开 ChatGPT 登录，请重试。")}
          onCancel={() =>
            void run(async () => {
              if (!loginId) return;
              await client.request("account/login/cancel", { loginId });
              pending.current = undefined;
              setLoginId(undefined);
              await refetch();
            }, "无法取消 ChatGPT 登录，请重试。")
          }
          onApiKey={(apiKey) =>
            void run(async () => {
              await client.request("account/login/start", { type: "apiKey", apiKey });
              await refetch();
            }, "API Key 登录失败，请检查密钥后重试。")
          }
        />
      )}
    </>
  );
}

function AccountRateLimits({ client }: { client: CodexClient }) {
  const { data, refetch, isError } = useQuery({
    queryKey: ["codex", "rate-limits"],
    queryFn: () =>
      client.request<v2.GetAccountRateLimitsResponse>("account/rateLimits/read", undefined),
    gcTime: 0,
    retry: false,
  });
  useEffect(() => {
    // 更新通知只带部分字段，重新读取完整额度快照。
    return client.on("account/rateLimits/updated", () => void refetch({ cancelRefetch: false }));
  }, [client, refetch]);

  if (isError) return <span className="text-xs text-muted-foreground">额度暂不可用</span>;
  return (
    <RateLimitBadge primary={data?.rateLimits.primary} secondary={data?.rateLimits.secondary} />
  );
}
