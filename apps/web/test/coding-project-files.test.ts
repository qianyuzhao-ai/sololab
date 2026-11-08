import { describe, expect, it } from "vitest";
import {
  decodeFile,
  encodeText,
  fileMark,
  folderHasChanges,
  isIgnored,
  joinPath,
  parseFileLink,
  parseGitStatus,
  parseGrep,
  relativePath,
  sortEntries,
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
