import { describe, expect, it } from "vitest";
import {
  decodeFile,
  encodeText,
  fileMark,
  folderHasChanges,
  isIgnored,
  isMarkdownPath,
  joinPath,
  parseFileLink,
  parseGitStatus,
  parseGrep,
  relativePath,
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
    expect(parseFileLink("./src/a.ts:12", "/p")).toEqual({ path: "src/a.ts", line: 12 });
    expect(parseFileLink("/p/src/a%20b.ts#L7-L9", "/p")).toEqual({ path: "src/a b.ts", line: 7 });
    expect(parseFileLink("file:///p/README.md", "/p")).toEqual({ path: "README.md" });
    expect(parseFileLink("/other/a.ts", "/p")).toBeNull();
    expect(parseFileLink("../outside.ts", "/p")).toBeNull();
    expect(parseFileLink("https://example.com/a.ts", "/p")).toBeUndefined();
    expect(parseFileLink("mailto:a@b.c", "/p")).toBeUndefined();
    expect(parseFileLink("#section", "/p")).toBeUndefined();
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
