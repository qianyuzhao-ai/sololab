import type { CodexClient, v2 } from "@sololab/codex-protocol";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "../../components/ui/accordion.tsx";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
} from "../../components/ui/code-block.tsx";
import { DropdownMenuItem } from "../../components/ui/dropdown-menu.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs.tsx";
import { useHighlightedCode } from "../../hooks/use-highlighted-code.ts";
import { latestTurnDiff, splitUnifiedDiff } from "../../lib/coding/diff.ts";
import { type CodingTurn, mergeTurns } from "../../lib/coding/thread-reducer.ts";

import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

const WORKSPACE_DIFF_LIMIT = 512 * 1024;

export function CodingDiffPanel({
  client,
  threadId,
  project,
  defaultSource = "codex",
  ...controls
}: {
  client: CodexClient;
  threadId?: string;
  project?: string;
  /** 打开时先看哪一份：Codex 的改动，还是工作区的 git diff（/diff 用）。 */
  defaultSource?: "codex" | "git";
} & CodingPanelControls) {
  const [source, setSource] = useState<"codex" | "git">(defaultSource);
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
  // /diff 打开时直接看工作区改动，挂载后读一次。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在挂载时按初始来源读取
  useEffect(() => {
    if (defaultSource === "git") void workspace.refetch();
  }, []);
  const files =
    source === "git"
      ? splitUnifiedDiff(workspace.data ?? "")
      : latestTurnDiff(mergeTurns(history.data ?? [], live.data ?? []));

  return (
    <aside id="coding-diff" aria-label="改动" className="h-full min-h-0 bg-background">
      <Tabs
        value={source}
        onValueChange={(value) => {
          setSource(value === "git" ? "git" : "codex");
          if (value === "git") void workspace.refetch();
        }}
        className="h-full min-h-0 gap-0"
      >
        <CodingPanelHeader
          title="改动"
          {...controls}
          tabs={
            <TabsList aria-label="改动来源">
              <TabsTrigger value="codex">会话</TabsTrigger>
              <TabsTrigger value="git" disabled={!project}>
                工作区
              </TabsTrigger>
            </TabsList>
          }
          menu={
            <DropdownMenuItem
              disabled={!project || workspace.isFetching}
              onSelect={() => {
                setSource("git");
                void workspace.refetch();
              }}
            >
              刷新工作区改动
            </DropdownMenuItem>
          }
        />
        <TabsContent value={source} className="min-h-0 overflow-auto overscroll-contain px-4 py-3">
          {source === "git" && (
            <p className="mb-2 text-xs text-muted-foreground">
              显示已跟踪文件相对 HEAD 的改动，最多 512 KB。可从更多菜单刷新。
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
        </TabsContent>
      </Tabs>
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
