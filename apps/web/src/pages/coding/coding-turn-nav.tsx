import { stripInjectedMemoryText, stripInjectedSkillsText } from "@sololab/desktop/api";
import { type RefObject, useEffect, useRef, useState } from "react";
import { stripInjectedMentionsText } from "../../lib/coding/agent-mentions.ts";
import {
  extractLocalAttachments,
  stripLocalAttachmentsText,
} from "../../lib/coding/local-attachments.ts";
import type { AgentTurn } from "../../lib/coding/session-reducer.ts";
import { t as translate, useT } from "../../lib/i18n/index.ts";

export interface TurnNavItem {
  id: string;
  prompt: string;
  reply: string;
  time?: string;
}

function stripMarkdownForPreview(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => {
      const inner = block.replace(/^```[^\n]*\n?/, "").replace(/\n?```$/, "");
      return inner.trim();
    })
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/(\*\*|__|\*|_|~~|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatClockTime(timestampMs?: number): string | undefined {
  if (timestampMs == null || !Number.isFinite(timestampMs)) return undefined;
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return undefined;
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

/**
 * 从会话轮次中提取左侧消息导航条目（仅包含用户发过消息的轮次）。
 */
export function extractTurnNavItems(turns: AgentTurn[]): TurnNavItem[] {
  const result: TurnNavItem[] = [];
  for (const turn of turns) {
    const userItems = turn.items.filter((item) => item.type === "userMessage");
    if (userItems.length === 0) continue;

    const textParts: string[] = [];
    let hasImage = false;
    let hasAttachment = false;
    for (const userItem of userItems) {
      const rawTextParts: string[] = [];
      for (const block of userItem.blocks) {
        if (block.type === "text") {
          rawTextParts.push(block.text);
        } else if (block.type === "image") {
          hasImage = true;
        } else {
          hasAttachment = true;
        }
      }
      if (rawTextParts.length > 0) {
        const cleanedBase = stripInjectedMentionsText(
          stripInjectedSkillsText(stripInjectedMemoryText(rawTextParts.join("\n"))),
        );
        if (extractLocalAttachments(cleanedBase).length > 0) {
          hasAttachment = true;
        }
        const cleaned = stripLocalAttachmentsText(cleanedBase).trim();
        if (cleaned) {
          textParts.push(cleaned);
        }
      }
    }

    const prompt =
      textParts.join(" ").replace(/\s+/g, " ").trim() ||
      (hasImage
        ? translate("coding.turnNav.sentImage")
        : hasAttachment
          ? translate("coding.turnNav.sentAttachment")
          : translate("coding.turnNav.emptyMessage"));

    const replyParts = turn.items
      .filter((item) => item.type === "agentMessage" && item.text.trim())
      .map((item) => (item.type === "agentMessage" ? item.text.trim() : ""));
    const rawReply = replyParts.at(-1) ?? "";
    const reply =
      stripMarkdownForPreview(rawReply) ||
      (turn.status === "inProgress"
        ? translate("coding.turnNav.replying")
        : turn.status === "cancelled"
          ? translate("coding.turnNav.stopped")
          : turn.status === "failed"
            ? (turn.error ?? translate("coding.turnNav.failed"))
            : "");

    result.push({
      id: turn.id,
      prompt,
      reply,
      time: formatClockTime(turn.startedAtMs),
    });
  }
  return result;
}

export interface CodingTurnNavProps {
  items: TurnNavItem[];
  viewportRef?: RefObject<HTMLDivElement | null>;
  /** 可选受控激活轮次（主要用于 Storybook 展示）。 */
  activeId?: string;
  /** 可选受控悬停轮次（主要用于 Storybook 展示）。 */
  defaultHoveredId?: string | null;
  onSelect: (turnId: string) => void;
}

/**
 * 聊天框左侧轮次导航：竖排圆点对应每次用户发消息的轮次，
 * 悬停圆点在右侧弹出预览卡片，点击平滑跳转到对应轮次。
 */
export function CodingTurnNav({
  items,
  viewportRef,
  activeId: controlledActiveId,
  defaultHoveredId = null,
  onSelect,
}: CodingTurnNavProps) {
  const { t } = useT();
  const [trackedActiveId, setTrackedActiveId] = useState<string | undefined>(
    () => items.at(-1)?.id,
  );
  const [hoveredId, setHoveredId] = useState<string | null>(defaultHoveredId);
  const [cardTop, setCardTop] = useState<number | null>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const dotRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const activeId = controlledActiveId ?? trackedActiveId ?? items.at(-1)?.id;

  // 当轮次列表变化（新发消息或切换会话）时，刷新当前视口所在的激活轮次。
  useEffect(() => {
    if (controlledActiveId !== undefined) return;
    const viewport = viewportRef?.current;
    if (!viewport || items.length === 0) {
      setTrackedActiveId(items.at(-1)?.id);
      return;
    }

    let frame = 0;
    const computeActive = () => {
      frame = 0;
      const nodes = viewport.querySelectorAll<HTMLElement>("[data-turn-id]");
      if (nodes.length === 0) return;

      const atBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 24;
      if (atBottom) {
        const lastId = items.at(-1)?.id;
        if (lastId) setTrackedActiveId(lastId);
        return;
      }

      const vpRect = viewport.getBoundingClientRect();
      const anchorY = vpRect.top + Math.min(140, vpRect.height * 0.28);
      let currentId = items[0]?.id;
      for (const node of nodes) {
        const id = node.dataset.turnId;
        if (!id) continue;
        const rect = node.getBoundingClientRect();
        if (rect.top <= anchorY) {
          currentId = id;
        } else {
          break;
        }
      }
      if (currentId) setTrackedActiveId(currentId);
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(computeActive);
    };

    computeActive();
    viewport.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [controlledActiveId, items, viewportRef]);

  // 悬停时让右侧预览卡片的中心对齐当前圆点。
  useEffect(() => {
    if (!hoveredId) {
      setCardTop(null);
      return;
    }
    const rail = railRef.current;
    const dot = dotRefs.current.get(hoveredId);
    if (!rail || !dot) return;
    const railRect = rail.getBoundingClientRect();
    const dotRect = dot.getBoundingClientRect();
    setCardTop(dotRect.top - railRect.top + dotRect.height / 2);
  }, [hoveredId]);

  if (items.length === 0) return null;

  const hoveredIndex = hoveredId ? items.findIndex((item) => item.id === hoveredId) : -1;
  const hoveredItem = hoveredIndex >= 0 ? items[hoveredIndex] : null;

  return (
    <nav
      aria-label={t("coding.turnNav.aria")}
      className="pointer-events-none absolute inset-y-0 left-2.5 z-20 flex items-center pb-[calc(var(--composer-height,0px)+var(--spacing)*6)]"
    >
      <div
        ref={railRef}
        className="pointer-events-auto relative flex max-h-[65%] flex-col items-center"
      >
        <div className="scrollbar-none flex flex-col items-center gap-1 overflow-y-auto py-1.5">
          {items.map((item, index) => {
            const isActive = item.id === activeId;
            const isHovered = item.id === hoveredId;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  if (node) dotRefs.current.set(item.id, node);
                  else dotRefs.current.delete(item.id);
                }}
                type="button"
                aria-label={t("coding.turnNav.jumpAria", {
                  index: index + 1,
                  prompt: item.prompt,
                })}
                aria-current={isActive ? "location" : undefined}
                className="group flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-ring"
                onMouseEnter={() => setHoveredId(item.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
                onFocus={() => setHoveredId(item.id)}
                onBlur={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
                onClick={() => {
                  setTrackedActiveId(item.id);
                  onSelect(item.id);
                }}
              >
                <span
                  aria-hidden="true"
                  className={`rounded-full transition-all duration-150 ${
                    isActive
                      ? "h-3.5 w-[3px] bg-foreground"
                      : isHovered
                        ? "h-2.5 w-[3px] bg-foreground/80"
                        : "size-1 bg-muted-foreground/45 group-hover:h-2.5 group-hover:w-[3px] group-hover:bg-foreground/80"
                  }`}
                />
              </button>
            );
          })}
        </div>

        {hoveredItem && (
          <div
            role="tooltip"
            style={cardTop != null ? { top: `${cardTop}px` } : undefined}
            className="pointer-events-none absolute left-full z-30 ml-2 w-72 -translate-y-1/2 rounded-xl border border-border bg-popover p-3.5 text-left shadow-elevation-floating"
          >
            <div className="line-clamp-2 text-sm font-semibold text-foreground">
              {hoveredItem.prompt}
            </div>
            {hoveredItem.reply && (
              <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                {hoveredItem.reply}
              </p>
            )}
            <div className="mt-2.5 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {hoveredIndex + 1} of {items.length}
              </span>
              {hoveredItem.time && <span>{hoveredItem.time}</span>}
            </div>
          </div>
        )}
      </div>
    </nav>
  );
}
