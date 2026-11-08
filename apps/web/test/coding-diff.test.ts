import { describe, expect, it } from "vitest";
import {
  fileCategory,
  hunkWordRanges,
  languageForPath,
  parseFilePatch,
  sideBySideRows,
  splitPath,
  wordDiff,
} from "../src/lib/coding/diff.ts";

describe("parseFilePatch", () => {
  it("按段头给出新旧行号、增删数和中间跳过的行数", () => {
    const patch = [
      "diff --git a/a.ts b/a.ts",
      "--- a/a.ts",
      "+++ b/a.ts",
      "@@ -32,3 +32,3 @@",
      " one",
      "-two",
      "+TWO",
      " three",
      "@@ -81,2 +81,3 @@ section",
      " four",
      "+five",
      "",
      "\\ No newline at end of file",
    ].join("\n");
    const parsed = parseFilePatch({ path: "a.ts", patch });
    expect(parsed).toMatchObject({ additions: 2, deletions: 1, binary: false });
    expect(parsed.hunks.map((hunk) => hunk.skippedBefore)).toEqual([31, 46]);
    expect(parsed.hunks[0]?.lines).toEqual([
      { type: "context", text: "one", oldLine: 32, newLine: 32 },
      { type: "removed", text: "two", oldLine: 33 },
      { type: "added", text: "TWO", newLine: 33 },
      { type: "context", text: "three", oldLine: 34, newLine: 34 },
    ]);
    expect(parsed.hunks[1]?.lines.at(-1)).toEqual({
      type: "context",
      text: "",
      oldLine: 82,
      newLine: 83,
    });
  });

  it("同一文件拼了两份 patch 时，中间的文件头不算改动", () => {
    const one = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n";
    const parsed = parseFilePatch({ path: "x", patch: `${one}\n${one}` });
    expect(parsed).toMatchObject({ additions: 2, deletions: 2 });
    expect(parsed.hunks.map((hunk) => hunk.skippedBefore)).toEqual([0, 0]);
  });

  it("Codex 新建文件给的是全文，整份算新增", () => {
    const parsed = parseFilePatch({ path: "hello.txt", patch: "hi\nthere\n", kind: "add" });
    expect(parsed.additions).toBe(2);
    expect(parsed.hunks[0]?.lines.map((line) => line.newLine)).toEqual([1, 2]);
  });

  it("二进制文件没有行，只标记出来", () => {
    expect(
      parseFilePatch({
        path: "a.png",
        patch: "diff --git a/a.png b/a.png\nBinary files a/a.png and b/a.png differ\n",
      }),
    ).toEqual({ hunks: [], additions: 0, deletions: 0, binary: true });
  });
});

describe("路径工具", () => {
  it("按扩展名挑高亮语言，拆出文件名和目录", () => {
    expect(languageForPath("apps/web/src/main.tsx")).toBe("tsx");
    expect(languageForPath("Cargo.lock")).toBe("text");
    expect(splitPath("apps/web/package.json")).toEqual({ name: "package.json", dir: "apps/web" });
    expect(splitPath("CLAUDE.md")).toEqual({ name: "CLAUDE.md", dir: "" });
  });
});

describe("并排和字词高亮", () => {
  const lines =
    parseFilePatch({
      path: "a.ts",
      patch: "@@ -1,4 +1,3 @@\n keep\n-const a = 1;\n-gone\n+const b = 1;\n tail\n",
    }).hunks[0]?.lines ?? [];

  it("连续的删除和新增按顺序配成一行，多出来的一边留空", () => {
    expect(sideBySideRows(lines)).toEqual([
      { left: 0, right: 0 },
      { left: 1, right: 3 },
      { left: 2, right: undefined },
      { left: 4, right: 4 },
    ]);
  });

  it("只标出真正变了的字词", () => {
    expect(wordDiff("const a = 1;", "const b = 1;")).toEqual({
      removed: [[6, 7]],
      added: [[6, 7]],
    });
    expect(wordDiff("abc", "xyz")).toBeNull();
    expect(hunkWordRanges(lines).get(3)).toEqual([[6, 7]]);
  });

  it("按路径分出测试、构建和生成的文件", () => {
    expect(fileCategory("apps/web/test/coding-diff.test.ts")).toBe("test");
    expect(fileCategory("src/a.spec.tsx")).toBe("test");
    expect(fileCategory("pnpm-lock.yaml")).toBe("build");
    expect(fileCategory("apps/desktop/src-tauri/Cargo.lock")).toBe("build");
    expect(fileCategory("packages/tokens/generated/tokens.css")).toBe("generated");
    expect(fileCategory("apps/web/src/main.tsx")).toBe("source");
  });
});
