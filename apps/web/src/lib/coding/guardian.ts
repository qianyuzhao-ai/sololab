import type { v2 } from "@sololab/codex-protocol";

/**
 * 「自动」模式下，越界的操作先由 Codex 自带的审核 agent（auto_review）决定。
 * 它拒绝的操作会推一条 item/autoApprovalReview/completed（status 为 denied），
 * 用户可以用 thread/approveGuardianDeniedAction 把它改成允许。
 *
 * 这个请求要的不是通知本身，而是 Codex 内部的 GuardianAssessmentEvent，字段全是 snake_case。
 * 字段和大小写照 Codex 源码（codex-rs/protocol/src/approvals.rs）和它的终端版（TUI）的转换写的。
 * Codex 收到后只是把「用户允许了这个操作」写进会话上下文，不会自动开新的一轮；
 * 要用户再发一条消息，Codex 才会重试。
 */
export type GuardianDenial = v2.ItemGuardianApprovalReviewCompletedNotification;

const snake = (value: string) => value.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** 能放心转换的动作。writeStdin、requestPermissions 两种的内部字段跟协议层对不上，先不支持再批准。 */
const SUPPORTED: readonly string[] = [
  "command",
  "execve",
  "applyPatch",
  "networkAccess",
  "mcpToolCall",
];

export function canApproveDenial(denial: GuardianDenial) {
  return denial.review.status === "denied" && SUPPORTED.includes(denial.action.type);
}

export function toGuardianAssessmentEvent(denial: GuardianDenial): Record<string, unknown> {
  if (!canApproveDenial(denial)) throw new Error("这种操作不支持再批准");
  const { type, ...fields } = denial.action;
  const action: Record<string, unknown> = { type: snake(type) };
  for (const [key, value] of Object.entries(fields)) {
    // source（shell / unifiedExec）和 protocol（socks5Tcp 等）是枚举，值也要转。
    action[snake(key)] =
      (key === "source" || key === "protocol") && typeof value === "string" ? snake(value) : value;
  }
  const event: Record<string, unknown> = {
    id: denial.reviewId,
    turn_id: denial.turnId,
    started_at_ms: denial.startedAtMs,
    completed_at_ms: denial.completedAtMs,
    status: "denied",
    decision_source: denial.decisionSource,
    action,
  };
  if (denial.targetItemId) event.target_item_id = denial.targetItemId;
  if (denial.review.riskLevel) event.risk_level = denial.review.riskLevel;
  if (denial.review.userAuthorization) event.user_authorization = denial.review.userAuthorization;
  if (denial.review.rationale) event.rationale = denial.review.rationale;
  return event;
}

/** 卡片上用一句话说清被拒绝的是什么操作。 */
export function describeDeniedAction(action: v2.GuardianApprovalReviewAction): string {
  switch (action.type) {
    case "command":
      return action.command;
    case "execve":
      return [action.program, ...action.argv.slice(1)].join(" ");
    case "writeStdin":
      return `向终端输入：${action.stdin}`;
    case "applyPatch":
      return `修改 ${action.files.join("、")}`;
    case "networkAccess":
      return `访问 ${action.host}:${action.port}`;
    case "mcpToolCall":
      return `调用 ${action.connectorName ?? action.server} 的 ${action.toolTitle ?? action.toolName}`;
    case "requestPermissions":
      return action.reason ?? "申请额外权限";
  }
}
