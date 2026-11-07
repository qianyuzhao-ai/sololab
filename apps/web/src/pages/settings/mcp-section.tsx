import type { McpView } from "@sololab/protocol";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { StatusChip } from "../../components/status-chip.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { accountApi, mcpApi } from "../../lib/api.ts";
import { isDesktop } from "../../lib/platform.ts";
import { McpDialog } from "./mcp-dialog.tsx";

/** 整个应用最多几个 MCP 连接（跟服务端 MAX_MCP_CONNECTIONS 一致，服务端会再校验一次）。 */
const MAX_CONNECTIONS = 20;

/**
 * 偏好设置 → 自定义 → MCP：整个应用的 MCP 连接，在这里统一添加、测试、启停、删除。
 * 每张卡片显示哪些 agent 能用；授权在各个 agent 的编辑页里勾。
 */
export function McpSection() {
  const client = useQueryClient();
  const agents = useQuery({ queryKey: ["agents"], queryFn: accountApi.agents });
  const query = useQuery({ queryKey: ["mcp"], queryFn: () => mcpApi.list() });
  const refresh = () => client.invalidateQueries({ queryKey: ["mcp"] });
  const test = useMutation({
    mutationFn: (id: string) => mcpApi.test(id),
    onSuccess: refresh,
  });
  const toggle = useMutation({
    mutationFn: (v: { id: string; enabled: boolean }) => mcpApi.toggle(v.id, v.enabled),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => mcpApi.remove(id),
    onSuccess: () => {
      setDeleting(null);
      void refresh();
      // 能用它的 agent 详情里 mcpIds 也变了
      void client.invalidateQueries({ queryKey: ["agent"] });
    },
  });
  const agentName = (id: string) => agents.data?.find((a) => a.id === id)?.name ?? "已删除的 agent";
  const [editing, setEditing] = useState<McpView | "new" | null>(null),
    [deleting, setDeleting] = useState<McpView | null>(null);
  const connections = query.data?.connections ?? [];
  const [oauthLink, setOauthLink] = useState<string>();
  const authorize = useMutation({
    mutationFn: async ({ id, popup }: { id: string; popup: Window | null }) => {
      try {
        const { authorizationUrl } = await mcpApi.startOAuth(id);
        const target = new URL(authorizationUrl);
        const local =
          import.meta.env.DEV && ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
        if (target.protocol !== "https:" && !(local && target.protocol === "http:")) {
          throw new Error("授权地址必须使用 HTTPS");
        }
        if (isDesktop) {
          const { invoke } = await import("@tauri-apps/api/core");
          await invoke("plugin:opener|open_url", { url: target.href });
        } else if (popup && !popup.closed) {
          popup.location.replace(target.href);
        } else {
          setOauthLink(target.href);
        }
      } catch (error) {
        popup?.close();
        throw error;
      }
    },
  });
  const beginAuthorization = (id: string) => {
    setOauthLink(undefined);
    const popup = isDesktop ? null : window.open("about:blank", "_blank");
    if (popup) popup.opener = null;
    authorize.mutate({ id, popup });
  };
  const mutationError = test.error ?? toggle.error ?? authorize.error;
  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="m-0 text-lg font-semibold">远程 MCP</h2>
          <p className="mt-2 mb-0 text-muted-foreground">
            接给整个应用。要让哪个 agent 用，到它的编辑页里勾上；新加的默认谁都不能用。
          </p>
        </div>
        <Button
          onClick={() => setEditing("new")}
          disabled={!query.data || connections.length >= MAX_CONNECTIONS}
          type="button"
        >
          添加连接
        </Button>
      </header>
      <p className="m-0 text-sm text-muted-foreground">
        支持 OAuth、Token 和自定义请求头。最多 {MAX_CONNECTIONS} 个连接；工具自身的服务费用另计。
      </p>
      {query.isPending && <p role="status">正在读取连接…</p>}
      {query.error && (
        <div role="alert" className="flex items-center gap-3">
          <span>{query.error.message}</span>
          <Button variant="outline" onClick={() => query.refetch()} type="button">
            重试
          </Button>
        </div>
      )}
      {mutationError && (
        <p role="alert" className="m-0 text-status-failed">
          {mutationError.message}
        </p>
      )}
      {oauthLink && (
        <a
          href={oauthLink}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-primary"
        >
          在新标签页继续 OAuth 授权
        </a>
      )}
      {query.data && connections.length === 0 && (
        <div className="rounded-lg bg-muted p-6 text-center">
          <p className="m-0 text-lg">还没有 MCP 连接</p>
          <p className="mt-2 mb-0 text-muted-foreground">
            添加服务地址和凭证后，可以先测试连接、查看工具，再到 agent 的编辑页里给它勾上。
          </p>
        </div>
      )}
      {connections.map((connection) => (
        <section
          key={connection.id}
          aria-label={`${connection.name} 连接`}
          className="flex flex-col gap-3 rounded-lg border border-border bg-muted p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="m-0 min-w-0 break-words text-lg font-semibold">{connection.name}</h2>
            <Switch
              aria-label={`${connection.name} 的启用状态`}
              checked={connection.enabled}
              disabled={toggle.isPending}
              onCheckedChange={(enabled) => toggle.mutate({ id: connection.id, enabled })}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {!connection.enabled && <StatusChip tone="neutral">已停用</StatusChip>}
            <StatusChip
              tone={
                connection.status === "ready"
                  ? "done"
                  : connection.status === "failed"
                    ? "failed"
                    : "neutral"
              }
            >
              {connection.status === "ready"
                ? "测试通过"
                : connection.status === "failed"
                  ? "连接失败"
                  : "未测试"}
            </StatusChip>
            {connection.oauth && (
              <StatusChip tone={connection.oauth.status === "authorized" ? "done" : "neutral"}>
                {connection.oauth.status === "authorized"
                  ? "已授权"
                  : connection.oauth.status === "reauthorize"
                    ? "需要重新授权"
                    : "未授权"}
              </StatusChip>
            )}
            <span>
              {connection.transport === "http" ? "Streamable HTTP" : "SSE"} ·{" "}
              {connection.credentialHint}
            </span>
          </div>
          <p className="m-0 break-all text-sm text-muted-foreground">{connection.url}</p>
          <p className="m-0 text-sm">
            <span className="text-muted-foreground">能用的 agent：</span>
            {connection.agentIds.length
              ? connection.agentIds.map(agentName).join("、")
              : "还没有（到 agent 的编辑页里勾上）"}
          </p>
          {connection.error && (
            <p className="m-0 text-sm text-status-failed" role="alert">
              {connection.error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {connection.oauth && (
              <Button
                type="button"
                onClick={() => beginAuthorization(connection.id)}
                disabled={authorize.isPending}
              >
                {connection.oauth.status === "unauthorized" ? "授权" : "重新授权"}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => test.mutate(connection.id)}
              disabled={
                test.isPending || (!!connection.oauth && connection.oauth.status !== "authorized")
              }
              type="button"
            >
              {test.isPending && test.variables === connection.id && (
                <Spinner data-icon="inline-start" />
              )}
              测试连接
            </Button>
            <Button variant="ghost" onClick={() => setEditing(connection)} type="button">
              编辑连接
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                remove.reset();
                setDeleting(connection);
              }}
              type="button"
            >
              删除连接
            </Button>
          </div>
          <details>
            <summary className="cursor-pointer rounded-sm text-sm text-primary focus-visible:outline-2 focus-visible:outline-primary">
              工具列表（{connection.tools.length}）
            </summary>
            <div className="flex flex-col gap-3 pt-3">
              {connection.tools.length ? (
                connection.tools.map((tool) => (
                  <div key={tool.name}>
                    <p className="m-0 break-all text-sm font-semibold">{tool.name}</p>
                    {tool.description && (
                      <p className="mt-1 mb-0 break-words text-xs text-muted-foreground">
                        {tool.description}
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <p className="m-0 text-sm text-muted-foreground">
                  {connection.status === "ready"
                    ? "服务没有提供工具。"
                    : "测试连接后会显示可用工具。"}
                </p>
              )}
            </div>
          </details>
          {connection.checkedAt && (
            <p className="m-0 text-xs text-muted-foreground">
              上次检查：{new Date(connection.checkedAt).toLocaleString("zh-CN")}
            </p>
          )}
        </section>
      ))}
      <p className="m-0 text-xs text-muted-foreground">
        连接启用、并且 agent
        被勾上，两个都满足才能用；普通对话和委派任务都可以用。配置和权限的变更在下一次工具调用前校验；已发送到远端的操作不一定能撤回。
      </p>
      {editing && (
        <McpDialog
          existing={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            void refresh();
          }}
        />
      )}
      <Dialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setDeleting(null);
        }}
        title={`删除「${deleting?.name ?? ""}」？`}
        description={`连接和保存的凭证都会删掉${
          deleting?.agentIds.length
            ? `，同时取消 ${deleting.agentIds.length} 个 agent（${deleting.agentIds.map(agentName).join("、")}）的使用权限`
            : ""
        }。已有的对话记录会保留。`}
        footer={
          <div className="ml-auto flex gap-3">
            <Button
              variant="outline"
              onClick={() => setDeleting(null)}
              disabled={remove.isPending}
              type="button"
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleting) remove.mutate(deleting.id);
              }}
              disabled={remove.isPending}
              type="button"
            >
              {remove.isPending && <Spinner data-icon="inline-start" />}
              删除连接
            </Button>
          </div>
        }
      >
        {remove.error && (
          <p role="alert" className="m-0 text-status-failed">
            {remove.error.message}
          </p>
        )}
      </Dialog>
    </div>
  );
}
