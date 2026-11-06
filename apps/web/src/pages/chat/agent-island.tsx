import type { AgentDetail, AgentView } from "@sololab/protocol";
import { Link } from "@tanstack/react-router";
import { Pencil, Pin, PinOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AgentAvatar } from "../../components/agent-avatar.tsx";
import { Button } from "../../components/ui/button.tsx";
import { usePinAgent } from "../../lib/use-pin-agent.ts";
import { useAgentActivity, useTasks } from "../../lib/use-user-events.tsx";
import { hasActiveTask } from "../../lib/user-events.ts";

/** 胶囊和面板共用这个名字，浏览器才知道它们是「同一个东西」，在两者之间做形变动画。 */
const ISLAND = "agent-island";

/**
 * 切换展开 / 收起，像 iPhone 的灵动岛那样从胶囊「长」成面板。
 * 用浏览器自带的 View Transitions：先拍一张现在的样子，改完再拍一张，浏览器在两张之间补动画。
 * 不支持这个接口、或者系统开了「减弱动态效果」，就直接切换，不做动画。
 */
function morph(update: () => void) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!document.startViewTransition || reduced) {
    update();
    return;
  }
  document.startViewTransition(() => flushSync(update));
}

/**
 * 对话区顶部的 agent 胶囊。点一下展开成信息面板：头像、名字、状态、模型、人格描述，
 * 下面有「编辑」「置顶」。点面板外面、按 Esc、或者再点一下面板顶上那一行，收回成胶囊。
 */
export function AgentIsland({ agent, detail }: { agent: AgentView; detail?: AgentDetail }) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const activity = useAgentActivity();
  const tasks = useTasks();
  const pin = usePinAgent(agent);
  const status = hasActiveTask(tasks, agent.id)
    ? "进行中"
    : activity[agent.id]?.busy
      ? "正在回复"
      : "空闲";

  const setOpenAnimated = (next: boolean) => morph(() => setOpen(next));

  // 展开时：点面板外面、按 Esc 都收起来。
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const close = () => morph(() => setOpen(false));
    const onPointerDown = (e: PointerEvent) => {
      if (!panelRef.current?.contains(e.target as Node)) close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!open) {
    return (
      <button
        type="button"
        aria-expanded={false}
        aria-label={`${agent.name}的信息`}
        onClick={() => setOpenAnimated(true)}
        style={{ viewTransitionName: ISLAND }}
        className="group flex items-center gap-2 rounded-full bg-background/70 py-1.5 pr-3 pl-1.5 text-foreground shadow-sm ring-1 ring-border backdrop-blur-md transition-[translate,scale,background-color,box-shadow] duration-(--sl-duration-normal) ease-spring outline-none hover:bg-accent hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:hover:-translate-y-0.5 motion-safe:hover:scale-105 motion-safe:active:scale-95"
      >
        {/* hover 时头像晃一下、跳一下，像在打招呼 */}
        <span className="inline-flex origin-bottom motion-safe:group-hover:animate-wiggle">
          <AgentAvatar color={agent.color} size="s" primary={agent.isPrimary} />
        </span>
        <span className="text-base">{agent.name}</span>
      </button>
    );
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={`${agent.name}的信息`}
      tabIndex={-1}
      style={{ viewTransitionName: ISLAND }}
      className="flex w-80 flex-col gap-3 rounded-xl bg-background/80 p-4 text-foreground shadow-lg ring-1 ring-border backdrop-blur-md outline-none"
    >
      <button
        type="button"
        aria-expanded
        aria-label="收起"
        onClick={() => setOpenAnimated(false)}
        className="flex items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <AgentAvatar color={agent.color} size="l" primary={agent.isPrimary} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-lg font-medium">{agent.name}</span>
          <span className="text-xs text-muted-foreground">
            {agent.isPrimary ? "主 agent" : "工作 agent"} · {status}
          </span>
        </span>
      </button>

      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex gap-3">
          <dt className="w-10 shrink-0 text-muted-foreground">模型</dt>
          <dd className="min-w-0 truncate">{detail?.model?.model ?? "还没配置"}</dd>
        </div>
        <div className="flex gap-3">
          <dt className="w-10 shrink-0 text-muted-foreground">人格</dt>
          <dd className="line-clamp-3 min-w-0 text-muted-foreground">
            {detail?.persona || "还没写人格描述"}
          </dd>
        </div>
      </dl>

      <div className="flex gap-2">
        <Button variant="outline" size="sm" asChild className="flex-1">
          <Link to="/settings/agents/$agentId" params={{ agentId: agent.id }}>
            <Pencil data-icon="inline-start" />
            编辑
          </Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="flex-1"
          disabled={pin.pending}
          onClick={pin.toggle}
        >
          {pin.isPinned ? <PinOff data-icon="inline-start" /> : <Pin data-icon="inline-start" />}
          {pin.isPinned ? "取消置顶" : "置顶"}
        </Button>
      </div>
    </div>
  );
}
