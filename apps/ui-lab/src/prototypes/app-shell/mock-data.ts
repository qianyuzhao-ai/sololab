import type {
  AgentPresetId,
  AgentProject,
  AgentProjectGitMeta,
  AgentSessionInfo,
  AgentSessionMeta,
  ArchivedAgentSession,
  ContextBudgetSnapshot,
  PendingPermission,
} from "@sololab/desktop/api";
import type { MentionMenuEntry } from "@/lib/coding/agent-mentions.ts";
import { LOCAL_SLASH_COMMANDS } from "@/lib/coding/agent-slash.ts";
import { type DiffFile, parseFilePatch, splitUnifiedDiff } from "@/lib/coding/diff.ts";
import { LOCAL_MCP_REGISTRY } from "@/lib/coding/local-mcps.ts";
import type { GitMark } from "@/lib/coding/project-files.ts";
import type { AgentSessionState } from "@/lib/coding/session-reducer.ts";
import { slashEntries } from "@/pages/coding/coding-slash-menu.tsx";
import { AGENT_OUTPUT_SCENARIOS } from "../agent-output/fixtures.ts";

export type RightToolId = "blank" | "terminal" | "git" | "files" | "browser" | "notes" | "canvas";

const NOW = Date.now();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const MOCK_AVAILABLE_AGENTS: ReadonlyArray<{ id: AgentPresetId; label: string }> = [
  { id: "agy", label: "Antigravity" },
  { id: "codex", label: "Codex" },
  { id: "claude", label: "Claude Code" },
  { id: "grok", label: "Grok Build" },
];

export const MOCK_AGENT_LABELS: Readonly<Record<string, string>> = {
  agy: "Antigravity",
  codex: "Codex",
  claude: "Claude Code",
  grok: "Grok Build",
};

export const MOCK_MODELS = [
  { id: "gemini-4-neon", label: "Gemini 4 Neon", provider: "google" },
  { id: "gpt-5.3-codex", label: "GPT-5.3 Codex", provider: "openai" },
  { id: "claude-4.5-sonnet", label: "Claude 4.5 Sonnet", provider: "anthropic" },
] as const;

export const MOCK_MODES = [
  { id: "agent", label: "Agent", description: "默认自主执行并按需请求确认" },
  { id: "plan", label: "Plan", description: "先出完整方案再动手改代码" },
  { id: "auto", label: "Auto", description: "自动放行常规文件与命令操作" },
] as const;

export const MOCK_BRANCHES = [
  "style/agent-output-ui",
  "feat/codex-acp-bridge",
  "dev",
  "main",
] as const;

export const MOCK_PROJECTS: AgentProject[] = [
  {
    name: "sololab",
    path: "/Users/hugo/Developer/sololab",
    addedAt: new Date(NOW - 14 * DAY).toISOString(),
  },
  {
    name: "design-kit",
    path: "/Users/hugo/Developer/design-kit",
    addedAt: new Date(NOW - 30 * DAY).toISOString(),
  },
];

export const MOCK_PROJECT_GIT_META: Record<string, AgentProjectGitMeta> = {
  "/Users/hugo/Developer/sololab": {
    path: "/Users/hugo/Developer/sololab",
    repoRoot: "/Users/hugo/Developer/sololab",
    repoName: "sololab",
    branch: "style/agent-output-ui",
    isWorktree: false,
  },
  "/Users/hugo/Developer/design-kit": {
    path: "/Users/hugo/Developer/design-kit",
    repoRoot: "/Users/hugo/Developer/design-kit",
    repoName: "design-kit",
    branch: "main",
    isWorktree: false,
  },
};

export const MOCK_ACTIVE_SESSIONS: AgentSessionInfo[] = [
  {
    sessionId: "sess-shell",
    cwd: "/Users/hugo/Developer/sololab",
    title: "排查 Agent 回复代码块与表格溢出",
    updatedAt: new Date(NOW - 2 * MINUTE).toISOString(),
    presetId: "agy",
  },
  {
    sessionId: "sess-refactor",
    cwd: "/Users/hugo/Developer/sololab",
    title: "重构侧栏筛选逻辑并跑全量检查",
    updatedAt: new Date(NOW - 12 * MINUTE).toISOString(),
    presetId: "codex",
  },
  {
    sessionId: "sess-approval",
    cwd: "/Users/hugo/Developer/sololab",
    title: "设计新版消息工具栏并打包验证",
    updatedAt: new Date(NOW - 38 * MINUTE).toISOString(),
    presetId: "agy",
  },
  {
    sessionId: "sess-markdown",
    cwd: "/Users/hugo/Developer/sololab",
    title: "核对 Markdown 标题、表格与代码块排版",
    updatedAt: new Date(NOW - 5 * HOUR).toISOString(),
    presetId: "claude",
  },
  {
    sessionId: "sess-tokens",
    cwd: "/Users/hugo/Developer/design-kit",
    title: "整理深浅色 Oreo 黑白灰语义 Token",
    updatedAt: new Date(NOW - 2 * DAY).toISOString(),
    presetId: "agy",
  },
];

