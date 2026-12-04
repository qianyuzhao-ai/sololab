import type { v2 } from "@sololab/codex-protocol";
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
          <DialogDescription>当前会话的 Agent、模型配置与上下文用量。</DialogDescription>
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

/** 保留导出供 Block 5 清理前的旧 coding-plugins-page.tsx 编译通过。 */
export const mcpStatusLabel: Record<v2.McpServerConnectionStatus, string> = {
  notStarted: "未启动",
  starting: "启动中",
  connected: "已连接",
  authenticationRequired: "需要登录",
  failed: "失败",
  cancelled: "已取消",
  disabled: "已停用",
};
