import type { GitChangedFile, GitRefEntry } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  buildBranchTree,
  buildChangedFileTree,
  collectBranchFolderIds,
  collectDirectoryPaths,
} from "../src/lib/coding/git-tree.ts";

describe("buildBranchTree 分支目录树", () => {
  it("本地分支按斜杠分组且同级目录排在叶子前面", () => {
    const refs: GitRefEntry[] = [
      { fullRef: "refs/heads/main", name: "main", kind: "local", sha: "1" },
      { fullRef: "refs/heads/feat/my-branch", name: "feat/my-branch", kind: "local", sha: "2" },
      { fullRef: "refs/heads/feat/ui/git", name: "feat/ui/git", kind: "local", sha: "3" },
      { fullRef: "refs/heads/dev", name: "dev", kind: "local", sha: "4" },
    ];

    const tree = buildBranchTree(refs, "local");
    expect(tree.map((node) => `${node.type}:${node.name}`)).toEqual([
      "folder:feat",
      "branch:dev",
      "branch:main",
    ]);
    const featFolder = tree[0];
    expect(featFolder?.type).toBe("folder");
    if (featFolder?.type === "folder") {
      expect(featFolder.children.map((node) => `${node.type}:${node.name}`)).toEqual([
        "folder:ui",
        "branch:my-branch",
      ]);
    }
    expect(collectBranchFolderIds(tree)).toEqual(["local/feat", "local/feat/ui"]);
  });

  it("远端分支先按远端名分组再按子路径建树", () => {
    const refs: GitRefEntry[] = [
      {
        fullRef: "refs/remotes/origin/main",
        name: "origin/main",
        kind: "remote",
        remote: "origin",
        shortName: "main",
        sha: "1",
      },
      {
        fullRef: "refs/remotes/origin/feat/git",
        name: "origin/feat/git",
        kind: "remote",
        remote: "origin",
        shortName: "feat/git",
        sha: "2",
      },
    ];

    const tree = buildBranchTree(refs, "remote");
    expect(tree).toHaveLength(1);
    const originNode = tree[0];
    expect(originNode?.type).toBe("folder");
    if (originNode?.type === "folder") {
      expect(originNode.name).toBe("origin");
      expect(originNode.children.map((c) => `${c.type}:${c.name}`)).toEqual([
        "folder:feat",
        "branch:main",
      ]);
    }
  });
});

describe("buildChangedFileTree 压缩改动文件树", () => {
  it("将单链嵌套目录压缩合并并正确统计每级文件总数", () => {
    const files: GitChangedFile[] = [
      {
        path: "apps/web/src/lib/coding/agent-slash.ts",
        status: "M",
        additions: 10,
        deletions: 2,
        binary: false,
      },
      {
        path: "apps/web/src/lib/coding/composer-tokens.ts",
        status: "M",
        additions: 5,
        deletions: 1,
        binary: false,
      },
      {
        path: "apps/web/src/pages/coding/coding-main.tsx",
        status: "M",
        additions: 12,
        deletions: 4,
        binary: false,
      },
      {
        path: "README.md",
        status: "A",
        additions: 3,
        deletions: 0,
        binary: false,
      },
    ];

    const tree = buildChangedFileTree(files);
    expect(tree.map((node) => `${node.type}:${node.name}`)).toEqual([
      "dir:apps/web/src",
      "file:README.md",
    ]);

    const srcDir = tree[0];
    expect(srcDir?.type).toBe("dir");
    if (srcDir?.type === "dir") {
      expect(srcDir.fileCount).toBe(3);
      expect(srcDir.children.map((c) => `${c.type}:${c.name}`)).toEqual([
        "dir:lib/coding",
        "dir:pages/coding",
      ]);
      const libDir = srcDir.children[0];
      if (libDir?.type === "dir") {
        expect(libDir.fileCount).toBe(2);
      }
    }

    expect(collectDirectoryPaths(tree)).toEqual([
      "apps/web/src",
      "apps/web/src/lib/coding",
      "apps/web/src/pages/coding",
    ]);
  });
});
