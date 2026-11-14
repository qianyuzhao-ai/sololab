import { beforeEach, describe, expect, it, vi } from "vitest";

const { writeFile, mkdtemp, showSaveDialog, fetch } = vi.hoisted(() => ({
  writeFile: vi.fn(),
  mkdtemp: vi.fn(),
  showSaveDialog: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("node:fs/promises", () => ({ writeFile, mkdtemp }));
vi.mock("electron", () => ({ BrowserWindow: vi.fn(), dialog: { showSaveDialog }, net: { fetch } }));

import type { BrowserWindow } from "electron";
import { exportFileName, readNoteExportImage, saveNoteExport } from "../src/main/notes-export.ts";

const owner = {} as BrowserWindow;
beforeEach(() => vi.resetAllMocks());

describe("导出笔记到文件", () => {
  it("标题不能变成目录，空标题和超长中文也能保存", () => {
    expect(exportFileName("../项目/周会\n记录", "md")).toBe("_项目_周会_记录.md");
    expect(exportFileName("...", "pdf")).toBe("未命名.pdf");
    expect(Buffer.byteLength(exportFileName("😀".repeat(200), "docx"))).toBeLessThan(255);
  });
  it("取消不写任何文件", async () => {
    showSaveDialog.mockResolvedValue({ canceled: true });
    const marker = "https://sololab-export.invalid/abcd-1234";
    expect(
      await saveNoteExport(owner, "标题", "md", `![图](${marker})`, [
        { marker, name: "photo.jpg", bytes: new Uint8Array([1]) },
      ]),
    ).toBeNull();
    expect(writeFile).not.toHaveBeenCalled();
    expect(mkdtemp).not.toHaveBeenCalled();
  });
  it("按用户最终文件名生成附件目录，Markdown 只写相对路径", async () => {
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: "/chosen/renamed note.md" });
    mkdtemp.mockResolvedValue("/chosen/renamed note.assets-abc123");
    const marker = "https://sololab-export.invalid/abcd-1234";
    const bytes = new Uint8Array([1, 2, 3]);
    await saveNoteExport(
      owner,
      "原标题",
      "md",
      `![图](${marker})\n![重复图](${marker})\n![外链](https://example.com/a.jpg)`,
      [{ marker, name: "图片.jpg", bytes }],
    );
    expect(mkdtemp).toHaveBeenCalledWith("/chosen/renamed note.assets-");
    expect(writeFile).toHaveBeenNthCalledWith(
      1,
      "/chosen/renamed note.assets-abc123/image-1.jpg",
      bytes,
      { flag: "wx" },
    );
    expect(writeFile).toHaveBeenNthCalledWith(
      2,
      "/chosen/renamed note.md",
      "![图](renamed%20note.assets-abc123/image-1.jpg)\n![重复图](renamed%20note.assets-abc123/image-1.jpg)\n![外链](https://example.com/a.jpg)",
    );
  });
  it("附件失败不写 Markdown；非法附件路径在打开保存对话框前拒绝", async () => {
    const marker = "https://sololab-export.invalid/abcd-1234";
    const asset = { marker, name: "../photo.jpg", bytes: new Uint8Array([1]) };
    await expect(saveNoteExport(owner, "标题", "md", marker, [asset])).rejects.toThrow(
      "导出附件格式不正确",
    );
    expect(showSaveDialog).not.toHaveBeenCalled();
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: "/chosen/note.md" });
    mkdtemp.mockResolvedValue("/chosen/note.assets-abc123");
    writeFile.mockRejectedValue(new Error("没有写入权限"));
    await expect(
      saveNoteExport(owner, "标题", "md", marker, [{ ...asset, name: "photo.jpg" }]),
    ).rejects.toThrow("没有写入权限");
    expect(writeFile).toHaveBeenCalledTimes(1);
  });
  it("只写系统对话框确认的路径", async () => {
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: "/chosen/note.md" });
    expect(await saveNoteExport(owner, "标题", "md", "# 标题\n正文")).toBe("/chosen/note.md");
    expect(writeFile).toHaveBeenCalledWith("/chosen/note.md", "# 标题\n正文");
    expect(showSaveDialog).toHaveBeenCalledWith(
      owner,
      expect.objectContaining({
        defaultPath: "标题.md",
        filters: [{ name: "Markdown", extensions: ["md"] }],
      }),
    );
  });
  it("文件写入错误会传回界面，非法格式在打开对话框前拒绝", async () => {
    await expect(saveNoteExport(owner, "标题", "exe", "内容")).rejects.toThrow("导出格式不支持");
    await expect(saveNoteExport(owner, "标题", "docx", "内容")).rejects.toThrow(
      "导出内容格式不正确",
    );
    expect(showSaveDialog).not.toHaveBeenCalled();
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: "/chosen/note.html" });
    writeFile.mockRejectedValue(new Error("没有写入权限"));
    await expect(saveNoteExport(owner, "标题", "html", "内容")).rejects.toThrow("没有写入权限");
  });
  it("读取外链图片不带登录凭据，不接受本机文件", async () => {
    await expect(readNoteExportImage("file:///private/image.png")).rejects.toThrow("不支持");
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } }),
    );
    expect(await readNoteExportImage("https://example.com/picture.png")).toEqual({
      bytes: Buffer.from([1, 2, 3]),
      type: "image/png",
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://example.com/picture.png",
      expect.objectContaining({ credentials: "omit" }),
    );
  });
});
