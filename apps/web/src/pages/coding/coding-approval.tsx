import type {
  AgentApi,
  PendingPermission,
  PermissionOption,
  PermissionOptionKind,
  RequestPermissionOutcome,
  ToolKind,
} from "@sololab/desktop/api";
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../../components/ui/card.tsx";

/**
 * 订阅主进程推送的 ACP `session/request_permission` 审批队列。
 * 初始列表来自 `connect()` 返回的挂起审批，页面刷新重连后也不会丢。
 */
export function useAgentApprovals(
  api: AgentApi,
  initialPending: PendingPermission[],
  sessionId?: string,
) {
  const [approvals, setApprovals] = useState<PendingPermission[]>(initialPending);

  useEffect(() => {
    setApprovals((current) => {
      const byId = new Map(current.map((entry) => [entry.requestId, entry]));
      for (const entry of initialPending) byId.set(entry.requestId, entry);
      return [...byId.values()];
    });
  }, [initialPending]);

  useEffect(
    () =>
      api.onEvents((events) => {
        for (const event of events) {
          if (event.kind === "permissionRequested") {
            setApprovals((current) =>
              current.some((entry) => entry.requestId === event.permission.requestId)
                ? current
                : [...current, event.permission],
            );
          } else if (event.kind === "permissionResolved") {
            setApprovals((current) =>
              current.filter((entry) => entry.requestId !== event.requestId),
            );
          }
        }
      }),
    [api],
  );

  const respond = useCallback(
    async (requestId: string, outcome: RequestPermissionOutcome) => {
      await api.respondPermission(requestId, outcome);
      setApprovals((current) => current.filter((entry) => entry.requestId !== requestId));
    },
    [api],
  );

  return {
    approvals: sessionId ? approvals.filter((entry) => entry.sessionId === sessionId) : [],
    allApprovals: approvals,
    respond,
  };
}

function approvalTitle(kind: ToolKind | null | undefined): string {
  switch (kind) {
    case "execute":
      return "允许运行命令？";
    case "edit":
    case "delete":
    case "move":
      return "允许修改文件？";
    case "fetch":
      return "允许访问网络？";
    case "read":
    case "search":
      return "允许读取内容？";
    default:
      return "允许执行操作？";
  }
}

const OPTION_KIND_LABEL: Record<PermissionOptionKind, string> = {
  allow_once: "同意",
  allow_always: "始终同意",
  reject_once: "拒绝",
  reject_always: "始终拒绝",
};

const GENERIC_OPTION_NAMES = new Set([
  "allow",
  "allow once",
  "allow always",
  "always allow",
  "reject",
  "reject once",
  "reject always",
  "always reject",
  "deny",
  "cancel",
]);

const GENERIC_OPTION_PATTERNS = [
  /^yes,?\s*proceed$/i,
  /^yes,?\s*and don't ask again/i,
  /^no,?\s*and tell\b/i,
  /^no,?\s*and don't ask again/i,
];

function optionLabel(option: PermissionOption): string {
  const trimmed = option.name.trim();
  if (
    !trimmed ||
    GENERIC_OPTION_NAMES.has(trimmed.toLowerCase()) ||
    GENERIC_OPTION_PATTERNS.some((pattern) => pattern.test(trimmed))
  ) {
    return OPTION_KIND_LABEL[option.kind] ?? trimmed;
  }
  return trimmed;
}

function optionVariant(kind: PermissionOptionKind): "default" | "outline" | "ghost" {
  if (kind === "allow_once") return "default";
  if (kind === "allow_always") return "outline";
  return "ghost";
}