export const MOCK_ARCHIVED_SESSIONS: ArchivedAgentSession[] = [
  {
    sessionId: "sess-archived-1",
    cwd: "/Users/hugo/Developer/sololab",
    title: "v2.1.0 发版前公证脚本排查",
    updatedAt: new Date(NOW - 8 * DAY).toISOString(),
    archivedAt: new Date(NOW - 7 * DAY).toISOString(),
    presetId: "agy",
  },
];

export const MOCK_SESSION_META: Record<string, AgentSessionMeta> = {
  "sess-shell": {
    presetId: "agy",
    sessionId: "sess-shell",
    pinned: true,
    pinnedAt: new Date(NOW - 2 * HOUR).toISOString(),
  },
};

const fullWorkflow = AGENT_OUTPUT_SCENARIOS[0]?.items ?? [];
const markdownShowcase = AGENT_OUTPUT_SCENARIOS[1]?.items ?? [];
const foldedProgress = AGENT_OUTPUT_SCENARIOS[2]?.items ?? [];
const approvalScenario = AGENT_OUTPUT_SCENARIOS[3];
const subagentMedia = AGENT_OUTPUT_SCENARIOS[4]?.items ?? [];

function makeSessionState(
  turns: AgentSessionState["turns"],
  usedTokens: number,
  sizeTokens = 200_000,
): AgentSessionState {
  return {
    turns,
    configOptions: [],
    modes: null,
    tier: null,
    availableCommands: [],
    usage: { used: usedTokens, size: sizeTokens },
    usageHistory: [
      { turnId: "hist-1", used: Math.round(usedTokens * 0.45), size: sizeTokens },
      { turnId: "hist-2", used: Math.round(usedTokens * 0.72), size: sizeTokens },
      { turnId: "hist-3", used: usedTokens, size: sizeTokens },
    ],
    nextSeq: 100,
    hydrated: true,
    emptyHistory: turns.length === 0,
  };
}

export const MOCK_SESSION_STATES: Record<string, AgentSessionState> = {
  "sess-shell": makeSessionState(
    [
      {
        id: "turn-shell-1",
        status: "completed",
        startedAtMs: NOW - 15 * MINUTE,
        completedAtMs: NOW - 14 * MINUTE,
        items: fullWorkflow,
      },
      {
        id: "turn-shell-2",
        status: "completed",
        startedAtMs: NOW - 4 * MINUTE,
        completedAtMs: NOW - 2 * MINUTE,
        items: subagentMedia,
      },
    ],
    48_600,
  ),
  "sess-refactor": makeSessionState(
    [
      {
        id: "turn-refactor-1",
        status: "inProgress",
        startedAtMs: NOW - 12 * MINUTE,
        items: foldedProgress,
      },
    ],
    61_200,
  ),
  "sess-approval": makeSessionState(
    [
      {
        id: "turn-approval-1",
        status: "inProgress",
        startedAtMs: NOW - 38 * MINUTE,
        items: approvalScenario?.items ?? [],
      },
    ],
    34_800,
  ),
  "sess-markdown": makeSessionState(
    [
      {
        id: "turn-markdown-1",
        status: "completed",
        startedAtMs: NOW - 5 * HOUR,
        completedAtMs: NOW - 5 * HOUR + 3_600,
        items: markdownShowcase,
      },
    ],
    22_400,
  ),
  "sess-tokens": makeSessionState(
    [
      {
        id: "turn-tokens-1",
        status: "completed",
        startedAtMs: NOW - 2 * DAY,
        completedAtMs: NOW - 2 * DAY + 5_000,
        items: markdownShowcase,
      },
    ],
    18_900,
  ),
};

export const MOCK_SESSION_APPROVALS: Record<string, PendingPermission[]> = {
  "sess-approval": approvalScenario?.approvals ?? [],
};

