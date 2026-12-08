import type { NoteBlock } from "@sololab/desktop/api";
import { t } from "../../lib/i18n/index.ts";

export type NoteHeading = { id: string; level: number; text: string };

export function scrollToNoteHeading(root: HTMLElement | undefined, id: string): void {
  const block = Array.from(root?.querySelectorAll<HTMLElement>(".bn-block[data-id]") ?? []).find(
    (element) => element.dataset.id === id,
  );
  if (!block) return;
  for (let parent = block.parentElement; parent && parent !== root; parent = parent.parentElement) {
    if (parent.classList.contains("bn-toggle-wrapper")) {
      parent
        .querySelector<HTMLButtonElement>(':scope > .bn-toggle-button[aria-expanded="false"]')
        ?.click();
    }
  }
  block.scrollIntoView({ block: "start", behavior: "instant" });
}

function inlineText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((item) => {
      if (typeof item !== "object" || item === null) return "";
      if ("text" in item && typeof item.text === "string") return item.text;
      return "content" in item ? inlineText(item.content) : "";
    })
    .join("");
}

export function collectNoteHeadings(blocks: NoteBlock[]): NoteHeading[] {
  const headings: NoteHeading[] = [];
  for (const block of blocks) {
    if (block.type === "heading" && block.id) {
      const level = block.props?.level;
      if (typeof level === "number" && level >= 1 && level <= 3) {
        headings.push({
          id: block.id,
          level,
          text: inlineText(block.content).trim() || t("notes.outline.untitledHeading"),
        });
      }
    }
    if (block.children) headings.push(...collectNoteHeadings(block.children));
  }
  return headings;
}