function formatRawInput(rawInput: unknown, meta?: unknown): string | undefined {
  let effective = rawInput;
  if (
    effective == null &&
    meta &&
    typeof meta === "object" &&
    !Array.isArray(meta) &&
    "x.ai/tool" in meta
  ) {
    const xaiTool = (meta as Record<string, unknown>)["x.ai/tool"];
    if (xaiTool && typeof xaiTool === "object" && !Array.isArray(xaiTool)) {
      effective = (xaiTool as Record<string, unknown>).input;
    }
  }
  if (effective == null) return undefined;
  if (typeof effective === "string") return effective.trim() || undefined;
  if (typeof effective === "object" && !Array.isArray(effective)) {
    const record = effective as Record<string, unknown>;
    if (typeof record.command === "string" && record.command.trim()) {
      return record.command.trim();
    }
    if (typeof record.CommandLine === "string" && record.CommandLine.trim()) {
      return record.CommandLine.trim();
    }
    if (typeof record.file_path === "string" && record.file_path.trim()) {
      return record.file_path.trim();
    }
    if (typeof record.path === "string" && record.path.trim()) {
      return record.path.trim();
    }
  }
  try {
    const serialized = JSON.stringify(effective, null, 2);
    return serialized && serialized !== "{}" ? serialized : undefined;
  } catch {
    return undefined;
  }
}

/** 排序按钮：拒绝类在左，同意类在右（默认主按钮放最右，符合 macOS 习惯）。 */
function sortPermissionOptions(options: PermissionOption[]): PermissionOption[] {
  const weight: Record<PermissionOptionKind, number> = {
    reject_always: 0,
    reject_once: 1,
    allow_always: 2,
    allow_once: 3,
  };
  return [...options].sort((a, b) => (weight[a.kind] ?? 1) - (weight[b.kind] ?? 1));
}

export function ApprovalCard({
  permission,
  onRespond,
}: {
  permission: PendingPermission;
  onRespond: (requestId: string, outcome: RequestPermissionOutcome) => Promise<void>;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();
  const { toolCall } = permission;
  const title = approvalTitle(toolCall.kind);
  const subtitle = toolCall.title?.trim() || toolCall.name?.trim() || undefined;
  const inputText = formatRawInput(toolCall.rawInput, toolCall._meta);
  const locations = toolCall.locations ?? [];
  const options = sortPermissionOptions(permission.options);

  async function decide(outcome: RequestPermissionOutcome) {
    if (submitting) return;
    setSubmitting(true);
    setError(undefined);
    try {
      await onRespond(permission.requestId, outcome);
    } catch {
      setError("没能提交审批结果，请重试。");
      setSubmitting(false);
    }
  }

  return (
    <Card size="sm" aria-label={title}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {subtitle && <CardDescription>{subtitle}</CardDescription>}
      </CardHeader>
      <CardContent
        data-selectable
        className="flex min-w-0 flex-col gap-1.5 text-sm wrap-break-word"
      >
        {inputText && (
          <pre className="max-h-48 overflow-auto rounded-md bg-muted px-2.5 py-2 font-mono text-xs whitespace-pre-wrap break-all">
            {inputText}
          </pre>
        )}
        {locations.length > 0 && (
          <ul className="font-mono text-xs text-muted-foreground">
            {locations.map((loc) => (
              <li key={`${loc.path}:${loc.line ?? ""}`}>
                {loc.path}
                {loc.line ? `:${loc.line}` : ""}
              </li>
            ))}
          </ul>
        )}
        {!inputText && !locations.length && !subtitle && (
          <p className="text-muted-foreground">Agent 请求执行该操作。</p>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </CardContent>
      <CardFooter className="flex-wrap justify-end gap-2">
        {options.length > 0 ? (
          options.map((option) => (
            <Button
              key={option.optionId}
              type="button"
              variant={optionVariant(option.kind)}
              size="sm"
              title={option.name.trim() || undefined}
              disabled={submitting}
              onClick={() => void decide({ outcome: "selected", optionId: option.optionId })}
            >
              {optionLabel(option)}
            </Button>
          ))
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={submitting}
            onClick={() => void decide({ outcome: "cancelled" })}
          >
            取消
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
