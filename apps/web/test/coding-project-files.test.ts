import { describe, expect, it } from "vitest";
import {
  decodeBase64Bytes,
  decodeFile,
  encodeText,
  fileMark,
  filePreviewInfo,
  folderHasChanges,
  formatFileSize,
  isIgnored,
  isMarkdownPath,
  joinPath,
  parseFileLink,
  parseGitStatus,
  parseGrep,
  relativePath,
  resolveFileLinkTarget,
  sortEntries,
  splitMarkdownFrontmatter,
} from "../src/lib/coding/project-files.ts";

describe("文件面板工具", () => {
  it("拼和拆项目内的路径", () => {
    expect(joinPath("/repo/", "apps/web")).toBe("/repo/apps/web");
    expect(joinPath("/repo", "")).toBe("/repo");
    expect(relativePath("/repo", "/repo/apps/a.ts")).toBe("apps/a.ts");
    expect(relativePath("/repo", "/repo2/a.ts")).toBeUndefined();
  });

  it("文件夹在前，名字不分大小写排序", () => {
    const sorted = sortEntries([
      { name: "CLAUDE.md", isDirectory: false },
      { name: "apps", isDirectory: true },
      { name: "biome.json", isDirectory: false },
      { name: ".github", isDirectory: true },
      { name: "AGENTS.md", isDirectory: false },
    ]);
    expect(sorted.map((entry) => entry.name)).toEqual([
      ".github",
      "apps",
      "AGENTS.md",
      "biome.json",
      "CLAUDE.md",
    ]);
  });

  it("文本来回编码不变，含 0 字节的当二进制", () => {
    const text = "你好\n\tconst a = 1;\n";
    expect(decodeFile(encodeText(text))).toEqual({ kind: "text", text });
    expect(decodeFile(btoa("PNG\0\0data"))).toEqual({ kind: "binary" });
  });

  it("解析 git status：标记、改名、被忽略的目录", () => {
    const status = parseGitStatus(
      [
        " M CLAUDE.md",
        "R  new.ts",
        "old.ts",
        "?? scratch/",
        "!! node_modules/",
        "A  apps/a.ts",
        "",
      ].join("\0"),
    );
    expect(Object.fromEntries(status.files)).toEqual({
      "CLAUDE.md": "M",
      "new.ts": "R",
      scratch: "U",
      "apps/a.ts": "A",
    });
    expect(isIgnored(status, "node_modules/react/index.js")).toBe(true);
    expect(isIgnored(status, "apps/a.ts")).toBe(false);
    expect(fileMark(status, "scratch/notes/a.md")).toBe("U");
    expect(folderHasChanges(status, "apps")).toBe(true);
    expect(folderHasChanges(status, "docs")).toBe(false);
  });

  it("解析 git grep 结果", () => {
    expect(parseGrep("a.ts\x0012\x00  const x = 1;\nb.md\x003\x00hi\n")).toEqual([
      { path: "a.ts", line: 12, text: "const x = 1;" },
      { path: "b.md", line: 3, text: "hi" },
    ]);
  });
});

describe("回复里的文件链接", () => {
  it("认出项目内的相对 / 绝对路径和行号，网址照常放过", () => {
    expect(parseFileLink(".sololab/launch.json", "/p")).toEqual({ path: ".sololab/launch.json" });
    expect(parseFileLink("README.md:12", "/p")).toEqual({ path: "README.md", line: 12 });
    expect(parseFileLink("./src/a.ts:12", "/p")).toEqual({ path: "src/a.ts", line: 12 });
    expect(parseFileLink("/p/src/a%20b.ts#L7-L9", "/p")).toEqual({ path: "src/a b.ts", line: 7 });
    expect(parseFileLink("file:///p/README.md#L12C3-L15C8", "/p")).toEqual({
      path: "README.md",
      line: 12,
    });
    expect(parseFileLink("/other/a.ts", "/p")).toBeNull();
    expect(parseFileLink("../outside.ts", "/p")).toBeNull();
    expect(parseFileLink("https://example.com/a.ts", "/p")).toBeUndefined();
    expect(parseFileLink("mailto:a@b.c", "/p")).toBeUndefined();
    expect(parseFileLink("#section", "/p")).toBeUndefined();
  });

  it("能跨项目和无项目会话解析绝对路径文件，并保持非文件链接返回 undefined", () => {
    expect(resolveFileLinkTarget("file:///p/src/a.ts#L9", "/p", ["/p"])).toEqual({
      project: "/p",
      path: "src/a.ts",
      line: 9,
    });
    expect(resolveFileLinkTarget("README.md:5", "/p", ["/p"])).toEqual({
      project: "/p",
      path: "README.md",
      line: 5,
    });
    // 多候选项目时按最长前缀匹配子项目，不被外层工作区截胡。
    expect(
      resolveFileLinkTarget("file:///repo/apps/web/src/app.tsx", "/other", [
        "/repo",
        "/repo/apps/web",
      ]),
    ).toEqual({
      project: "/repo/apps/web",
      path: "src/app.tsx",
    });
    // 项目外绝对路径与无项目会话：回退到文件所在父目录打开。
    expect(
      resolveFileLinkTarget("file:///Users/hugo/.gemini/plan.md#L20", "/repo", ["/repo"]),
    ).toEqual({
      project: "/Users/hugo/.gemini",
      path: "plan.md",
      line: 20,
    });
    expect(
      resolveFileLinkTarget("file:///Users/hugo/%E6%96%87%E6%A1%A3/notes.md", undefined, []),
    ).toEqual({
      project: "/Users/hugo/文档",
      path: "notes.md",
    });
    // 边界拦截：目录自身、相对路径无项目、越界路径、非文件链接。
    expect(resolveFileLinkTarget("file:///p", "/p", ["/p"])).toBeNull();
    expect(resolveFileLinkTarget("src/a.ts", undefined, ["/p"])).toBeNull();
    expect(resolveFileLinkTarget("../outside.ts", "/p", ["/p"])).toBeNull();
    expect(resolveFileLinkTarget("https://example.com/a.ts", "/p", ["/p"])).toBeUndefined();
  });
});

