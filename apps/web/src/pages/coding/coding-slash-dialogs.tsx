import type { CodexConnection, v2 } from "@sololab/codex-protocol";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "../../components/ui/badge.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog.tsx";

/** /status：当前会话的设置和用量。 */
export function CodingStatusDialog({
  open,
  onOpenChange,
  rows,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rows: [label: string, value: string][];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>会话状态</DialogTitle>
          <DialogDescription>当前会话的设置和用量。</DialogDescription>
        </DialogHeader>
        <dl data-selectable className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 truncate" title={value}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}

export const mcpStatusLabel: Record<v2.McpServerConnectionStatus, string> = {
  notStarted: "未启动",
  starting: "启动中",
  connected: "已连接",
  authenticationRequired: "需要登录",
  failed: "失败",
  cancelled: "已取消",
  disabled: "已停用",
};

/** /mcp：Codex 接着的 MCP 服务（来自用户自己的 Codex 配置）。 */
export function CodingMcpDialog({
  client,
  threadId,
  open,
  onOpenChange,
}: {
  client: CodexConnection;
  /** 新聊天还没有会话，这时列的是配置里的服务，没有连接状态。 */
  threadId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const servers = useQuery({
    queryKey: ["codex", "mcp-status", threadId ?? null],
    queryFn: () =>
      client.request<v2.ListMcpServerStatusResponse>("mcpServerStatus/list", {
        threadId: threadId ?? null,
        detail: "toolsAndAuthOnly",
      }),
    enabled: open,
    staleTime: 30_000,
    retry: false,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>MCP 服务</DialogTitle>
          <DialogDescription>Codex 从你的 ~/.codex/config.toml 接上的 MCP 服务。</DialogDescription>
        </DialogHeader>
        {servers.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            正在读取…
          </p>
        ) : servers.isError ? (
          <p className="text-sm text-destructive">读取失败，请稍后再试。</p>
        ) : servers.data.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">没有配置 MCP 服务。</p>
        ) : (
          <ul className="flex max-h-80 flex-col divide-y divide-border overflow-y-auto">
            {servers.data.data.map((server) => (
              <li key={server.name} className="flex items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{server.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {Object.keys(server.tools).length} 个工具
                </span>
                <Badge variant="secondary">
                  {server.runtimeStatus ? mcpStatusLabel[server.runtimeStatus] : "未知"}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