export const MOCK_CONTEXT_BUDGET: ContextBudgetSnapshot = {
  generatedAt: new Date(NOW).toISOString(),
  projectPath: "/Users/hugo/Developer/sololab",
  referenceBudgetTokens: 20_000,
  rulesBudgetTokens: 10_000,
  extensionsBudgetTokens: 20_000,
  totalBudgetTokens: 30_000,
  totalEstimatedTokens: 10_700,
  rules: {
    totalTokens: 3_280,
    projectTokens: 2_320,
    globalTokens: 960,
    enabledCount: 3,
    items: [
      {
        id: "rule-memory",
        name: "SoloLab 常驻记忆",
        kind: "sololab-memory",
        sourceLabel: "SoloLab 记忆",
        enabled: true,
        summary: "每次做完功能点及时 commit；注释与说明用中文大白话",
        chars: 1_120,
        itemCount: 2,
        tokens: 420,
      },
      {
        id: "rule-agents",
        name: "AGENTS.md",
        kind: "project-rule",
        sourceLabel: "当前项目",
        enabled: true,
        path: "/Users/hugo/Developer/sololab/AGENTS.md",
        summary: "SoloLab 工程规范、分支红线与样式规范",
        chars: 6_400,
        tokens: 2_320,
      },
      {
        id: "rule-neon",
        name: "neon-subagent-delegation.md",
        kind: "global-rule",
        sourceLabel: "Antigravity 全局规则",
        enabled: true,
        path: "/Users/hugo/.gemini/config/rules/neon-subagent-delegation.md",
        summary: "轻量任务委派给 Flash 子智能体",
        chars: 1_500,
        tokens: 540,
      },
    ],
  },
  skills: {
    totalTokens: 1_940,
    budgetTokens: 14_520,
    overheadTokens: 180,
    untruncatedIndexTokens: 1_940,
    enabledFullTokens: 8_400,
    usedChars: 5_200,
    maxChars: 40_000,
    totalCount: 2,
    enabledCount: 2,
    includedCount: 2,
    truncatedCount: 0,
    items: [
      {
        id: "skill-shadcn",
        dirName: "shadcn-ui",
        name: "shadcn-ui",
        description: "shadcn/ui 组件集成与样式规范",
        skillFilePath: "/Users/hugo/.agents/skills/shadcn-ui/SKILL.md",
        enabled: true,
        included: true,
        truncated: false,
        deduplicated: false,
        isSymlink: false,
        extraFileCount: 0,
        indexTokens: 920,
        fullTokens: 4_100,
      },
      {
        id: "skill-react",
        dirName: "react-best-practices",
        name: "react-best-practices",
        description: "React 性能与架构最佳实践",
        skillFilePath: "/Users/hugo/.agents/skills/react-best-practices/SKILL.md",
        enabled: true,
        included: true,
        truncated: false,
        deduplicated: false,
        isSymlink: false,
        extraFileCount: 0,
        indexTokens: 1_020,
        fullTokens: 4_300,
      },
    ],
  },
  mcp: {
    totalTokens: 5_480,
    enabledServerCount: 4,
    probedEnabledServerCount: 4,
    unprobedEnabledServerCount: 0,
    totalToolCount: 34,
    servers: [
      {
        key: "sololab_notes",
        id: "sololab_notes",
        name: "sololab_notes",
        source: "builtin",
        builtinId: "sololab_notes",
        transport: "http",
        enabled: true,
        running: true,
        probed: true,
        toolCount: 10,
        tokens: 1_620,
        instructionsTokens: 120,
        tools: [],
      },
      {
        key: "sololab_browser",
        id: "sololab_browser",
        name: "sololab_browser",
        source: "builtin",
        builtinId: "sololab_browser",
        transport: "http",
        enabled: true,
        running: true,
        probed: true,
        toolCount: 14,
        tokens: 2_180,
        instructionsTokens: 180,
        tools: [],
      },
      {
        key: "sololab_canvas",
        id: "sololab_canvas",
        name: "sololab_canvas",
        source: "builtin",
        builtinId: "sololab_canvas",
        transport: "http",
        enabled: true,
        running: true,
        probed: true,
        toolCount: 7,
        tokens: 1_140,
        instructionsTokens: 90,
        tools: [],
      },
      {
        key: "sololab_memory",
        id: "sololab_memory",
        name: "sololab_memory",
        source: "builtin",
        builtinId: "sololab_memory",
        transport: "http",
        enabled: true,
        running: true,
        probed: true,
        toolCount: 3,
        tokens: 540,
        instructionsTokens: 60,
        tools: [],
      },
    ],
  },
};

export const MOCK_SLASH_ENTRIES = slashEntries(
  [
    { name: "plan", description: "先梳理方案与步骤，确认后再写代码" },
    { name: "compact", description: "压缩历史上下文，释放窗口预算" },
    { name: "review", description: "审查当前分支的改动与潜在问题" },
  ],
  LOCAL_SLASH_COMMANDS,
  [],
  () => undefined,
);

export const MOCK_MENTION_MCPS: Extract<MentionMenuEntry, { kind: "mcp" }>[] =
  LOCAL_MCP_REGISTRY.map((mcp) => ({
    kind: "mcp" as const,
    key: `mcp:${mcp.server}`,
    mcp,
  }));

