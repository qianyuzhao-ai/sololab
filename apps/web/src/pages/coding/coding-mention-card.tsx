import { PenTool, X } from "lucide-react";
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "../../components/ui/attachment.tsx";
import { Button } from "../../components/ui/button.tsx";
import type { CodingMention } from "../../lib/coding/agent-mentions.ts";
import { PageIcon } from "../notes/page-icon.tsx";
import { McpMentionIcon } from "./coding-mention-menu.tsx";

export function mentionDisplayMeta(mention: CodingMention): {
  title: string;
  description: string;
  tooltip: string;
} {
  if (mention.kind === "mcp") {
    return {
      title: `@${mention.label}`,
      description: "本地 MCP",
      tooltip: `主动调用 ${mention.server}（${mention.label}）`,
    };
  }
  if (mention.kind === "canvas") {
    return {
      title: mention.title,
      description: "SoloLab 画布",
      tooltip: `SoloLab 画布：${mention.title}`,
    };
  }
  const description = mention.trail ? `笔记 · ${mention.trail}` : "SoloLab 笔记";
  return {
    title: mention.title,
    description,
    tooltip: mention.trail
      ? `SoloLab 笔记：${mention.trail} / ${mention.title}`
      : `SoloLab 笔记：${mention.title}`,
  };
}

export function MentionVisualIcon({ mention }: { mention: CodingMention }) {
  if (mention.kind === "mcp") {
    return <McpMentionIcon server={mention.server} className="" />;
  }
  if (mention.kind === "canvas") {
    return <PenTool aria-hidden="true" />;
  }
  return <PageIcon icon={mention.icon} />;
}

/**
 * Coding 引用条目的展示元信息与小标签卡片组件（时间线历史与 Storybook 复用）。
 * 沿用现有的 `Attachment` `size="sm"` 组件，不另造新样式。
 */
export function CodingMentionCard({
  mention,
  disabled,
  onRemove,
}: {
  mention: CodingMention;
  disabled?: boolean;
  onRemove: () => void;
}) {
  const { title, description, tooltip } = mentionDisplayMeta(mention);
  return (
    <div className="relative w-fit max-w-full shrink-0" title={tooltip}>
      <Attachment size="sm" className="max-w-56 min-w-36 pr-7">
        <AttachmentMedia>
          <MentionVisualIcon mention={mention} />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>{title}</AttachmentTitle>
          <AttachmentDescription>{description}</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Button
        type="button"
        variant="secondary"
        size="icon-xs"
        className="absolute right-1 top-1 rounded-full shadow-sm"
        aria-label={`移除 ${title}`}
        disabled={disabled}
        onClick={onRemove}
      >
        <X />
      </Button>
    </div>
  );
}
