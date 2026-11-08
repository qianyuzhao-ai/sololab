import type { CodexClient, PlanType, v2 } from "@sololab/codex-protocol";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { Bell, ChevronDown, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { CodexLoginFrame, CodexLoginPanel } from "./codex-login-panel.tsx";
import { CodexProjects, type CodingSessionSelection } from "./codex-projects.tsx";
import { RateLimitBadge } from "./rate-limit-badge.tsx";

const planLabels: Record<PlanType, string | null> = {
  free: "Free",
  go: "Go",
  plus: "Plus",
  pro: "Pro",
  prolite: "Pro",
  promax: "Pro",
  team: "Team",
  self_serve_business_prolite: "Business",
  self_serve_business_usage_based: "Business",
  business: "Business",
  ent26: "Enterprise",
  enterprise_cbp_automation: "Enterprise",
  enterprise_cbp_usage_based: "Enterprise",
  enterprise: "Enterprise",
  edu: "Edu",
  edu_plus: "Edu",
  edu_pro: "Edu",
  sci: "Science",
  sci_plus: "Science",
  unknown: null,
};

export function CodexAccount({
  client,
  checkingLocalLogin,
  restoreThread,
  onThreadChange,
  onReuseLocalLogin,
  onDismissLocalLoginResult,
}: {
  client: CodexClient;
  checkingLocalLogin: boolean;
  restoreThread?: CodingSessionSelection;
  onThreadChange: (selection?: CodingSessionSelection) => void;
  onReuseLocalLogin: () => void;
  onDismissLocalLoginResult: () => void;
}) {
  const queryClient = useQueryClient();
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
    const offRateLimits = client.on("account/rateLimits/updated", () => {
      void queryClient.invalidateQueries(
        { queryKey: ["codex", "rate-limits"] },
        { cancelRefetch: false },
      );
    });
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
      offRateLimits();
      offLogin();
      if (pending.current) {
        void client.request("account/login/cancel", { loginId: pending.current }).catch(() => {});
        pending.current = undefined;
      }
    };
  }, [client, queryClient, refetch]);

  async function run(action: () => Promise<void>, failure: string) {
    if (operation.current) return;
    operation.current = true;
    onDismissLocalLoginResult();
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

  if (account.isPending)
    return (
      <CodexLoginFrame>
        <p role="status" className="text-center text-sm text-muted-foreground">
          {checkingLocalLogin ? "正在检测本机 Codex 登录…" : "正在读取 Codex 账号…"}
        </p>
      </CodexLoginFrame>
    );
  if (account.isError) {
    return (
      <CodexLoginFrame>
        <p role="alert" className="text-center text-sm text-destructive">
          无法读取 Codex 账号。
        </p>
        <Button variant="outline" onClick={() => void refetch()}>
          重试
        </Button>
      </CodexLoginFrame>
    );
  }

  const identity = account.data.account;
  if (identity) {
    const method =
      identity.type === "chatgpt"
        ? "ChatGPT"
        : identity.type === "apiKey"
          ? "API Key"
          : "Amazon Bedrock";
    const name = identity.type === "chatgpt" ? identity.email || method : method;
    const plan = identity.type === "chatgpt" ? planLabels[identity.planType] : null;
    return (
      <CodexProjects
        client={client}
        restoreThread={restoreThread}
        onThreadChange={onThreadChange}
        account={
          <div className="flex min-w-0 items-center gap-1">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  className="group/account min-w-0 flex-1 justify-start gap-2 hover:bg-foreground/20!"
                  title={name}
                >
                  <UserRound />
                  <span className="min-w-0 flex-1 truncate text-left">{name}</span>
                  <ChevronDown className="size-3.5 text-muted-foreground group-aria-expanded/account:rotate-180" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                aria-label="Codex 账号"
                className="w-60 items-start gap-0 px-3 pt-3 pb-2"
              >
                <div className="flex w-full flex-wrap items-center gap-2 pb-2">
                  <p className="text-sm">已通过 {method} 登录</p>
                  {plan && <Badge variant="secondary">{plan}</Badge>}
                </div>
                {identity.type === "chatgpt" && (
                  <AccountRateLimits client={client} email={identity.email} />
                )}
                {error && (
                  <p role="alert" className="pb-2 text-sm text-destructive">
                    {error}
                  </p>
                )}
                <div className="w-full border-t border-border pt-1">
                  <div className="-mx-2.5">
                    <Button
                      variant="ghost"
                      className="w-full justify-start hover:bg-foreground/20!"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await client.request("account/logout", undefined);
                          onThreadChange();
                          queryClient.removeQueries({ queryKey: ["codex", "rate-limits"] });
                          await refetch();
                        }, "无法退出 Codex，请重试。")
                      }
                    >
                      退出登录
                    </Button>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
            {identity.type === "chatgpt" && <WorkspaceAnnouncements client={client} />}
          </div>
        }
      />
    );
  }

  return (
    <CodexLoginPanel
      onReuseLocalLogin={onReuseLocalLogin}
      localLoginStatus={
        checkingLocalLogin
          ? "未检测到本机 Codex 登录。可以先在 Codex CLI 或桌面端登录，再回来重试。"
          : undefined
      }
      busy={busy}
      error={error}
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
  );
}

