import type { AgentPromptInput, RequestPermissionOutcome } from "@sololab/desktop/api";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { AgentTimelineItem } from "@/lib/coding/session-reducer.ts";
import { codingContentWidthClass, usePreferences } from "@/lib/preferences.ts";
import { CodingTimeline } from "@/pages/coding/coding-timeline.tsx";
import {
  AGENT_OUTPUT_SCENARIOS,
  DEFAULT_MARKDOWN_SANDBOX_TEXT,
  STREAMING_FRAMES,
} from "./fixtures.ts";

type ModeId = (typeof AGENT_OUTPUT_SCENARIOS)[number]["id"] | "streaming-demo" | "markdown-sandbox";

type TabItem = {
  id: ModeId;
  title: string;
  description: string;
};

const TABS: TabItem[] = [
  ...AGENT_OUTPUT_SCENARIOS.map((item) => ({
    id: item.id,
    title: item.title,
    description: item.description,
  })),
  {
    id: "streaming-demo",
    title: "流式输出模拟",
    description: "按节奏逐步播放思考 → 工具调用 → 流式 Markdown，方便观察动态过渡与折叠态",
  },
  {
    id: "markdown-sandbox",
    title: "Markdown 实时沙盒",
    description: "左侧直接粘贴或修改 Markdown，右侧使用真实 CodingTimeline 实时预览排版",
  },
];

