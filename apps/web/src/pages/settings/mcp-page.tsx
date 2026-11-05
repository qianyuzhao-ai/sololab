import type { McpView } from "@sololab/protocol";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../../components/button.tsx";
import { Dialog } from "../../components/dialog.tsx";
import { StatusChip } from "../../components/status-chip.tsx";
import { Toggle } from "../../components/toggle.tsx";
import { accountApi, mcpApi } from "../../lib/api.ts";
import { McpDialog } from "./mcp-dialog.tsx";

export function McpPage({ agentId }: { agentId: string }) {
  const client = useQueryClient();
  const agent = useQuery({
    queryKey: ["agent", agentId],
    queryFn: () => accountApi.agent(agentId),
  });
  const query = useQuery({ queryKey: ["mcp", agentId], queryFn: () => mcpApi.list(agentId) });
  const refresh = () => client.invalidateQueries({ queryKey: ["mcp", agentId] });
  const test = useMutation({
    mutationFn: (id: string) => mcpApi.test(agentId, id),
    onSuccess: refresh,
  });
  const toggle = useMutation({
    mutationFn: (v: { id: string; enabled: boolean }) => mcpApi.toggle(agentId, v.id, v.enabled),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => mcpApi.remove(agentId, id),
    onSuccess: () => {
      setDeleting(null);
      void refresh();
    },
  });
  const [editing, setEditing] = useState<McpView | "new" | null>(null),
    [deleting, setDeleting] = useState<McpView | null>(null);
  const connections = query.data?.connections ?? [];
  const mutationError = test.error ?? toggle.error;
  return (
    <div className="flex flex-col gap-5">
      <Link
        to="/settings/agents/$agentId"
        params={{ agentId }}
        className="self-start text-footnote text-accent"
      >
        ← Agent 设置
      </Link>
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-headline font-semibold">
            {agent.data?.name ?? "Agent"} · 远程 MCP
          </h1>
          <p className="mt-2 mb-0 text-fg-muted">连接外部服务，让这个 Agent 使用它们的工具。</p>
        </div>
        <Button disabled={!query.data || connections.length >= 5} onClick={() => setEditing("new")}>
          添加连接
        </Button>
      </header>
      <p className="m-0 text-footnote text-fg-muted">
        支持 Token 和自定义请求头，暂不支持 OAuth 登录。每个 Agent 最多 5
        个连接；工具自身的服务费用另计。
      </p>
      {query.isPending && <p role="status">正在读取连接…</p>}
      {query.error && (
        <div role="alert" className="flex items-center gap-3">
          <span>{query.error.message}</span>
          <Button variant="secondary" onClick={() => query.refetch()}>
            重试
          </Button>
        </div>
      )}
      {mutationError && (
        <p role="alert" className="m-0 text-status-failed">
          {mutationError.message}
        </p>
      )}
      {query.data && connections.length === 0 && (
        <div className="rounded-lg bg-surface p-6 text-center">
          <p className="m-0 text-title">还没有 MCP 连接</p>
          <p className="mt-2 mb-0 text-fg-muted">
            添加服务地址和凭证后，可以先测试连接、查看工具，再让 Agent 使用。
          </p>
        </div>
      )}
      {connections.map((connection) => (
        <section
          key={connection.id}
          aria-label={`${connection.name} 连接`}
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="m-0 min-w-0 break-words text-title font-semibold">{connection.name}</h2>
            <Toggle
              label={`${connection.name} 的启用状态`}
              checked={connection.enabled}
              disabled={toggle.isPending}
              onChange={(enabled) => toggle.mutate({ id: connection.id, enabled })}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-caption text-fg-muted">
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
            <span>
              {connection.transport === "http" ? "Streamable HTTP" : "SSE"} ·{" "}
              {connection.credentialHint}
            </span>
          </div>
          <p className="m-0 break-all text-footnote text-fg-muted">{connection.url}</p>
          {connection.error && (
            <p className="m-0 text-footnote text-status-failed" role="alert">
              {connection.error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={test.isPending && test.variables === connection.id}
              disabled={test.isPending}
              onClick={() => test.mutate(connection.id)}
            >
              测试连接
            </Button>
            <Button variant="ghost" onClick={() => setEditing(connection)}>
              编辑连接
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                remove.reset();
                setDeleting(connection);
              }}
            >
              删除连接
            </Button>
          </div>
          <details>
            <summary className="cursor-pointer rounded-sm text-footnote text-accent focus-visible:outline-2 focus-visible:outline-accent">
              工具列表（{connection.tools.length}）
            </summary>
            <div className="flex flex-col gap-3 pt-3">
              {connection.tools.length ? (
                connection.tools.map((tool) => (
                  <div key={tool.name}>
                    <p className="m-0 break-all text-footnote font-semibold">{tool.name}</p>
                    {tool.description && (
                      <p className="mt-1 mb-0 break-words text-caption text-fg-muted">
                        {tool.description}
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <p className="m-0 text-footnote text-fg-muted">
                  {connection.status === "ready"
                    ? "服务没有提供工具。"
                    : "测试连接后会显示可用工具。"}
                </p>
              )}
            </div>
          </details>
          {connection.checkedAt && (
            <p className="m-0 text-caption text-fg-muted">
              上次检查：{new Date(connection.checkedAt).toLocaleString("zh-CN")}
            </p>
          )}
        </section>
      ))}
      <p className="m-0 text-caption text-fg-muted">
        启用后，普通对话和委派任务都可使用工具。配置变更在下一次工具调用前校验；已发送到远端的操作不一定能撤回。
      </p>
      {editing && (
        <McpDialog
          agentId={agentId}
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
        description="只删除此 MCP 连接和保存的凭证，已有对话记录会保留。"
        footer={
          <div className="ml-auto flex gap-3">
            <Button
              variant="secondary"
              disabled={remove.isPending}
              onClick={() => setDeleting(null)}
            >
              取消
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => {
                if (deleting) remove.mutate(deleting.id);
              }}
            >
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
