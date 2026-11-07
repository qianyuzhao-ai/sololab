import type { CodexClient, ReasoningEffort, v2 } from "@sololab/codex-protocol";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquare, Terminal } from "lucide-react";
import { useRef, useState } from "react";
import { Composer } from "../../components/composer.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "../../components/ui/message-scroller.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
import { type CodingTurn, mergeTurns } from "../../lib/coding/thread-reducer.ts";
import { CodingTimeline } from "./coding-timeline.tsx";

const EMPTY_TURNS: CodingTurn[] = [];
const effortLabel: Record<ReasoningEffort, string> = {
  none: "无",
  minimal: "极低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "极高",
};

type CodingMainProps = {
  client: CodexClient;
  project?: string;
  thread?: v2.Thread;
  isNew: boolean;
  error?: string;
};

export function CodingMain(props: CodingMainProps) {
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end" scrollEdgeThreshold={80}>
      <CodingMainContent {...props} />
    </MessageScrollerProvider>
  );
}

function CodingMainContent({ client, project, thread, isNew, error }: CodingMainProps) {
  const [draft, setDraft] = useState("");
  const [model, setModel] = useState<string>();
  const [effort, setEffort] = useState<ReasoningEffort>();
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const sendLock = useRef(false);
  const stopLock = useRef(false);
  const queryClient = useQueryClient();
  const { scrollToEnd } = useMessageScroller();
  const liveKey = ["codex", "thread-live", thread?.id];
  const live = useQuery({ queryKey: liveKey, queryFn: () => EMPTY_TURNS, enabled: false });
  const catalog = useQuery({
    queryKey: ["codex", "models"],
    queryFn: () => client.request<v2.ModelListResponse>("model/list", {}),
    enabled: Boolean(thread),
    staleTime: 60_000,
    retry: false,
  });
  const models = catalog.data?.data.filter((entry) => !entry.hidden) ?? [];
  const selectedModel =
    models.find((entry) => entry.model === (model ?? thread?.model)) ??
    models.find((entry) => entry.isDefault) ??
    models[0];
  const efforts = selectedModel?.supportedReasoningEfforts ?? [];
  const preferredEffort = effort ?? (model ? undefined : (thread?.reasoningEffort ?? undefined));
  const selectedEffort = efforts.some((entry) => entry.reasoningEffort === preferredEffort)
    ? preferredEffort
    : selectedModel?.defaultReasoningEffort;

  const history = useQuery({
    queryKey: ["codex", "thread-preview", thread?.id],
    queryFn: async () => {
      if (!thread) return [];
      const result = await client.request<v2.ThreadReadResponse>("thread/read", {
        threadId: thread.id,
        includeTurns: true,
      });
      return result.thread.turns;
    },
    enabled: Boolean(thread) && !isNew,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const turns = thread
    ? mergeTurns(history.data ?? EMPTY_TURNS, live.data ?? EMPTY_TURNS)
    : EMPTY_TURNS;
  const activeTurn = turns.find((turn) => turn.status === "inProgress");
  const loading = Boolean(thread && !isNew) && history.isPending;
  const loadError = history.isError && !history.data && Boolean(thread && !isNew);

  async function send() {
    const text = draft.trim();
    if (!text || !thread || loading || loadError || sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    setActionError(undefined);
    const input: v2.UserInput[] = [{ type: "text", text, text_elements: [] }];
    try {
      if (activeTurn) {
        await client.request("turn/steer", {
          threadId: thread.id,
          expectedTurnId: activeTurn.id,
          input,
        });
      } else {
        const { turn } = await client.request<v2.TurnStartResponse>("turn/start", {
          threadId: thread.id,
          input,
          model: selectedModel?.model,
          effort: selectedEffort,
          approvalPolicy: "never",
          sandboxPolicy: { type: "readOnly", networkAccess: false },
        });
        queryClient.setQueryData<CodingTurn[]>(liveKey, (previous = []) =>
          previous.some((entry) => entry.id === turn.id) ? previous : [...previous, turn],
        );
      }
      setDraft((value) => (value === draft ? "" : value));
      scrollToEnd({ behavior: "auto" });
    } catch {
      setActionError(activeTurn ? "无法插话，请确认本轮仍在运行。" : "发送失败，请重试。");
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }

  async function stop() {
    if (!thread || !activeTurn || stopLock.current) return;
    stopLock.current = true;
    setActionError(undefined);
    try {
      await client.request("turn/interrupt", { threadId: thread.id, turnId: activeTurn.id });
    } catch {
      setActionError("无法停止，请重试。");
    } finally {
      stopLock.current = false;
    }
  }

  return (
    <section aria-label="当前会话" className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      {error && (
        <p role="alert" className="px-5 pt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <MessageScroller className="size-auto flex-1">
        <MessageScrollerViewport aria-label="Coding 对话">
          <MessageScrollerContent className="mx-auto max-w-190 px-5 py-6">
            {loading ? (
              <p role="status" className="text-sm text-muted-foreground">
                正在读取对话…
              </p>
            ) : loadError ? (
              <div className="flex flex-col items-start gap-2">
                <p role="alert" className="text-sm text-destructive">
                  无法读取对话。
                </p>
                <Button variant="outline" size="sm" onClick={() => void history.refetch()}>
                  重试
                </Button>
              </div>
            ) : turns.length ? (
              turns.map((turn) => (
                <MessageScrollerItem key={turn.id}>
                  <CodingTimeline items={turn.items} />
                  {turn.status === "interrupted" && (
                    <p className="mt-2 text-xs text-muted-foreground">已停止</p>
                  )}
                  {turn.status === "failed" && (
                    <p role="alert" className="mt-2 break-words text-sm text-destructive">
                      {turn.error?.message ?? "这轮对话失败了。"}
                    </p>
                  )}
                </MessageScrollerItem>
              ))
            ) : (
              <div className="m-auto flex max-w-80 flex-col items-center gap-2 text-center">
                <span className="mb-2 grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
                  {thread ? <Terminal className="size-5" /> : <MessageSquare className="size-5" />}
                </span>
                <h3 className="text-lg font-semibold">
                  {thread ? "从第一条消息开始" : project ? "打开一个会话" : "打开一个项目"}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {thread
                    ? "对话和执行记录会显示在这里。"
                    : project
                      ? "从左侧选择已有会话，或新建会话。"
                      : "从左侧选择本地目录，开始一个 Coding 会话。"}
                </p>
              </div>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton aria-label="回到最新消息" />
      </MessageScroller>

      {thread && (
        <footer className="shrink-0 px-5 pb-4">
          <div className="mx-auto flex max-w-180 flex-col gap-2">
            {actionError && (
              <p role="alert" className="text-sm text-destructive">
                {actionError}
              </p>
            )}
            {activeTurn && (
              <p role="status" className="text-xs text-muted-foreground">
                Codex 正在处理…
              </p>
            )}
            <Composer
              value={draft}
              onChange={setDraft}
              onSend={() => void send()}
              onStop={() => void stop()}
              generating={Boolean(activeTurn)}
              allowSteer
              sendPending={sending}
              disabled={loading || loadError}
              placeholder={activeTurn ? "补充指令" : "描述你想完成的任务"}
            />
            <div className="flex flex-wrap items-center gap-2">
              {models.length > 0 && (
                <Select
                  value={selectedModel?.model ?? ""}
                  disabled={sending || Boolean(activeTurn)}
                  onValueChange={(value) => {
                    setModel(value);
                    setEffort(undefined);
                  }}
                >
                  <SelectTrigger aria-label="模型" size="sm">
                    <SelectValue placeholder="模型" />
                  </SelectTrigger>
                  <SelectContent>
                    {models.map((entry) => (
                      <SelectItem key={entry.id} value={entry.model}>
                        {entry.displayName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {efforts.length > 0 && (
                <Select
                  value={
                    efforts.some((entry) => entry.reasoningEffort === selectedEffort)
                      ? selectedEffort
                      : undefined
                  }
                  disabled={sending || Boolean(activeTurn)}
                  onValueChange={(value) => {
                    const option = efforts.find((entry) => entry.reasoningEffort === value);
                    if (option) setEffort(option.reasoningEffort);
                  }}
                >
                  <SelectTrigger aria-label="推理强度" size="sm">
                    <SelectValue placeholder="推理强度" />
                  </SelectTrigger>
                  <SelectContent>
                    {efforts.map(({ reasoningEffort }) => (
                      <SelectItem key={reasoningEffort} value={reasoningEffort}>
                        {effortLabel[reasoningEffort] ?? reasoningEffort}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <span className="text-xs text-muted-foreground">只读模式</span>
            </div>
          </div>
        </footer>
      )}
    </section>
  );
}