function AccountRateLimits({ client, email }: { client: CodexClient; email: string | null }) {
  const { data, isError, isPending } = useQuery({
    queryKey: ["codex", "rate-limits", email],
    queryFn: () =>
      client.request<v2.GetAccountRateLimitsResponse>("account/rateLimits/read", undefined),
    staleTime: 60_000,
    retry: false,
  });

  if (isPending)
    return (
      <div role="status" className="w-full border-t border-border py-2">
        <span className="sr-only">正在读取额度…</span>
        <div aria-hidden="true" className="grid grid-cols-[1fr_auto] items-center gap-2">
          <Skeleton className="h-4 w-24 motion-reduce:animate-none" />
          <Skeleton className="h-5 w-10 rounded-full motion-reduce:animate-none" />
          <Skeleton className="col-span-2 h-3 w-32 motion-reduce:animate-none" />
        </div>
      </div>
    );
  if (isError && !data)
    return (
      <p className="w-full border-t border-border py-2 text-xs text-muted-foreground">
        额度暂不可用
      </p>
    );
  return (
    <>
      <RateLimitBadge primary={data?.rateLimits.primary} secondary={data?.rateLimits.secondary} />
      {data?.rateLimitResetCredits && (
        <div className="flex w-full items-center justify-between gap-2 border-t border-border py-2 text-sm">
          <span>可用额度重置次数</span>
          <Badge variant="secondary" className="tabular-nums">
            {String(data.rateLimitResetCredits.availableCount)} 次
          </Badge>
        </div>
      )}
    </>
  );
}

function WorkspaceAnnouncements({ client }: { client: CodexClient }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="hover:bg-foreground/20!"
          aria-label="工作区公告"
          title="工作区公告"
        >
          <Bell />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="工作区公告">
        <h2 className="text-sm font-semibold">工作区公告</h2>
        <WorkspaceAnnouncementList client={client} />
      </PopoverContent>
    </Popover>
  );
}

function WorkspaceAnnouncementList({ client }: { client: CodexClient }) {
  const query = useQuery({
    queryKey: ["codex", "workspace-announcements"],
    queryFn: () =>
      client.request<v2.GetWorkspaceMessagesResponse>("account/workspaceMessages/read", undefined),
    gcTime: 0,
    retry: false,
  });

  if (query.isPending)
    return (
      <div role="status" className="flex flex-col gap-2 py-2">
        <span className="sr-only">正在读取公告…</span>
        <Skeleton aria-hidden="true" className="h-4 w-full motion-reduce:animate-none" />
        <Skeleton aria-hidden="true" className="h-4 w-3/4 motion-reduce:animate-none" />
      </div>
    );
  if (query.isError) {
    return (
      <div className="flex items-center justify-between gap-2">
        <p role="alert" className="text-muted-foreground">
          暂时无法读取公告。
        </p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          重试
        </Button>
      </div>
    );
  }
  if (!query.data.featureEnabled)
    return <p className="text-muted-foreground">当前工作区未启用公告。</p>;
  const messages = query.data.messages.filter(
    (message) => message.archivedAt == null && message.messageBody.trim(),
  );
  if (!messages.length) return <p className="text-muted-foreground">暂无公告。</p>;
  return (
    <ul className="max-h-64 divide-y divide-border overflow-auto">
      {messages.map((message) => (
        <li
          key={message.messageId}
          data-selectable
          className="whitespace-pre-wrap break-words py-2"
        >
          {message.messageBody}
        </li>
      ))}
    </ul>
  );
}
