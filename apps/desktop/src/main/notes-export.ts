import { mkdtemp, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { BrowserWindow, dialog, net } from "electron";
import type { NoteExportFormat } from "../shared/notes.ts";
import { mt } from "./i18n/index.ts";

const formats = { md: "Markdown", pdf: "PDF", html: "HTML", docx: "Word" } as const;

export function exportFileName(title: string, format: NoteExportFormat): string {
  const name = title
    // biome-ignore lint/suspicious/noControlCharactersInRegex: 文件名不能含 NUL、换行等控制字符。
    .replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, "_")
    .trim()
    .replace(/^\.+|[. ]+$/g, "");
  return `${Array.from(name || mt("notes.untitled"))
    .slice(0, 60)
    .join("")}.${format}`;
}

/** 直接读取用户笔记引用的图片，不经过 BlockNote 的第三方代理。 */
export async function readNoteExportImage(
  url: unknown,
): Promise<{ bytes: Uint8Array; type: string }> {
  if (typeof url !== "string") throw new Error(mt("notes.export.invalidImageUrl"));
  const parsed = new URL(url);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error(mt("notes.export.unsupportedImageProtocol"));
  }
  const response = await net.fetch(parsed.href, {
    credentials: "omit",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok || !response.body) {
    throw new Error(mt("notes.export.imageFetchFailed", { status: response.status }));
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 30 * 1024 * 1024) throw new Error(mt("notes.export.imageTooLarge"));
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return {
    bytes: Buffer.concat(chunks),
    type: response.headers.get("content-type") ?? "application/octet-stream",
  };
}

export async function noteHTMLToPDF(html: string): Promise<Uint8Array> {
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  try {
    // 在任何笔记 HTML 之前设 CSP。隐藏窗口不执行脚本，不读取本机文件。
    const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:">`;
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(policy + html)}`);
    return await window.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      pageSize: "A4",
      generateDocumentOutline: true,
      generateTaggedPDF: true,
    });
  } finally {
    window.destroy();
  }
}

export async function saveNoteExport(
  owner: BrowserWindow,
  title: unknown,
  format: unknown,
  content: unknown,
  assets: unknown = [],
): Promise<string | null> {
  if (typeof title !== "string" || typeof format !== "string" || !Object.hasOwn(formats, format)) {
    throw new Error(mt("notes.export.unsupportedFormat"));
  }
  const selected = format as NoteExportFormat;
  if (selected === "docx" ? !(content instanceof Uint8Array) : typeof content !== "string") {
    throw new Error(mt("notes.export.invalidContent"));
  }
  if (!Array.isArray(assets) || (selected !== "md" && assets.length)) {
    throw new Error(mt("notes.export.invalidAssets"));
  }
  let assetSize = 0;
  for (const asset of assets) {
    if (
      !asset ||
      typeof asset.name !== "string" ||
      !asset.name ||
      asset.name === "." ||
      asset.name === ".." ||
      /[/\\\p{Cc}]/u.test(asset.name) ||
      typeof asset.marker !== "string" ||
      !/^https:\/\/sololab-export\.invalid\/[a-f0-9-]+$/.test(asset.marker) ||
      typeof content !== "string" ||
      !content.includes(asset.marker) ||
      !(asset.bytes instanceof Uint8Array)
    )
      throw new Error(mt("notes.export.invalidAssets"));
    assetSize += asset.bytes.byteLength;
  }
  if (
    (typeof content === "string"
      ? Buffer.byteLength(content)
      : (content as Uint8Array).byteLength) +
      assetSize >
    100 * 1024 * 1024
  ) {
    throw new Error(mt("notes.export.tooLarge"));
  }
  const { canceled, filePath } = await dialog.showSaveDialog(owner, {
    title: mt("notes.export.dialogTitle"),
    defaultPath: exportFileName(title, selected),
    filters: [{ name: formats[selected], extensions: [selected] }],
  });
  if (canceled || !filePath) return null;
  if (selected === "md" && assets.length) {
    // 每次导出独立目录，避免覆盖以前导出的图片；文件名以用户最终选择的 .md 名字为准。
    const stem = basename(filePath, extname(filePath));
    const folder = await mkdtemp(join(dirname(filePath), `${stem.slice(0, 60)}.assets-`));
    let markdown = content as string;
    for (const [index, asset] of assets.entries()) {
      const extension = extname(asset.name)
        .replace(/[^.a-zA-Z0-9]/g, "")
        .slice(0, 16);
      const name = `image-${index + 1}${extension}`;
      await writeFile(join(folder, name), asset.bytes, { flag: "wx" });
      const relative = [basename(folder), name]
        .map((part) =>
          encodeURIComponent(part).replace(
            /[!'()*]/g,
            (char) => `%${char.charCodeAt(0).toString(16)}`,
          ),
        )
        .join("/");
      markdown = markdown.replaceAll(asset.marker, relative);
    }
    content = markdown;
  }
  const bytes =
    selected === "pdf" ? await noteHTMLToPDF(content as string) : (content as string | Uint8Array);
  await writeFile(filePath, bytes);
  return filePath;
}
