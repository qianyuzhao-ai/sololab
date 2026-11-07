import type { LocalCall } from "@sololab/protocol";
import { Dialog } from "./dialog.tsx";
import { Button } from "./ui/button.tsx";

export function LocalMcpConfirm({
  call,
  onAnswer,
}: {
  call: LocalCall;
  onAnswer: (accepted: boolean) => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onAnswer(false);
      }}
      title="允许本机 MCP 调用？"
      description={`${call.agentName} 想调用 ${call.tool}。请检查参数，再决定是否执行。`}
      footer={
        <div className="ml-auto flex gap-3">
          <Button type="button" variant="outline" onClick={() => onAnswer(false)}>
            拒绝
          </Button>
          <Button type="button" onClick={() => onAnswer(true)}>
            允许这次调用
          </Button>
        </div>
      }
    >
      <pre
        className="m-0 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs"
        data-selectable
      >
        {JSON.stringify(call.args, null, 2)}
      </pre>
    </Dialog>
  );
}