describe("Markdown 识别与 Frontmatter 拆分", () => {
  it("按扩展名不区分大小写识别常见 Markdown 文件", () => {
    expect(isMarkdownPath("README.md")).toBe(true);
    expect(isMarkdownPath("docs/GUIDE.MD")).toBe(true);
    expect(isMarkdownPath("notes/spec.markdown")).toBe(true);
    expect(isMarkdownPath("notes/draft.mdown")).toBe(true);
    expect(isMarkdownPath("notes/doc.mkd")).toBe(true);
    expect(isMarkdownPath("pages/home.mdx")).toBe(true);
    expect(isMarkdownPath("src/app.ts")).toBe(false);
    expect(isMarkdownPath("LICENSE")).toBe(false);
  });

  it("拆分标准及嵌套 YAML frontmatter，并支持 CRLF、BOM 与 ... 闭合", () => {
    const basic = ["---", "title: SoloLab", "tags: [macOS, AI]", "---", "", "# 正文标题"].join(
      "\n",
    );
    expect(splitMarkdownFrontmatter(basic)).toEqual({
      frontmatter: "title: SoloLab\ntags: [macOS, AI]",
      body: "\n# 正文标题",
    });

    const nested = [
      "---",
      "name: SoloLab",
      "colors:",
      "  background: '#ffffff'",
      "  on-background: '#0a0a0a'",
      "---",
      "# Design System",
    ].join("\n");
    expect(splitMarkdownFrontmatter(nested)).toEqual({
      frontmatter: "name: SoloLab\ncolors:\n  background: '#ffffff'\n  on-background: '#0a0a0a'",
      body: "# Design System",
    });

    const bomCrlf = "\uFEFF---\r\n# 注释\r\ntitle: BomDoc\r\n...\r\n正文第一行";
    expect(splitMarkdownFrontmatter(bomCrlf)).toEqual({
      frontmatter: "# 注释\ntitle: BomDoc",
      body: "正文第一行",
    });

    const onlyFrontmatter = "---\nname: OnlyMeta\n---";
    expect(splitMarkdownFrontmatter(onlyFrontmatter)).toEqual({
      frontmatter: "name: OnlyMeta",
      body: "",
    });
  });

  it("未闭合、空块或两条分隔线夹普通正文时不误判成 frontmatter", () => {
    const unclosed = "---\ntitle: Open\n# Heading";
    expect(splitMarkdownFrontmatter(unclosed)).toEqual({ body: unclosed });

    const empty = "---\n---\n# Heading";
    expect(splitMarkdownFrontmatter(empty)).toEqual({ body: empty });

    const thematicBreaks = "---\n这不是元数据，只是一段正文。\n---\n下一段";
    expect(splitMarkdownFrontmatter(thematicBreaks)).toEqual({ body: thematicBreaks });
  });
});

describe("文件预览格式识别与工具函数", () => {
  it("按扩展名不区分大小写识别常见图像、SVG、PDF、视频与音频格式", () => {
    expect(filePreviewInfo("assets/sololab-cover.jpg")).toEqual({
      kind: "image",
      mimeType: "image/jpeg",
      extension: "jpg",
    });
    expect(filePreviewInfo("assets/sololab-hover.GIF")).toEqual({
      kind: "image",
      mimeType: "image/gif",
      extension: "gif",
    });
    expect(filePreviewInfo("icons/logo.svg")).toEqual({
      kind: "image",
      mimeType: "image/svg+xml",
      extension: "svg",
      isSvg: true,
    });
    expect(filePreviewInfo("docs/manual.PDF")).toEqual({
      kind: "pdf",
      mimeType: "application/pdf",
      extension: "pdf",
    });
    expect(filePreviewInfo("demo/walkthrough.mp4")).toEqual({
      kind: "video",
      mimeType: "video/mp4",
      extension: "mp4",
    });
    expect(filePreviewInfo("sound/click.mp3")).toEqual({
      kind: "audio",
      mimeType: "audio/mpeg",
      extension: "mp3",
    });
    expect(filePreviewInfo("src/index.ts")).toBeUndefined();
    expect(filePreviewInfo("dist/app.wasm")).toBeUndefined();
  });

  it("decodeBase64Bytes 与 formatFileSize 正确解码和格式化大小", () => {
    const bytes = decodeBase64Bytes(btoa("PDF-test"));
    expect(Array.from(bytes)).toEqual([80, 68, 70, 45, 116, 101, 115, 116]);

    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(256 * 1024)).toBe("256 KB");
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });
});
