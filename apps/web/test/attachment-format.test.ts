import { expect, it } from "vitest";
import { attachmentFormat } from "../src/lib/coding/attachment-format.ts";

it.each([
  ["report.PDF", "pdf"],
  ["draft.docx", "document"],
  ["data.csv", "spreadsheet"],
  ["slides.key", "presentation"],
  ["AGENTS.md", "markdown"],
  ["main.tsx", "code"],
  ["Dockerfile", "code"],
  [".env.local", "config"],
  ["settings.yaml", "config"],
  ["archive.tar.gz", "archive"],
  ["audio.flac", "audio"],
  ["demo.mov", "video"],
  ["photo.heic", "image"],
  ["readme.txt", "text"],
  ["unknown.xyz", "file"],
  ["LICENSE", "file"],
])("识别 %s 的附件样式", (name, type) => {
  expect(attachmentFormat(name, "file").type).toBe(type);
});

it("目录即使带扩展名也保持文件夹样式", () => {
  expect(attachmentFormat("backup.zip", "folder").type).toBe("folder");
});
