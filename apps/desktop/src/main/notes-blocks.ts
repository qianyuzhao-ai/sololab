/** 从笔记的块里往外拿东西：能搜的字、链到了谁、用了哪些附件。 */
import { ASSET_PREFIX, NOTE_LINK_TYPE, type NoteBlock } from "../shared/notes.ts";

/** 块里哪些字段是给人看的字：正文（text，简写时是 content）、图片说明、文件名、思维导图大纲。 */
const SEARCHABLE_KEYS = new Set(["text", "content", "caption", "name", "outline"]);

/** 把一篇笔记里能搜的字都拿出来：正文的文字，加上图片说明、思维导图大纲这类写在属性里的字。 */
export function plainText(blocks: NoteBlock[]): string {
  const parts: string[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (typeof value === "object" && value !== null) {
      for (const [key, inner] of Object.entries(value)) {
        if (typeof inner !== "string") walk(inner);
        else if (SEARCHABLE_KEYS.has(key)) {
          if (inner.trim()) parts.push(inner.trim());
        }
      }
    }
  };
  walk(blocks);
  return parts.join("\n");
}

/** 一篇笔记里链到了哪些笔记（目标的 id，不重复）。 */
export function linkedIds(blocks: NoteBlock[]): string[] {
  const ids = new Set<string>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (typeof value === "object" && value !== null) {
      const { type, props } = value as { type?: unknown; props?: { id?: unknown } };
      if (type === NOTE_LINK_TYPE && typeof props?.id === "string" && props.id) ids.add(props.id);
      else for (const inner of Object.values(value)) walk(inner);
    }
  };
  walk(blocks);
  return [...ids];
}

/** 正文里引用了哪些附件（文件名）。 */
export function usedAssets(blocks: NoteBlock[]): Set<string> {
  const used = new Set<string>();
  const walk = (value: unknown) => {
    if (typeof value === "string") {
      if (!value.startsWith(ASSET_PREFIX)) return;
      try {
        used.add(decodeURIComponent(value.slice(ASSET_PREFIX.length)));
      } catch {
        // 地址写坏了，当没有。
      }
    } else if (typeof value === "object" && value !== null) {
      for (const inner of Object.values(value)) walk(inner);
    }
  };
  walk(blocks);
  return used;
}
