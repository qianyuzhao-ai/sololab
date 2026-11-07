import type { v2 } from "@sololab/codex-protocol";
import { ChevronRight, FileCode2, Terminal } from "lucide-react";
import type { ReactNode } from "react";
import { Markdown } from "../../components/markdown.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";

export function CodingTimeline({ items }: { items: v2.ThreadItem[] }) {
  return (
    <ol aria-label="对话记录" className="flex flex-col gap-4">
      {items.map((item) => (
        <TimelineItem key={item.id} item={item} />
      ))}
    </ol>
  );
}

function TimelineItem({ item }: { item: v2.ThreadItem }) {
  switch (item.type) {
    case "userMessage":
      return (
        <li className="flex justify-end">
          <div
            data-selectable
            className="max-w-4/5 break-words whitespace-pre-wrap rounded-bubble bg-muted px-4 py-2.5 text-sm"
          >
            {item.content.map((part) => (part.type === "text" ? part.text : "［附件］")).join("\n")}
          </div>
        </li>
      );
    case "agentMessage":
    case "plan":
      return item.text ? (
        <li className="min-w-0 text-sm">
          <Markdown text={item.text} />
        </li>
      ) : null;
    case "reasoning":
      return item.summary.length ? (
        <Step title="思考摘要">
          <Markdown text={item.summary.join("\n\n")} />
        </Step>
      ) : null;
    case "commandExecution":
      return (
        <Step
          icon={<Terminal className="size-4 shrink-0" />}
          title={<code className="truncate font-mono">{item.command}</code>}
          detail={item.exitCode === null ? undefined : `退出码 ${item.exitCode}`}
        >
          {item.aggregatedOutput ? (
            <pre
              data-selectable
              className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs"
            >
              {item.aggregatedOutput}
            </pre>
          ) : (
            <p>暂无命令输出。</p>
          )}
        </Step>
      );
    case "fileChange":
      return (
        <Step
          icon={<FileCode2 className="size-4 shrink-0" />}
          title={`改动了 ${item.changes.length} 个文件`}
        >
          <ul data-selectable className="flex flex-col gap-1 break-all font-mono text-xs">
            {item.changes.map((change) => (
              <li key={change.path}>{change.path}</li>
            ))}
          </ul>
        </Step>
      );
    default:
      return null;
  }
}

function Step({
  title,
  icon,
  detail,
  children,
}: {
  title: ReactNode;
  icon?: ReactNode;
  detail?: string;
  children: ReactNode;
}) {
  return (
    <li className="min-w-0">
      <Collapsible className="overflow-hidden rounded-lg border border-border">
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            className="group/step w-full justify-start rounded-none px-3 text-muted-foreground hover:bg-foreground/20!"
          >
            <ChevronRight className="size-3.5 shrink-0 group-aria-expanded/step:rotate-90" />
            {icon}
            {title}
            {detail && <span className="ml-auto shrink-0 text-xs">{detail}</span>}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t border-border bg-muted px-3 py-2 text-sm">
          {children}
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}
