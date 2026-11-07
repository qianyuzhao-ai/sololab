import type { CodexClient, v2 } from "@sololab/codex-protocol";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "../../components/ui/accordion.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
} from "../../components/ui/code-block.tsx";
import { useHighlightedCode } from "../../hooks/use-highlighted-code.ts";
import { latestTurnDiff, splitUnifiedDiff } from "../../lib/coding/diff.ts";
import { type CodingTurn, mergeTurns } from "../../lib/coding/thread-reducer.ts";

const WORKSPACE_DIFF_LIMIT = 512 * 1024;

export function CodingDiffPanel({
  client,
  threadId,
  project,
}: {
  client: CodexClient;
  threadId?: string;
  project?: string;
}) {
  const [source, setSource] = useState<"codex" | "git">("codex");
  const history = useQuery<CodingTurn[]>({
    queryKey: ["codex", "thread-preview", threadId],
    enabled: false,
  });
  const live = useQuery<CodingTurn[]>({
    queryKey: ["codex", "thread-live", threadId],
    enabled: false,
  });
  const workspace = useQuery({
    queryKey: ["codex", "workspace-diff", project],
    enabled: false,
    retry: false,
    queryFn: async () => {
      if (!project) return "";
      const result = await client.request<v2.CommandExecResponse>("command/exec", {
        command: [
          "git",
          "--no-pager",
          "-c",
          "core.quotePath=false",
          "diff",
          "--no-ext-diff",
          "--no-textconv",
          "--no-color",
          "HEAD",
          "--",
        ],
        cwd: project,
        sandboxPolicy: { type: "readOnly", networkAccess: false },
        timeoutMs: 5000,
        outputBytesCap: WORKSPACE_DIFF_LIMIT,
      });
      if (result.exitCode !== 0) throw new Error("无法读取 Git 工作区改动。");
      return result.stdout;
    },
  });
  const files =
    source === "git"
      ? splitUnifiedDiff(workspace.data ?? "")
      : latestTurnDiff(mergeTurns(history.data ?? [], live.data ?? []));

  return (
    <aside id="coding-diff" aria-label="改动" className="flex h-full min-h-0 flex-col bg-sidebar">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold">改动</h2>
        <div className="flex gap-1">
          <Button
            type="button"
            size="xs"
            variant={source === "codex" ? "secondary" : "ghost"}
            aria-pressed={source === "codex"}
            onClick={() => setSource("codex")}
          >
            会话
          </Button>
          <Button
            type="button"
            size="xs"
            variant={source === "git" ? "secondary" : "ghost"}
            aria-pressed={source === "git"}
            disabled={!project || workspace.isFetching}
            onClick={() => {
              setSource("git");
              void workspace.refetch();
            }}
          >
            工作区
          </Button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-4 py-3">
        {source === "git" && (
          <p className="mb-2 text-xs text-muted-foreground">
            显示已跟踪文件相对 HEAD 的改动，最多 512 KB。再次点击「工作区」刷新。
          </p>
        )}
        {source === "git" && workspace.isFetching ? (
          <p role="status" className="text-sm text-muted-foreground">
            正在读取工作区改动…
          </p>
        ) : source === "git" && workspace.isError ? (
          <p role="alert" className="text-sm text-destructive">
            无法读取工作区改动。请确认项目是已有提交的 Git 仓库。
          </p>
        ) : files.length ? (
          <Accordion type="multiple">
            {files.map(({ path, patch }) => (
              <AccordionItem key={path} value={path}>
                <AccordionTrigger className="min-w-0 gap-2">
                  <span className="min-w-0 truncate font-mono" title={path}>
                    {path}
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  {patch ? (
                    <DiffCode patch={patch} />
                  ) : (
                    <p className="text-muted-foreground">暂无改动内容。</p>
                  )}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        ) : (
          <p className="text-sm text-muted-foreground">
            {source === "git"
              ? "工作区暂无改动。"
              : threadId
                ? "此会话暂无改动记录。"
                : "打开会话后可查看改动。"}
          </p>
        )}
      </div>
    </aside>
  );
}

function DiffCode({ patch }: { patch: string }) {
  const lines = useHighlightedCode(patch, "diff");
  return (
    <CodeBlock size="sm">
      <CodeBlockHeader>
        <CodeBlockActions>
          <CodeBlockCopyButton value={patch} aria-label="复制差异" title="复制差异" />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent data-selectable className="max-h-96 text-xs">
        {lines.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 同一文件的差异按行展示，没有独立行 ID。
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}