export function AgentOutputPrototype() {
  const prefs = usePreferences();
  const [activeMode, setActiveMode] = useState<ModeId>("full-workflow");
  const [forceRunning, setForceRunning] = useState<boolean | null>(null);
  const [resolvedPermissionIds, setResolvedPermissionIds] = useState<string[]>([]);
  const [eventLog, setEventLog] = useState<string>(
    "点击审批、问卷或图片预览时，这里会显示交互日志",
  );

  // 流式模拟状态
  const [frameIndex, setFrameIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);

  // Markdown 实时沙盒文本
  const [sandboxMarkdown, setSandboxMarkdown] = useState(DEFAULT_MARKDOWN_SANDBOX_TEXT);

  const activeScenario = useMemo(
    () => AGENT_OUTPUT_SCENARIOS.find((item) => item.id === activeMode),
    [activeMode],
  );
  const activeTab = TABS.find((tab) => tab.id === activeMode) ?? TABS[0];

  useEffect(() => {
    if (activeMode !== "streaming-demo" || !isPlaying) return;
    if (frameIndex >= STREAMING_FRAMES.length - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setFrameIndex((prev) => Math.min(prev + 1, STREAMING_FRAMES.length - 1));
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [activeMode, frameIndex, isPlaying]);

  const sandboxItems = useMemo<AgentTimelineItem[]>(
    () => [
      {
        type: "userMessage",
        id: "sandbox-u1",
        blocks: [{ type: "text", text: "实时预览右侧 Agent 输出排版效果" }],
      },
      {
        type: "agentMessage",
        id: "sandbox-m1",
        text: sandboxMarkdown,
        blocks: [{ type: "text", text: sandboxMarkdown }],
      },
    ],
    [sandboxMarkdown],
  );

  const handleSelectMode = (id: ModeId) => {
    setActiveMode(id);
    setForceRunning(null);
    setResolvedPermissionIds([]);
    if (id === "streaming-demo") {
      setFrameIndex(0);
      setIsPlaying(true);
    }
  };

  const handleRespondPermission = async (requestId: string, outcome: RequestPermissionOutcome) => {
    setResolvedPermissionIds((prev) => (prev.includes(requestId) ? prev : [...prev, requestId]));
    const detail =
      outcome.outcome === "selected" ? `选择 ${outcome.optionId}` : "已取消（cancelled）";
    setEventLog(`权限响应：requestId=${requestId}，结果：${detail}`);
  };

  const handleResend = async (input: AgentPromptInput[]) => {
    const raw = input
      .map((block) => (block.type === "text" ? block.text : `[${block.type}]`))
      .join(" ");
    const preview = raw.replace(/\s+/g, " ").slice(0, 80);
    setEventLog(`触发提交/重发回调：「${preview}${raw.length > 80 ? "…" : ""}」`);
    return true;
  };

  const widthClass = codingContentWidthClass(prefs.codingContentWidth);
  const currentStreamFrame = STREAMING_FRAMES[frameIndex] ?? STREAMING_FRAMES[0];

  const visibleApprovals = activeScenario?.approvals?.filter(
    (item) => !resolvedPermissionIds.includes(item.requestId),
  );
  const effectiveIsRunning =
    forceRunning ??
    (activeMode === "streaming-demo"
      ? (currentStreamFrame?.isRunning ?? false)
      : (activeScenario?.isRunning ?? false));

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 场景切换与控制条 */}
      <div className="shrink-0 border-b border-border bg-card/50 px-5 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {TABS.map((tab) => {
            const active = tab.id === activeMode;
            return (
              <Button
                key={tab.id}
                variant={active ? "default" : "outline"}
                size="xs"
                onClick={() => handleSelectMode(tab.id)}
              >
                {tab.title}
              </Button>
            );
          })}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>{activeTab?.description}</span>

          <div className="flex items-center gap-2">
            {activeMode === "streaming-demo" ? (
              <>
                <Badge variant="secondary">{currentStreamFrame?.label}</Badge>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    if (frameIndex >= STREAMING_FRAMES.length - 1) {
                      setFrameIndex(0);
                      setIsPlaying(true);
                    } else {
                      setIsPlaying((prev) => !prev);
                    }
                  }}
                >
                  {isPlaying ? <Pause className="size-3" /> : <Play className="size-3" />}
                  {isPlaying ? "暂停" : "播放"}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setIsPlaying(false);
                    setFrameIndex((prev) => (prev + 1) % STREAMING_FRAMES.length);
                  }}
                >
                  <SkipForward className="size-3" />
                  下一帧
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setFrameIndex(0);
                    setIsPlaying(true);
                  }}
                >
                  <RotateCcw className="size-3" />
                  重播
                </Button>
              </>
            ) : activeMode === "markdown-sandbox" ? (
              <Button
                size="xs"
                variant="outline"
                onClick={() => setSandboxMarkdown(DEFAULT_MARKDOWN_SANDBOX_TEXT)}
              >
                <RotateCcw className="size-3" />
                重置示例文本
              </Button>
            ) : (
              <>
                <Button
                  size="xs"
                  variant={effectiveIsRunning ? "secondary" : "outline"}
                  onClick={() => setForceRunning(!effectiveIsRunning)}
                >
                  isRunning: {effectiveIsRunning ? "true" : "false"}
                </Button>
                {resolvedPermissionIds.length > 0 && (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      setResolvedPermissionIds([]);
                      setEventLog("已重置审批卡片状态");
                    }}
                  >
                    <RotateCcw className="size-3" />
                    恢复审批卡片
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* 主展示区 */}
      {activeMode === "markdown-sandbox" ? (
        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          <div className="flex min-h-0 flex-col bg-muted/20">
            <div className="flex items-center justify-between border-b border-border px-4 py-2 text-xs text-muted-foreground">
              <span>Markdown 输入（直接编辑或粘贴真实 Agent 回复）</span>
              <span>{sandboxMarkdown.length} 字符</span>
            </div>
            <textarea
              value={sandboxMarkdown}
              onChange={(event) => setSandboxMarkdown(event.target.value)}
              spellCheck={false}
              className="min-h-0 flex-1 resize-none bg-transparent p-4 font-mono text-xs leading-relaxed text-foreground outline-none"
            />
          </div>

          <div className="min-h-0 overflow-y-auto bg-background">
            <div className="mx-auto w-full max-w-[792px] px-9 py-6" data-selectable="">
              <CodingTimeline items={sandboxItems} onResend={handleResend} />
            </div>
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto bg-background">
          <div
            className={`mx-auto w-full px-9 py-6 transition-[max-width] ${widthClass}`}
            data-selectable=""
          >
            <CodingTimeline
              items={
                activeMode === "streaming-demo"
                  ? (currentStreamFrame?.items ?? [])
                  : (activeScenario?.items ?? [])
              }
              isRunning={effectiveIsRunning}
              approvals={visibleApprovals}
              onRespondPermission={handleRespondPermission}
              answerable={activeScenario?.answerable}
              onResend={handleResend}
              startedAtMs={activeScenario?.startedAtMs}
              completedAtMs={effectiveIsRunning ? undefined : activeScenario?.completedAtMs}
            />
          </div>
        </div>
      )}

      {/* 底部 mock 回调日志条 */}
      <div className="flex shrink-0 items-center justify-between border-t border-border bg-muted/30 px-5 py-1.5 text-xs text-muted-foreground">
        <span className="truncate">{eventLog}</span>
        <span className="shrink-0 font-mono opacity-75">
          apps/ui-lab/src/prototypes/agent-output
        </span>
      </div>
    </div>
  );
}
