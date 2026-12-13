import type { AgentTimelineItem } from "@/lib/coding/session-reducer.ts";
import { AGENT_OUTPUT_SCENARIOS } from "../agent-output/fixtures.ts";

export type MockSession = {
  id: string;
  projectId: string;
  title: string;
  updatedAt: string;
  status: "idle" | "running" | "unread";
  branch: string;
  items: AgentTimelineItem[];
};

export type MockProject = {
  id: string;
  name: string;
  path: string;
};

export type RightToolId = "terminal" | "git" | "files" | "browser" | "notes" | "canvas";

export const MOCK_PROJECTS: MockProject[] = [
  { id: "sololab", name: "sololab", path: "/Users/hugo/Developer/sololab" },
  { id: "design-kit", name: "design-kit", path: "/Users/hugo/Developer/design-kit" },
];

const fullWorkflow = AGENT_OUTPUT_SCENARIOS[0]?.items ?? [];
const markdownShowcase = AGENT_OUTPUT_SCENARIOS[1]?.items ?? [];
const foldedProgress = AGENT_OUTPUT_SCENARIOS[2]?.items ?? [];

export const MOCK_SESSIONS: MockSession[] = [
  {
    id: "sess-shell",
    projectId: "sololab",
    title: "排查 Agent 回复代码块与表格溢出",
    updatedAt: "刚刚",
    status: "idle",
    branch: "style/agent-output-ui",
    items: fullWorkflow,
  },
  {
    id: "sess-refactor",
    projectId: "sololab",
    title: "重构侧栏筛选逻辑并跑全量检查",
    updatedAt: "8 分钟前",
    status: "running",
    branch: "feat/codex-acp-bridge",
    items: foldedProgress,
  },
  {
    id: "sess-markdown",
    projectId: "sololab",
    title: "核对 Markdown 标题、表格与代码块排版",
    updatedAt: "昨天",
    status: "unread",
    branch: "main",
    items: markdownShowcase,
  },
  {
    id: "sess-tokens",
    projectId: "design-kit",
    title: "整理深浅色 Oreo 黑白灰语义 Token",
    updatedAt: "3 天前",
    status: "idle",
    branch: "main",
    items: markdownShowcase,
  },
];

export const MOCK_FILE_TREE = [
  { name: "apps/", depth: 0, kind: "dir" as const },
  { name: "desktop/", depth: 1, kind: "dir" as const },
  { name: "web/", depth: 1, kind: "dir" as const },
  { name: "src/pages/app-shell.tsx", depth: 2, kind: "file" as const, modified: true },
  {
    name: "src/pages/coding/coding-workspace.tsx",
    depth: 2,
    kind: "file" as const,
    modified: true,
  },
  { name: "src/pages/coding/coding-timeline.tsx", depth: 2, kind: "file" as const },
  { name: "src/styles.css", depth: 2, kind: "file" as const, modified: true },
  { name: "ui-lab/", depth: 1, kind: "dir" as const },
  { name: "src/prototypes/app-shell/prototype.tsx", depth: 2, kind: "file" as const },
  { name: "packages/agent-protocol/", depth: 0, kind: "dir" as const },
];

export const MOCK_GIT_CHANGES = [
  { path: "apps/web/src/pages/app-shell.tsx", status: "M" as const, added: 18, removed: 6 },
  {
    path: "apps/web/src/pages/coding/coding-workspace.tsx",
    status: "M" as const,
    added: 34,
    removed: 12,
  },
  { path: "apps/web/src/styles.css", status: "M" as const, added: 22, removed: 4 },
  {
    path: "apps/ui-lab/src/prototypes/app-shell/prototype.tsx",
    status: "A" as const,
    added: 240,
    removed: 0,
  },
];
