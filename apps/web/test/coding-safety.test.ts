import type { v2 } from "@sololab/codex-protocol";
import { describe, expect, it } from "vitest";
import {
  canApproveDenial,
  describeDeniedAction,
  type GuardianDenial,
  toGuardianAssessmentEvent,
} from "../src/lib/coding/guardian.ts";
import { threadSafety, turnSafety } from "../src/lib/coding/project-safety.ts";

describe("安全模式对应的 Codex 参数", () => {
  it("请求批准：越界的审批发给用户", () => {
    expect(turnSafety("ask")).toMatchObject({
      approvalPolicy: "on-request",
      approvalsReviewer: "user",
      sandboxPolicy: { type: "workspaceWrite", networkAccess: false },
    });
    expect(threadSafety("ask")).toEqual({
      approvalPolicy: "on-request",
      approvalsReviewer: "user",
      sandbox: "workspace-write",
    });
  });

  it("自动：越界的审批先交给 Codex 的审核 agent", () => {
    expect(turnSafety("automatic")).toMatchObject({
      approvalPolicy: "on-request",
      approvalsReviewer: "auto_review",
      sandboxPolicy: { type: "workspaceWrite" },
    });
    expect(threadSafety("automatic").approvalsReviewer).toBe("auto_review");
  });

  it("完全访问：不传 approvalsReviewer，跟随用户的 Codex 配置", () => {
    expect(turnSafety("fullAccess")).toEqual({
      approvalPolicy: "never",
      sandboxPolicy: { type: "dangerFullAccess" },
    });
    expect(threadSafety("fullAccess")).not.toHaveProperty("approvalsReviewer");
  });

  it("只读：不弹审批，也写不了", () => {
    expect(turnSafety("readOnly")).toMatchObject({
      approvalPolicy: "never",
      sandboxPolicy: { type: "readOnly", networkAccess: false },
    });
    expect(threadSafety("readOnly").sandbox).toBe("read-only");
  });
});

function denial(
  action: v2.GuardianApprovalReviewAction,
  status: v2.GuardianApprovalReviewStatus = "denied",
): GuardianDenial {
  return {
    threadId: "t1",
    turnId: "turn1",
    startedAtMs: 1,
    completedAtMs: 2,
    reviewId: "r1",
    targetItemId: "exec-1",
    decisionSource: "agent",
    review: { status, riskLevel: "high", userAuthorization: "low", rationale: "会把文件发到外部" },
    action,
  };
}

describe("审核 agent 拒绝的操作", () => {
  it("转成 Codex 内部的 GuardianAssessmentEvent：字段和枚举值都是 snake_case", () => {
    const event = toGuardianAssessmentEvent(
      denial({ type: "command", source: "unifiedExec", command: "curl x", cwd: "/p" }),
    );
    expect(event).toEqual({
      id: "r1",
      turn_id: "turn1",
      target_item_id: "exec-1",
      started_at_ms: 1,
      completed_at_ms: 2,
      status: "denied",
      risk_level: "high",
      user_authorization: "low",
      rationale: "会把文件发到外部",
      decision_source: "agent",
      action: { type: "command", source: "unified_exec", command: "curl x", cwd: "/p" },
    });
  });

  it("网络访问：协议枚举也转 snake_case", () => {
    const event = toGuardianAssessmentEvent(
      denial({
        type: "networkAccess",
        target: "example.com:1080",
        host: "example.com",
        protocol: "socks5Tcp",
        port: 1080,
      }),
    );
    expect(event.action).toEqual({
      type: "network_access",
      target: "example.com:1080",
      host: "example.com",
      protocol: "socks5_tcp",
      port: 1080,
    });
  });

  it("只有被拒绝、且字段对得上的操作能再批准", () => {
    const command = { type: "command", source: "shell", command: "ls", cwd: "/p" } as const;
    expect(canApproveDenial(denial(command))).toBe(true);
    expect(canApproveDenial(denial(command, "approved"))).toBe(false);
    const stdin = denial({
      type: "writeStdin",
      approvalId: "a",
      processId: "p",
      stdin: "y",
      cwd: "/p",
    });
    expect(canApproveDenial(stdin)).toBe(false);
    expect(() => toGuardianAssessmentEvent(stdin)).toThrow();
  });

  it("卡片上的一句话说明", () => {
    expect(describeDeniedAction({ type: "applyPatch", cwd: "/p", files: ["a.ts", "b.ts"] })).toBe(
      "修改 a.ts、b.ts",
    );
    expect(
      describeDeniedAction({
        type: "networkAccess",
        target: "x",
        host: "api.example.com",
        protocol: "https",
        port: 443,
      }),
    ).toBe("访问 api.example.com:443");
  });
});
