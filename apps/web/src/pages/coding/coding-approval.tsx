import type { CodexConnection, v2 } from "@sololab/codex-protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../../components/ui/card.tsx";
import {
  canApproveDenial,
  describeDeniedAction,
  type GuardianDenial,
  toGuardianAssessmentEvent,
} from "../../lib/coding/guardian.ts";

type Decision = v2.FileChangeApprovalDecision;
type ApprovalParams =
  | { kind: "command"; request: v2.CommandExecutionRequestApprovalParams }
  | { kind: "file"; request: v2.FileChangeRequestApprovalParams };

export type PendingApproval = ApprovalParams & {
  id: string | number;
  decide: (decision: Decision) => void;
};

export function useCodingApprovals(client: CodexConnection, threadId?: string) {
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const pending = useRef(new Map<string | number, PendingApproval>());
  const currentThread = useRef(threadId);

  useLayoutEffect(() => {
    currentThread.current = threadId;
    for (const approval of pending.current.values()) {
      if (approval.request.threadId !== threadId) approval.decide("cancel");
    }
  }, [threadId]);

  useEffect(() => {
    const requests = pending.current;
    function enqueue(id: string | number, params: ApprovalParams) {
      if (params.request.threadId !== currentThread.current || requests.has(id)) {
        return { decision: "cancel" } as const;
      }
      return new Promise<{ decision: Decision }>((resolve) => {
        const approval: PendingApproval = {
          ...params,
          id,
          decide(decision) {
            if (requests.get(id) !== approval) return;
            requests.delete(id);
            setApprovals((current) => current.filter((entry) => entry !== approval));
            resolve({ decision });
          },
        };
        requests.set(id, approval);
        setApprovals((current) => [...current, approval]);
      });
    }

    const unsubscribe = [
      client.handle("item/commandExecution/requestApproval", (request, id) =>
        enqueue(id, { kind: "command", request }),
      ),
      client.handle("item/fileChange/requestApproval", (request, id) =>
        enqueue(id, { kind: "file", request }),
      ),
      client.handle(
        "item/permissions/requestApproval",
        (): v2.PermissionsRequestApprovalResponse => ({
          permissions: {},
          scope: "turn",
        }),
      ),
      client.handle(
        "mcpServer/elicitation/request",
        (): v2.McpServerElicitationRequestResponse => ({
          action: "decline",
          content: null,
          _meta: null,
        }),
      ),
      client.on("serverRequest/resolved", ({ requestId }) =>
        requests.get(requestId)?.decide("cancel"),
      ),
      client.on("turn/completed", ({ threadId: finishedThread, turn }) => {
        for (const approval of requests.values()) {
          if (approval.request.threadId === finishedThread && approval.request.turnId === turn.id) {
            approval.decide("cancel");
          }
        }
      }),
    ];
    return () => {
      for (const stop of unsubscribe) stop();
      for (const approval of requests.values()) approval.decide("cancel");
    };
  }, [client]);

  return approvals.filter((approval) => approval.request.threadId === threadId);
}

export function ApprovalCard({
  approval,
  item,
}: {
  approval: PendingApproval;
  item?: v2.ThreadItem;
}) {
  const command = approval.kind === "command" ? approval.request : undefined;
  const file = approval.kind === "file" ? approval.request : undefined;
  const network = command?.networkApprovalContext;
  const title =
    approval.kind === "file"
      ? "允许修改文件？"
      : network
        ? "允许访问网络？"
        : command?.kind === "writeStdin"
          ? "允许向终端发送输入？"
          : "允许运行命令？";
  const commandText =
    command?.command ?? (item?.type === "commandExecution" ? item.command : undefined);
  const cwd = command?.cwd ?? (item?.type === "commandExecution" ? item.cwd : undefined);
  const changes = item?.type === "fileChange" ? item.changes : [];
  const reason = approval.request.reason;
  const canApprove = Boolean(
    file
      ? file.grantRoot || changes.length
      : network || (command?.kind !== "writeStdin" && commandText),
  );
  return (
    <Card size="sm" aria-label={title}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {reason && <CardDescription>{reason}</CardDescription>}
      </CardHeader>
      <CardContent data-selectable className="flex min-w-0 flex-col gap-1 text-sm wrap-break-word">
        {network && (
          <p>
            {network.protocol} · {network.host}
          </p>
        )}
        {commandText && <code className="whitespace-pre-wrap">{commandText}</code>}
        {cwd && <p className="text-muted-foreground">工作目录 {cwd}</p>}
        {file?.grantRoot && <p>申请写入目录 {file.grantRoot}</p>}
        {changes.length > 0 && (
          <ul className="font-mono">
            {changes.map(({ path }) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
        )}
        {!canApprove && <p>Codex 未提供可核对的操作详情。</p>}
      </CardContent>
      <CardFooter className="flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => approval.decide("decline")}>
          拒绝
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canApprove}
          onClick={() => approval.decide("acceptForSession")}
        >
          这个会话都同意
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!canApprove}
          onClick={() => approval.decide("accept")}
        >
          同意
        </Button>
      </CardFooter>
    </Card>
  );
}

