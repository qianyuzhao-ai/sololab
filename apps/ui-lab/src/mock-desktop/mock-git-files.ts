import type {
  DesktopApi,
  GitChangedFile,
  GitCommitDetail,
  GitLogCommit,
  GitRefEntry,
} from "@sololab/desktop/api";

const SOLOLAB_ROOT = "/Users/hugo/Developer/sololab";
const NOW_SEC = Math.floor(Date.now() / 1000);

function encodeUtf8Base64(text: string): { dataBase64: string; bytes: number } {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return { dataBase64: btoa(binary), bytes: bytes.byteLength };
}

function decodeBase64Utf8(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function createMockFilesApi(): DesktopApi["files"] {
  let currentBranch = "dev";

  const virtualFiles = new Map<string, string>([
    [
      `${SOLOLAB_ROOT}/package.json`,
      JSON.stringify(
        {
          name: "sololab",
          private: true,
          scripts: {
            dev: "pnpm --filter @sololab/web dev",
            "dev:ui": "pnpm --filter @sololab/ui-lab dev",
            "dev:desktop": "concurrently web desktop",
          },
        },
        null,
        2,
      ),
    ],
    [
      `${SOLOLAB_ROOT}/README.md`,
      "# SoloLab\n\n个人本地工作台：Coding、笔记、画布与跨项目记忆。\n",
    ],
    [
      `${SOLOLAB_ROOT}/apps/web/src/pages/app-shell.tsx`,
      `// 示例文件（UI Lab 内存虚拟文件系统）
export function WindowTopBar() {
  return <header className="h-11 bg-sidebar">SoloLab WindowTopBar</header>;
}
`,
    ],
    [
      `${SOLOLAB_ROOT}/apps/web/src/pages/coding/coding-workspace.tsx`,
      `// Coding 三栏主框架示例文件
export function CodingWorkspace() {
  return <main className="flex-1">CodingWorkspace</main>;
}
`,
    ],
    [
      `${SOLOLAB_ROOT}/apps/ui-lab/README.md`,
      `# UI Lab\n\n将需要修改的 apps/web/src 文件复制到 apps/ui-lab/src/overrides 同路径下即可覆写。\n`,
    ],
  ]);

  const headCommit: GitLogCommit = {
    sha: "ae97bfec48e3931b5dfc6e942c9342fb6c9cedca",
    shortSha: "ae97bfe",
    parents: ["d6ead18a11223344556677889900aabbccddeeff"],
    subject: "feat(ui-lab): 升级为真实整站挂载与 overrides 同名影子覆写架构",
    authorName: "Hugo",
    authorEmail: "hugo@sololab.local",
    timestamp: NOW_SEC - 300,
  };
  const prevCommit: GitLogCommit = {
    sha: "d6ead18a11223344556677889900aabbccddeeff",
    shortSha: "d6ead18",
    parents: ["47acd48f00998877665544332211ffeeddccbbaa"],
    subject: "feat(codex): 支持动态刷新模型目录与配额多周期面板",
    authorName: "Hugo",
    authorEmail: "hugo@sololab.local",
    timestamp: NOW_SEC - 7200,
  };
  const initCommit: GitLogCommit = {
    sha: "47acd48f00998877665544332211ffeeddccbbaa",
    shortSha: "47acd48",
    parents: [],
    subject: "chore(release): 发布 v3.1.1",
    authorName: "Hugo",
    authorEmail: "hugo@sololab.local",
    timestamp: NOW_SEC - 86400,
  };

  const commits: GitLogCommit[] = [headCommit, prevCommit, initCommit];

  const uncommittedFiles: GitChangedFile[] = [
    {
      path: "apps/web/src/pages/app-shell.tsx",
      status: "M",
      additions: 6,
      deletions: 14,
      binary: false,
      indexStatus: " ",
      worktreeStatus: "M",
      staged: false,
      unstaged: true,
      unstagedAdditions: 6,
      unstagedDeletions: 14,
    },
  ];

  const samplePatch = `diff --git a/apps/web/src/pages/app-shell.tsx b/apps/web/src/pages/app-shell.tsx
index 8e14c2a..c91a0f3 100644
--- a/apps/web/src/pages/app-shell.tsx
+++ b/apps/web/src/pages/app-shell.tsx
@@ -128,7 +128,7 @@ export function WindowTopBar() {
   return (
     <div
       data-drag-region=""
-      className="flex h-11 items-center justify-between pr-2"
+      className="flex h-11 items-center justify-between px-2.5"
     >
       <span>WindowTopBar</span>
     </div>
`;

  const buildLocalBranches = (): GitRefEntry[] => [
    {
      fullRef: "refs/heads/dev",
      name: "dev",
      kind: "local",
      sha: headCommit.sha,
      current: currentBranch === "dev",
      upstream: "origin/dev",
      ahead: 1,
      behind: 0,
      date: headCommit.timestamp,
    },
    {
      fullRef: "refs/heads/main",
      name: "main",
      kind: "local",
      sha: initCommit.sha,
      current: currentBranch === "main",
      upstream: "origin/main",
      ahead: 0,
      behind: 0,
      date: initCommit.timestamp,
    },
  ];

  return {
    async openWithApps() {
      return ["Cursor", "Visual Studio Code", "Finder"];
    },
    async openWith() {},
    async reveal() {},
    async readDirectory(dirPath) {
      const normalized = dirPath.replace(/\/+$/, "");
      const prefix = `${normalized}/`;
      const children = new Map<string, boolean>();
      for (const filePath of virtualFiles.keys()) {
        if (!filePath.startsWith(prefix)) continue;
        const rest = filePath.slice(prefix.length);
        const seg = rest.split("/")[0];
        if (!seg) continue;
        const isDir = rest.includes("/");
        children.set(seg, Boolean(children.get(seg)) || isDir);
      }
      return Array.from(children.entries())
        .sort(([a, aDir], [b, bDir]) => (aDir === bDir ? a.localeCompare(b) : aDir ? -1 : 1))
        .map(([name, isDirectory]) => ({
          name,
          isDirectory,
          isFile: !isDirectory,
        }));
    },
    async readFile(filePath) {
      const content = virtualFiles.get(filePath);
      if (content === undefined) {
        throw new Error(`ENOENT: no such file in ui-lab mock (${filePath})`);
      }
      return encodeUtf8Base64(content);
    },
    async writeFile(filePath, dataBase64) {
      virtualFiles.set(filePath, decodeBase64Utf8(dataBase64));
    },
    async createDirectory() {},
    async watch() {},
    async unwatch() {},
    onChanged() {
      return () => {};
    },
    async searchFiles(root, query) {
      const prefix = `${root.replace(/\/+$/, "")}/`;
      const q = query.trim().toLowerCase();
      const hits = [];
      for (const fullPath of virtualFiles.keys()) {
        if (!fullPath.startsWith(prefix)) continue;
        const rel = fullPath.slice(prefix.length);
        if (!q || rel.toLowerCase().includes(q)) {
          hits.push({
            path: rel,
            fileName: rel.split("/").pop() ?? rel,
          });
        }
      }
      return hits;
    },
    async gitExec(_cwd, args) {
      if (args[0] === "status") {
        return { exitCode: 0, stdout: " M apps/web/src/pages/app-shell.tsx\0", stderr: "" };
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    },
    async gitListBranches() {
      return {
        isGitRepo: true,
        current: currentBranch,
        detached: false,
        unborn: false,
        branches: [
          {
            name: "dev",
            current: currentBranch === "dev",
            upstream: "origin/dev",
            committerDate: headCommit.timestamp,
          },
          {
            name: "main",
            current: currentBranch === "main",
            upstream: "origin/main",
            committerDate: initCommit.timestamp,
          },
        ],
        remoteBranches: [
          { ref: "origin/dev", name: "dev", committerDate: prevCommit.timestamp },
          { ref: "origin/main", name: "main", committerDate: initCommit.timestamp },
        ],
      };
    },
    async gitSwitchBranch(_cwd, input) {
      currentBranch = input.kind === "remote" ? input.ref.replace(/^origin\//, "") : input.name;
      return { branch: currentBranch };
    },
    async gitCreateBranch(_cwd, input) {
      if (input.checkout !== false) currentBranch = input.name;
      return { branch: currentBranch };
    },
    async gitOverview() {
      return {
        isGitRepo: true,
        unborn: false,
        detached: false,
        currentBranch,
        headSha: headCommit.sha,
        headShort: headCommit.shortSha,
        localBranches: buildLocalBranches(),
        remoteBranches: [
          {
            fullRef: "refs/remotes/origin/dev",
            name: "origin/dev",
            kind: "remote",
            remote: "origin",
            shortName: "dev",
            sha: prevCommit.sha,
            date: prevCommit.timestamp,
          },
          {
            fullRef: "refs/remotes/origin/main",
            name: "origin/main",
            kind: "remote",
            remote: "origin",
            shortName: "main",
            sha: initCommit.sha,
            date: initCommit.timestamp,
          },
        ],
        tags: [
          {
            fullRef: "refs/tags/v3.1.1",
            name: "v3.1.1",
            kind: "tag",
            sha: initCommit.sha,
            date: initCommit.timestamp,
          },
        ],
        uncommittedCount: uncommittedFiles.length,
        remotes: ["origin"],
        stashes: [],
        conflictCount: 0,
      };
    },
    async gitLog(_cwd, query) {
      const q = query?.search?.trim().toLowerCase();
      const filtered = q
        ? commits.filter((c) => c.subject.toLowerCase().includes(q) || c.shortSha.includes(q))
        : commits;
      return { commits: filtered, hasMore: false };
    },
    async gitCommitDetail(_cwd, sha): Promise<GitCommitDetail> {
      const target = commits.find((c) => c.sha === sha || c.shortSha === sha) ?? headCommit;
      return {
        ...target,
        body: "UI Lab 内存模拟提交详情。",
        branches: [currentBranch],
        files: uncommittedFiles,
      };
    },
    async gitUncommittedFiles() {
      return [...uncommittedFiles];
    },
    async gitFileDiff(_cwd, target) {
      return {
        path: target.path,
        oldPath: target.oldPath,
        patch: samplePatch,
        binary: false,
      };
    },
    async gitFetch() {
      return { message: "Fetched origin (ui-lab mock)" };
    },
    async gitPull() {
      return { message: "Already up to date (ui-lab mock)" };
    },
    async gitPush() {
      return { message: "Pushed (ui-lab mock)" };
    },
    async gitUpdateBranch(_cwd, input) {
      return { message: `Updated ${input.name}`, branch: input.name };
    },
    async gitDeleteBranch(_cwd, input) {
      return { message: `Deleted ${input.name}` };
    },
    async gitRenameBranch(_cwd, input) {
      if (currentBranch === input.oldName) currentBranch = input.newName;
      return { message: `Renamed to ${input.newName}`, branch: input.newName };
    },
    async gitMerge(_cwd, input) {
      return { message: `Merged ${input.ref}` };
    },
    async gitRebase(_cwd, input) {
      return { message: `Rebased onto ${input.onto}` };
    },
    async gitOperation(_cwd, input) {
      return { message: `Operation ${input.action} done` };
    },
    async gitStage() {
      return { message: "Staged" };
    },
    async gitUnstage() {
      return { message: "Unstaged" };
    },
    async gitDiscard() {
      return { message: "Discarded" };
    },
    async gitCommit(_cwd, input) {
      return { message: `Committed: ${input.message}`, sha: "ae97bfe" };
    },
    async gitCommitAction(_cwd, input) {
      return { message: `Executed ${input.action}` };
    },
    async gitTagAction(_cwd, input) {
      return { message: `Tag ${input.action}` };
    },
    async gitStashAction(_cwd, input) {
      return { message: `Stash ${input.action}` };
    },
    async gitCreateWorktree(_cwd, input) {
      return {
        message: `Created worktree at ${input.path}`,
        path: input.path,
        branch: input.branch,
      };
    },
  };
}
