import { BlockNoteEditor, type PartialBlock } from "@blocknote/core";
import { en, zh } from "@blocknote/core/locales";
import type { AppLocale, NoteBlock, NoteExportFormat } from "@sololab/desktop/api";
import { getLocale, intlLocaleTag } from "../../lib/i18n/index.ts";
import { prepareNoteExport } from "./note-export-blocks.ts";

function escapeHTML(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export function noteExportHTML(
  title: string,
  body: string,
  locale: AppLocale = getLocale(),
): string {
  return `<!doctype html>
<html lang="${intlLocaleTag(locale)}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:; media-src data: https: http:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHTML(title)}</title>
<style>
body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; line-height: 1.7; color: #191919; background: #fff; margin: 40px auto; padding: 0 24px; max-width: 760px; overflow-wrap: anywhere; }
h1, h2, h3, h4, h5, h6 { line-height: 1.3; break-after: avoid; }
pre, code { font-family: Menlo, monospace; }
pre { white-space: pre-wrap; padding: 16px; background: #f5f5f5; border-radius: 6px; }
blockquote { border-left: 3px solid #ddd; margin-left: 0; padding-left: 16px; }
table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #ddd; padding: 8px; }
img, video { max-width: 100%; height: auto; } figure { margin: 16px 0; } a { color: #2563eb; }
@page { size: A4; margin: 18mm; } @media print { body { margin: 0; padding: 0; max-width: none; } }
</style></head><body><h1>${escapeHTML(title)}</h1>${body}</body></html>`;
}

/** 调用官方转换器。只转换快照，不改变编辑器或数据库。 */
export async function createNoteExport(
  blocks: NoteBlock[],
  format: NoteExportFormat,
  title: string,
  labelOf: (id: string) => string | undefined,
  readAsset: (url: string) => Promise<string>,
  locale: AppLocale = getLocale(),
): Promise<string | Uint8Array> {
  const prepared = await prepareNoteExport(blocks, labelOf, readAsset);
  if (format === "docx") prepared.unshift({ type: "heading", props: { level: 1 }, content: title });
  // 专有块已换成标准块；临时编辑器只负责转换，不挂到界面，也不载入 AI。
  const editor = BlockNoteEditor.create({
    initialContent: prepared.length ? (prepared as PartialBlock[]) : undefined,
  });
  if (format === "md") {
    // 本地附件由调用方换成临时 URL，保存时再换成相对于 .md 的附件路径。
    return editor.blocksToMarkdownLossy([
      { type: "heading", props: { level: 1 }, content: title },
      ...editor.document,
    ]);
  }
  if (format === "docx") {
    const [{ DOCXExporter, docxDefaultSchemaMappings }, { Packer }] = await Promise.all([
      import("@blocknote/xl-docx-exporter"),
      import("docx"),
    ]);
    const exporter = new DOCXExporter(editor.schema, docxDefaultSchemaMappings, {
      dictionary: locale === "en" ? en : zh,
      resolveFileUrl: async (url) => {
        const data = url.startsWith("data:") ? url : await readAsset(url);
        const comma = data.indexOf(",");
        const header = data.slice(5, comma);
        const type = header.split(";")[0];
        const body = data.slice(comma + 1);
        const bytes = header.endsWith(";base64")
          ? Uint8Array.from(atob(body), (char) => char.charCodeAt(0))
          : decodeURIComponent(body);
        return new Blob([bytes], { type });
      },
    });
    const doc = await exporter.toDocxJsDocument(editor.document, {
      sectionOptions: {},
      documentOptions: { title, creator: "SoloLab" },
      locale: intlLocaleTag(locale),
    });
    return new Uint8Array(await (await Packer.toBlob(doc)).arrayBuffer());
  }
  return noteExportHTML(title, await editor.blocksToHTMLLossy(editor.document), locale);
}
