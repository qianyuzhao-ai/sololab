import { ASSET_PREFIX, NOTE_LINK_TYPE, type NoteBlock } from "@sololab/desktop/api";
import { t } from "../../lib/i18n/index.ts";

/** 导出时把应用专有内容换成通用块，只改副本。表格和嵌套内容也走同一遍。 */
export async function prepareNoteExport(
  blocks: NoteBlock[],
  labelOf: (id: string) => string | undefined,
  readAsset: (url: string) => Promise<string>,
): Promise<NoteBlock[]> {
  const assets = new Map<string, Promise<string>>();
  async function visit(value: unknown): Promise<unknown> {
    if (Array.isArray(value)) return Promise.all(value.map(visit));
    if (!value || typeof value !== "object") return value;
    const item = value as Record<string, unknown>;
    const props = item.props as Record<string, unknown> | undefined;
    if (item.type === NOTE_LINK_TYPE) {
      return {
        type: "text",
        text: labelOf(String(props?.id ?? "")) ?? t("notes.link.deleted"),
        styles: {},
      };
    }
    const copy = Object.fromEntries(
      await Promise.all(
        Object.entries(item).map(async ([key, inner]) => [key, await visit(inner)]),
      ),
    );
    if (item.type === "mindmap") {
      return {
        id: item.id,
        type: "codeBlock",
        props: { language: "text" },
        content: [{ type: "text", text: String(props?.outline ?? ""), styles: {} }],
        children: copy.children,
      };
    }
    if (item.type === "callout") {
      const quoteProps: Record<string, unknown> = {};
      if (typeof props?.backgroundColor === "string") {
        quoteProps.backgroundColor = props.backgroundColor;
      }
      if (typeof props?.textColor === "string") {
        quoteProps.textColor = props.textColor;
      }
      return {
        ...copy,
        type: "quote",
        props: quoteProps,
      };
    }
    if (props && typeof props.url === "string" && props.url.startsWith(ASSET_PREFIX)) {
      let url = assets.get(props.url);
      if (!url) {
        url = readAsset(props.url);
        assets.set(props.url, url);
      }
      copy.props = { ...props, url: await url };
    }
    return copy;
  }
  return (await visit(blocks)) as NoteBlock[];
}