export const MOCK_MENTION_NOTES: Extract<MentionMenuEntry, { kind: "note" }>[] = [
  {
    kind: "note",
    key: "note:page-shell-spec",
    note: {
      id: "page-shell-spec",
      title: "v3.2 主窗口外壳改版方案",
      trail: "设计评审 / 界面框架",
      icon: "📐",
    },
  },
  {
    kind: "note",
    key: "note:page-agent-format",
    note: {
      id: "page-agent-format",
      title: "Agent 输出排版细节核对清单",
      trail: "设计评审 / 对话流",
      icon: "📝",
    },
  },
];

export type MockFileEntry = {
  path: string;
  name: string;
  depth: number;
  isDirectory: boolean;
  mark?: GitMark;
  changed?: boolean;
  content?: string;
};

export const MOCK_FILE_ENTRIES: MockFileEntry[] = [
  { path: "apps", name: "apps", depth: 0, isDirectory: true },
  { path: "apps/web", name: "web", depth: 1, isDirectory: true },
  {
    path: "apps/web/src/pages/app-shell.tsx",
    name: "app-shell.tsx",
    depth: 2,
    isDirectory: false,
    mark: "M",
    changed: true,
    content: `export function WindowTopBar({ sidebarOpen, rightActions }: WindowTopBarProps) {
  return (
    <div
      data-drag-region=""
      data-surface="sidebar"
      className="flex h-11 shrink-0 items-center justify-between gap-2 px-2.5 select-none"
    >
      {/* 左侧红绿灯留白 + 侧栏折叠开关 */}
      {rightActions}
    </div>
  );
}`,
  },
  {
    path: "apps/web/src/pages/coding/coding-workspace.tsx",
    name: "coding-workspace.tsx",
    depth: 2,
    isDirectory: false,
    mark: "M",
    changed: true,
    content: `// 三栏工作台骨架：左栏项目会话 + 中栏分屏浮卡 + 右栏多标签工具面板
<ResizablePanelGroup orientation="horizontal">
  <CodingSidebarPanel />
  <CodingMainPanel />
  <CodingRightPanel />
</ResizablePanelGroup>`,
  },
  {
    path: "apps/web/src/styles.css",
    name: "styles.css",
    depth: 2,
    isDirectory: false,
    mark: "M",
    changed: true,
    content: `:root {
  --radius: 0.5rem;
  --background: #ffffff;
  --sidebar: #f9f9f9;
  --sidebar-foreground: #646464;
  --border: rgba(0, 0, 0, 0.09);
}`,
  },
  { path: "apps/ui-lab", name: "ui-lab", depth: 1, isDirectory: true },
  {
    path: "apps/ui-lab/src/prototypes/app-shell/prototype.tsx",
    name: "prototype.tsx",
    depth: 2,
    isDirectory: false,
    mark: "A",
    changed: true,
    content: `// 独立的外壳原型草稿，评审通过后可 1:1 还原回 apps/web`,
  },
];

const SAMPLE_UNIFIED_DIFF = `diff --git a/apps/web/src/pages/app-shell.tsx b/apps/web/src/pages/app-shell.tsx
index 8e14c2a..c91a0f3 100644
--- a/apps/web/src/pages/app-shell.tsx
+++ b/apps/web/src/pages/app-shell.tsx
@@ -128,8 +128,7 @@ export function WindowTopBar({
         <div className="flex items-center gap-1.5">
           <Button size="icon-sm" variant="ghost" onClick={toggleSidebar}>
-            <PanelLeft className="size-4" />
+            <SidebarLeftIcon className="size-4" />
           </Button>
         </div>
         <div className="flex items-center gap-0.5">
-          {topBarRightTools}
           <Button size="icon-sm" variant="ghost" onClick={toggleRightSidebar}>
-            <PanelRight className="size-4" />
+            <SidebarRightIcon className="size-4" />
           </Button>
         </div>
diff --git a/apps/web/src/styles.css b/apps/web/src/styles.css
index 1d44b09..a23f91b 100644
--- a/apps/web/src/styles.css
+++ b/apps/web/src/styles.css
@@ -740,6 +740,7 @@
 :root {
   --radius: 0.5rem;
   --background: #ffffff;
+  --shell-frame-gap: 6px;
   --sidebar: #f9f9f9;
 }
`;

export const MOCK_DIFF_ITEMS: { file: DiffFile; parsed: ReturnType<typeof parseFilePatch> }[] =
  splitUnifiedDiff(SAMPLE_UNIFIED_DIFF).map((file) => ({
    file,
    parsed: parseFilePatch(file),
  }));
