import type { NoteBlock } from "@sololab/desktop/api";
import { t } from "../../lib/i18n/index.ts";

const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** 按可见字符计数，空白不计；组合 Emoji 算一个字符。 */
export function countNoteText(text: string): number {
  let count = 0;
  for (const { segment } of characters.segment(text)) {
    if (/\S/u.test(segment)) count++;
  }
  return count;
}

export function countNoteBody(
  blocks: NoteBlock[],
  labelOf: (id: string) => string | undefined = () => undefined,
): number {
  function contentText(value: unknown): string {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.map(contentText).join("");
    if (!value || typeof value !== "object") return "";
    const item = value as Record<string, unknown>;
    if (item.type === "noteLink") {
      const props = item.props as { id?: string } | undefined;
      return labelOf(props?.id ?? "") ?? t("notes.link.deleted");
    }
    if (typeof item.text === "string") return item.text;
    return ["content", "rows", "cells"].map((key) => contentText(item[key])).join("");
  }
  let count = 0;
  for (const block of blocks) {
    count += countNoteText(contentText(block.content));
    if (block.type === "mindmap" && typeof block.props?.outline === "string") {
      count += countNoteText(block.props.outline);
    }
    if (typeof block.props?.caption === "string") count += countNoteText(block.props.caption);
    if (block.children) count += countNoteBody(block.children, labelOf);
  }
  return count;
}