type DenialState = "denied" | "approving" | "approved" | "failed";

export type GuardianDenialEntry = {
  denial: GuardianDenial;
  state: DenialState;
  approve: () => void;
  dismiss: () => void;
};

/**
 * 「自动」模式下被 Codex 审核 agent 拒绝的操作。按会话收集，切走再回来还在，用户关掉或批准后才收起。
 */
export function useGuardianDenials(client: CodexConnection, threadId?: string) {
  const [entries, setEntries] = useState<{ denial: GuardianDenial; state: DenialState }[]>([]);

  useEffect(
    () =>
      client.on("item/autoApprovalReview/completed", (denial) => {
        if (denial.review.status !== "denied") return;
        setEntries((current) =>
          current.some((entry) => entry.denial.reviewId === denial.reviewId)
            ? current
            : [...current, { denial, state: "denied" }],
        );
      }),
    [client],
  );

  function update(reviewId: string, state: DenialState | undefined) {
    setEntries((current) =>
      state
        ? current.map((entry) => (entry.denial.reviewId === reviewId ? { ...entry, state } : entry))
        : current.filter((entry) => entry.denial.reviewId !== reviewId),
    );
  }

  return entries
    .filter(({ denial }) => denial.threadId === threadId)
    .map(
      ({ denial, state }): GuardianDenialEntry => ({
        denial,
        state,
        dismiss: () => update(denial.reviewId, undefined),
        approve: () => {
          update(denial.reviewId, "approving");
          client
            .request<v2.ThreadApproveGuardianDeniedActionResponse>(
              "thread/approveGuardianDeniedAction",
              {
                threadId: denial.threadId,
                event: toGuardianAssessmentEvent(
                  denial,
                ) as v2.ThreadApproveGuardianDeniedActionParams["event"],
              },
            )
            .then(
              () => update(denial.reviewId, "approved"),
              () => update(denial.reviewId, "failed"),
            );
        },
      }),
    );
}

const riskLabel: Record<v2.GuardianRiskLevel, string> = {
  low: "低风险",
  medium: "中风险",
  high: "高风险",
  critical: "极高风险",
};

export function GuardianDenialCard({ entry }: { entry: GuardianDenialEntry }) {
  const { denial, state } = entry;
  const risk = denial.review.riskLevel;
  const approvable = canApproveDenial(denial);
  const title = state === "approved" ? "已允许这个操作" : "Codex 审核拒绝了这个操作";
  return (
    <Card size="sm" aria-label={title}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {state === "approved"
            ? "发一条消息让 Codex 继续，它会重试这个操作。"
            : [risk && riskLabel[risk], denial.review.rationale].filter(Boolean).join(" · ") ||
              "Codex 认为这个操作有风险，没有执行。"}
        </CardDescription>
      </CardHeader>
      <CardContent data-selectable className="flex min-w-0 flex-col gap-1 text-sm wrap-break-word">
        <code className="whitespace-pre-wrap">{describeDeniedAction(denial.action)}</code>
        {state === "failed" && <p className="text-destructive">没能提交，请重试。</p>}
        {!approvable && state !== "approved" && <p>这种操作不支持在这里再批准。</p>}
      </CardContent>
      <CardFooter className="flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={entry.dismiss}>
          {state === "approved" ? "关闭" : "忽略"}
        </Button>
        {state !== "approved" && (
          <Button
            type="button"
            size="sm"
            disabled={!approvable || state === "approving"}
            onClick={entry.approve}
          >
            {state === "approving" ? "正在提交…" : "仍然允许"}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
