import type { CodexClient, v2 } from "@sololab/codex-protocol";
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

type Decision = v2.FileChangeApprovalDecision;
type ApprovalParams =
  | { kind: "command"; request: v2.CommandExecutionRequestApprovalParams }
  | { kind: "file"; request: v2.FileChangeRequestApprovalParams };

export type PendingApproval = ApprovalParams & {
  id: string | number;
  decide: (decision: Decision) => void;
};

export function useCodingApprovals(client: CodexClient, threadId?: string) {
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
