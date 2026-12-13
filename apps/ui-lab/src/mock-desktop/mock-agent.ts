import type {
  AgentApi,
  AgentCapabilities,
  AgentConfigSnapshot,
  AgentConnectResult,
  AgentEvent,
  AgentInstanceStatus,
  AgentMcpStatus,
  AgentPreset,
  AgentPresetId,
  AgentProbeResult,
  AgentProject,
  AgentProjectGitMeta,
  AgentProjectsSnapshot,
  AgentSessionInfo,
  AgentSessionMeta,
  AgentStatus,
  ArchivedAgentSession,
  AvailableCommand,
  PendingPermission,
  SessionConfigOption,
  SessionModeState,
  SessionUpdate,
} from "@sololab/desktop/api";

const SCRATCH_CWD = "/Users/hugo/Library/Application Support/SoloLab/agent-scratch";
const SOLOLAB_CWD = "/Users/hugo/Developer/sololab";
const DESIGN_KIT_CWD = "/Users/hugo/Developer/design-kit";

const NOW = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const DEFAULT_PRESET: AgentPreset = {
  id: "agy",
  name: "Antigravity",
  description: "Google DeepMind 官方 ACP Coding Agent",
  command: "agy",
  args: ["acp"],
  loginCommand: "agy login",
};

const PRESETS: AgentPreset[] = [
  DEFAULT_PRESET,
  {
    id: "codex",
    name: "Codex",
    description: "OpenAI Codex App-Server ACP 桥接",
    command: "codex",
    args: ["app-server"],
    loginCommand: "codex login",
  },
  {
    id: "claude",
    name: "Claude Code",
    description: "Anthropic Claude Code CLI",
    command: "claude",
    args: [],
    loginCommand: "claude login",
  },
  {
    id: "grok",
    name: "Grok Build",
    description: "xAI Grok Build Coding Agent",
    command: "grok",
    args: ["acp"],
    loginCommand: "grok auth",
  },
];

const CAPABILITIES: AgentCapabilities = {
  loadSession: true,
  promptCapabilities: { image: true, embeddedContext: true },
  mcpCapabilities: { http: true, sse: false },
  sessionCapabilities: { list: {}, fork: {}, resume: {}, close: {} },
};

const CONFIG_OPTIONS: SessionConfigOption[] = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "gemini-4-neon",
    options: [
      { value: "gemini-4-neon", name: "Gemini 4 Neon" },
      { value: "gemini-4-carbon", name: "Gemini 4 Carbon" },
      { value: "gemini-4-flash", name: "Gemini 4 Flash" },
    ],
  },
  {
    id: "thought_level",
    name: "Thinking Effort",
    category: "thought_level",
    type: "select",
    currentValue: "high",
    options: [
      { value: "off", name: "Off" },
      { value: "low", name: "Low" },
      { value: "medium", name: "Medium" },
      { value: "high", name: "High" },
      { value: "max", name: "Max" },
    ],
  },
];

const MODES: SessionModeState = {
  currentModeId: "agent",
  availableModes: [
    { id: "agent", name: "Agent", description: "自主读写文件并按需请求命令权限" },
    { id: "plan", name: "Plan", description: "先梳理完整实施计划，确认后再执行" },
    { id: "auto", name: "Auto", description: "自动执行常规编码与验证步骤" },
  ],
};

const COMMANDS: AvailableCommand[] = [
  { name: "plan", description: "先做分步执行计划再动手改代码" },
  { name: "compact", description: "压缩早期上下文，释放窗口预算" },
  { name: "review", description: "审查当前分支改动与潜在风险" },
];

const PREVIEW_SVG_BASE64 = btoa(
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
    <rect width="640" height="360" fill="#18181b"/>
    <rect x="28" y="28" width="584" height="304" rx="14" fill="#27272a" stroke="#3f3f46" stroke-width="2"/>
    <rect x="52" y="56" width="180" height="16" rx="8" fill="#52525b"/>
    <rect x="52" y="92" width="536" height="104" rx="10" fill="#18181b" stroke="#3f3f46"/>
    <rect x="52" y="214" width="256" height="86" rx="10" fill="#18181b" stroke="#3f3f46"/>
    <rect x="332" y="214" width="256" height="86" rx="10" fill="#18181b" stroke="#3f3f46"/>
    <text x="320" y="150" fill="#e4e4e7" font-family="system-ui, sans-serif" font-size="18" text-anchor="middle">SoloLab UI Lab Mock Screenshot</text>
  </svg>`,
);

/** 每个预置会话对应的 ACP SessionUpdate 回放流，覆盖所有真实 Agent 输出格式。 */
const SESSION_HISTORIES: Record<string, SessionUpdate[]> = {
  "sess-full-workflow": [
    {
      sessionUpdate: "user_message_chunk",
      content: {
        type: "text",
        text: "帮我排查 Agent 回复里超长代码块和宽表格把页面撑开的问题，修完跑一遍检查。",
      },
    },
    {
      sessionUpdate: "agent_thought_chunk",
      content: {
        type: "text",
        text: "先读取 markdown.tsx 与 styles.css 里跟 pre、table 相关的样式规则，确认是否缺少 overflow-x-auto 或 min-w-0 约束，再修改并运行单测验证。",
      },
    },
    {
      sessionUpdate: "plan",
      entries: [
        { content: "定位 markdown.tsx 与表格容器样式", priority: "high", status: "completed" },
        { content: "补齐横向滚动容器与列换行约束", priority: "high", status: "completed" },
        { content: "执行 lint、typecheck 与单测验证", priority: "medium", status: "completed" },
      ],
    },
    {
      sessionUpdate: "tool_call",
      toolCallId: "tc-read-md",
      title: "读取 apps/web/src/components/markdown.tsx",
      kind: "read",
      status: "completed",
      locations: [{ path: `${SOLOLAB_CWD}/apps/web/src/components/markdown.tsx`, line: 42 }],
      content: [
        {
          type: "content",
          content: {
            type: "text",
            text: "Showing lines 40-78 of 196 in apps/web/src/components/markdown.tsx",
          },
        },
      ],
    },
    {
      sessionUpdate: "tool_call",
      toolCallId: "tc-edit-md",
      title: "编辑 apps/web/src/components/markdown.tsx",
      kind: "edit",
      status: "completed",
      locations: [{ path: `${SOLOLAB_CWD}/apps/web/src/components/markdown.tsx`, line: 64 }],
      content: [
        {
          type: "diff",
          path: `${SOLOLAB_CWD}/apps/web/src/components/markdown.tsx`,
          oldText: `return <div className="my-3">{children}</div>;`,
          newText: `return <div className="my-3 max-w-full overflow-x-auto">{children}</div>;`,
        },
      ],
    },
    {
      sessionUpdate: "tool_call",
      toolCallId: "tc-run-test",
      title: "运行 pnpm --filter @sololab/web test",
      kind: "execute",
      status: "completed",
      rawInput: { command: "pnpm --filter @sololab/web test" },
      content: [
        {
          type: "content",
          content: {
            type: "text",
            text: "✓ test/markdown.test.tsx (6 tests) 42ms\n✓ src/pages/coding/coding-timeline.test.ts (12 tests) 18ms\nTests  18 passed (18)",
          },
        },
      ],
    },
    {
      sessionUpdate: "agent_message_chunk",
      content: {
        type: "text",
        text: `已经修复 \`apps/web/src/components/markdown.tsx\` 里的代码块与宽表格横向溢出问题，并补齐了回归单测。

### 改动说明

1. **代码块容器**：外层增加独立横向滚动约束，超长单行命令不再撑破消息流宽度。
2. **表格列策略**：普通文字列自然折行，状态和数值列保持紧凑对齐。

| 检查项 | 命令 | 结果 |
| :--- | :--- | :--- |
| 代码与格式 | \`pnpm lint\` | 0 错误 |
| 类型检查 | \`pnpm typecheck\` | 通过 |
| 单元测试 | \`pnpm test\` | 18 passed |

\`\`\`tsx
export function TableWrapper({ children }: { children: React.ReactNode }) {
  return <div className="my-3 max-w-full overflow-x-auto">{children}</div>;
}
\`\`\`

> 你现在看到的是直接跑在 \`apps/ui-lab\` 上的 **100% 真实 SoloLab 全站代码**。`,
      },
    },
    {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "顺便派子 Agent 检查一下截图预览效果。" },
    },
    {
      sessionUpdate: "tool_call",
      toolCallId: "tc-sub-1",
      name: "invoke_subagent",
      title: "Run invoke_subagent",
      kind: "other",
      status: "completed",
      rawInput: {
        Model: "flash",
        Role: "UI Layout Auditor",
        TypeName: "research",
        Prompt: "检查浅色与深色模式下的圆角、间距和代码高亮对比度。",
      },
      content: [
        {
          type: "content",
          content: {
            type: "text",
            text: "核对完毕：所有浮卡均采用 `rounded-xl` 与 6px 外围间距，深浅色 Token 对比度正常。",
          },
        },
      ],
    },
    {
      sessionUpdate: "tool_call",
      toolCallId: "tc-img-1",
      title: "读取 ui-preview.svg",
      kind: "read",
      status: "completed",
      locations: [{ path: "/tmp/ui-preview.svg" }],
      content: [
        {
          type: "content",
          content: {
            type: "image",
            data: PREVIEW_SVG_BASE64,
            mimeType: "image/svg+xml",
            uri: "/tmp/ui-preview.svg",
          },
        },
      ],
    },
    {
      sessionUpdate: "agent_message_chunk",
      content: {
        type: "text",
        text: `子 Agent 已完成核对，界面快照如下（点击图片可测试大图预览弹窗）：\n\n![ui-preview](data:image/svg+xml;base64,${PREVIEW_SVG_BASE64})`,
      },
    },
    { sessionUpdate: "usage_update", used: 48_600, size: 200_000 },
  ],
  "sess-markdown-showcase": [
    {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "展示一份包含完整 Markdown 排版元素的示例回复，方便调样式。" },
    },
    {
      sessionUpdate: "agent_message_chunk",
      content: {
        type: "text",
        text: `# 一级标题：Agent 输出排版规范全集

这是一段常规中文正文，用来观察中英文混排（React 19 + Tailwind CSS v4 + Vite 8）的字距与行高，包含 **加粗强调**、*斜体文字*、~~删除线~~、行内代码 \`src/overrides/\` 以及链接 [SoloLab 仓库](https://github.com/sololab)。

## 二级标题：列表与任务清单

1. **同名影子覆写**：需要改哪个页面，就把 \`apps/web/src/\` 下对应文件复制到 \`apps/ui-lab/src/overrides/\`。
2. **零拼装误差**：未覆写的模块全部直接走 \`apps/web\` 原文件：
   - Coding 工作台、分屏、右侧 Git / 文件 / 终端面板开箱即用；
   - 笔记页、画布页、插件页与全部设置子页均可直接点开。
3. **待办核对项**：
   - [x] 注入浏览器内存版 \`window.sololab\`
   - [x] 支持一键热切换「覆写版 / 现网原版」对比
   - [ ] 在 \`src/overrides/\` 中打磨新的窗口外壳与消息样式

### 三级标题：引用与代码块

> 提示：想快速试几行全局 CSS 变量或选择器，直接写在 \`apps/ui-lab/src/overrides.css\` 里即可实时热更新。

\`\`\`bash
pnpm dev:ui
\`\`\`

\`\`\`ts
// vite.config.ts 同名影子覆写示意
const candidate = join(overridesDir, relative(webSrcDir, cleanId));
if (existsSync(candidate)) return candidate;
\`\`\`

| 区域 | 真实源文件 | 覆写目标路径 |
| :--- | :--- | :--- |
| 窗口外壳与顶栏 | \`apps/web/src/pages/app-shell.tsx\` | \`apps/ui-lab/src/overrides/pages/app-shell.tsx\` |
| Coding 三栏框架 | \`apps/web/src/pages/coding/coding-workspace.tsx\` | \`apps/ui-lab/src/overrides/pages/coding/coding-workspace.tsx\` |
| 对话流与工具卡片 | \`apps/web/src/pages/coding/coding-timeline.tsx\` | \`apps/ui-lab/src/overrides/pages/coding/coding-timeline.tsx\` |`,
      },
    },
    { sessionUpdate: "usage_update", used: 26_400, size: 200_000 },
  ],
  "sess-interactive-cards": [
    {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "开始调整顶栏和侧栏布局，先跟我确认几个交互细节。" },
    },
    {
      sessionUpdate: "agent_message_chunk",
      content: {
        type: "text",
        text: "动手改之前先跟你确认两个设计偏好（下面的问卷卡片可以直接点选交互）：",
      },
    },
    {
      sessionUpdate: "tool_call",
      toolCallId: "tc-ask-ui",
      name: "ask_question",
      title: "Run ask_question",
      kind: "other",
      status: "completed",
      rawInput: {
        questions: [
          {
            question: "顶栏右侧的工具入口想怎么收拢？",
            is_multi_select: false,
            options: [
              "(Recommended) 只保留一个右栏开关图标，内部通过标签页切换工具",
              "保留常用 2-3 个高频工具图标",
            ],
          },
          {
            question: "主内容区浮卡与窗口外框的关系？",
            is_multi_select: false,
            options: [
              "(Recommended) 保留 6px 外框窄边与 12px 圆角浮卡",
              "去掉外框间距，改为通高细分割线平铺",
            ],
          },
        ],
      },
    },
    { sessionUpdate: "usage_update", used: 31_200, size: 200_000 },
  ],
  "sess-design-tokens": [
    {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "盘点当前深浅色主题的核心背景色阶。" },
    },
    {
      sessionUpdate: "agent_thought_chunk",
      content: { type: "text", text: "读取 styles.css 中的 :root 与 .dark 变量定义并整理对比表。" },
    },
    {
      sessionUpdate: "tool_call",
      toolCallId: "tc-read-css",
      title: "读取 apps/web/src/styles.css",
      kind: "read",
      status: "completed",
      locations: [{ path: `${SOLOLAB_CWD}/apps/web/src/styles.css`, line: 738 }],
    },
    {
      sessionUpdate: "agent_message_chunk",
      content: {
        type: "text",
        text: "已整理完 Oreo 极简黑白灰语义 Token：\n\n- **浅色**：`--background: #ffffff`，`--sidebar: #f9f9f9`，`--border: rgba(0, 0, 0, 0.09)`\n- **深色**：`--background: #111111`，`--sidebar: #191919`，`--border: rgba(255, 255, 255, 0.11)`",
      },
    },
    { sessionUpdate: "usage_update", used: 18_500, size: 200_000 },
  ],
  "sess-recent-scratch": [
    {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "帮我顺手梳理下 macOS 侧边栏分区的折叠交互细节。" },
    },
    {
      sessionUpdate: "agent_message_chunk",
      content: {
        type: "text",
        text: "建议把「已置顶」「项目」「最近」统一做成平级可折叠分区：默认只保留安静的分区标题，鼠标悬停时再同步浮现折叠箭头与快捷按钮。",
      },
    },
    { sessionUpdate: "usage_update", used: 6_400, size: 200_000 },
  ],
};

export function createMockAgentApi(): AgentApi {
  let seq = 100;
  const nextId = (prefix: string) => {
    seq += 1;
    return `${prefix}-${seq}`;
  };

  const listeners = new Set<(events: AgentEvent[]) => void>();
  const emit = (events: AgentEvent[]) => {
    for (const listener of listeners) {
      listener(events);
    }
  };

  let activePresetId: AgentPresetId = "agy";
  let enabledPresetIds: AgentPresetId[] = ["agy", "codex", "claude", "grok"];

  let projects: AgentProject[] = [
    {
      name: "sololab",
      path: SOLOLAB_CWD,
      addedAt: new Date(NOW - 20 * DAY).toISOString(),
    },
    {
      name: "design-kit",
      path: DESIGN_KIT_CWD,
      addedAt: new Date(NOW - 35 * DAY).toISOString(),
    },
  ];
  let pinnedProjects: string[] = [SOLOLAB_CWD];
  let manualOrder: string[] = [SOLOLAB_CWD, DESIGN_KIT_CWD];

  let activeSessions: AgentSessionInfo[] = [
    {
      sessionId: "sess-full-workflow",
      cwd: SOLOLAB_CWD,
      title: "排查 Agent 回复代码块与表格溢出",
      updatedAt: new Date(NOW - 3 * MIN).toISOString(),
      presetId: "agy",
    },
    {
      sessionId: "sess-markdown-showcase",
      cwd: SOLOLAB_CWD,
      title: "Agent 输出 Markdown 排版规范全集",
      updatedAt: new Date(NOW - 25 * MIN).toISOString(),
      presetId: "agy",
    },
    {
      sessionId: "sess-interactive-cards",
      cwd: SOLOLAB_CWD,
      title: "顶栏与窗口外壳交互细节确认",
      updatedAt: new Date(NOW - 2 * HOUR).toISOString(),
      presetId: "codex",
    },
    {
      sessionId: "sess-design-tokens",
      cwd: DESIGN_KIT_CWD,
      title: "盘点深浅色 Oreo 黑白灰语义色阶",
      updatedAt: new Date(NOW - 2 * DAY).toISOString(),
      presetId: "claude",
    },
    {
      sessionId: "sess-recent-scratch",
      cwd: SCRATCH_CWD,
      title: "侧边栏分区折叠与悬停交互梳理",
      updatedAt: new Date(NOW - 12 * MIN).toISOString(),
      presetId: "agy",
    },
  ];

  let archivedSessions: ArchivedAgentSession[] = [
    {
      presetId: "agy",
      sessionId: "sess-archived-release",
      cwd: SOLOLAB_CWD,
      title: "v2.1.0 发版前公证与签名检查",
      updatedAt: new Date(NOW - 9 * DAY).toISOString(),
      archivedAt: new Date(NOW - 8 * DAY).toISOString(),
    },
  ];

  const sessionMeta: Record<string, AgentSessionMeta> = {
    "agy:sess-full-workflow": {
      presetId: "agy",
      sessionId: "sess-full-workflow",
      pinned: true,
      pinnedAt: new Date(NOW - 4 * HOUR).toISOString(),
    },
  };

  let pendingPermissions: PendingPermission[] = [];

  const buildProbe = (presetId: AgentPresetId): AgentProbeResult => {
    const preset = PRESETS.find((p) => p.id === presetId) ?? DEFAULT_PRESET;
    return {
      presetId: preset.id,
      command: preset.command,
      args: preset.args,
      installed: true,
      resolvedPath: `/usr/local/bin/${preset.command}`,
      version: "2.4.0-mock",
      loginCommand: preset.loginCommand,
    };
  };

  const buildInstances = (): AgentInstanceStatus[] =>
    PRESETS.filter((p) => enabledPresetIds.includes(p.id)).map((preset) => ({
      presetId: preset.id,
      preset,
      state: "ready",
      probe: buildProbe(preset.id),
      agentInfo: { name: preset.name, title: preset.name, version: "2.4.0" },
      agentCapabilities: CAPABILITIES,
      authMethods: [],
    }));

  const mcpStatus = (name: string, port: number): AgentMcpStatus => ({
    name,
    running: true,
    url: `http://127.0.0.1:${port}/mcp`,
    source: "builtin",
    transport: "http",
  });

  const buildProjectsSnapshot = (): AgentProjectsSnapshot => ({
    projects: [...projects],
    pinnedProjects: [...pinnedProjects],
    manualOrder: [...manualOrder],
  });

  const getActivePreset = (): AgentPreset =>
    PRESETS.find((p) => p.id === activePresetId) ?? DEFAULT_PRESET;

  const buildConnectResult = (presetId?: AgentPresetId): AgentConnectResult => {
    if (presetId && PRESETS.some((p) => p.id === presetId)) {
      activePresetId = presetId;
    }
    const activePreset = getActivePreset();
    return {
      protocolVersion: 1,
      agentInfo: { name: activePreset.name, title: activePreset.name, version: "2.4.0" },
      agentCapabilities: CAPABILITIES,
      authMethods: [],
      activePreset,
      agents: buildInstances(),
      pendingPermissions: [...pendingPermissions],
      scratchCwd: SCRATCH_CWD,
    };
  };

  const buildConfigSnapshot = (): AgentConfigSnapshot => {
    const activePreset = getActivePreset();
    const enabledPresets = PRESETS.filter((p) => enabledPresetIds.includes(p.id));
    return {
      config: {
        activePresetId,
        enabledPresetIds: [...enabledPresetIds],
        custom: { command: "", args: [] },
      },
      presets: [...PRESETS],
      activePreset,
      enabledPresets,
    };
  };

  return {
    async connect(presetId) {
      return buildConnectResult(presetId);
    },
    async status(): Promise<AgentStatus> {
      const activePreset = getActivePreset();
      const notesMcp = mcpStatus("sololab_notes", 43111);
      const memoryMcp = mcpStatus("sololab_memory", 43112);
      const canvasMcp = mcpStatus("sololab_canvas", 43113);
      const browserMcp = mcpStatus("sololab_browser", 43114);
      return {
        state: "ready",
        activePreset,
        probe: buildProbe(activePreset.id),
        agentInfo: { name: activePreset.name, title: activePreset.name, version: "2.4.0" },
        agentCapabilities: CAPABILITIES,
        authMethods: [],
        agents: buildInstances(),
        notesMcp,
        memoryMcp,
        canvasMcp,
        browserMcp,
        localMcps: [notesMcp, memoryMcp, canvasMcp, browserMcp],
        scratchCwd: SCRATCH_CWD,
      };
    },
    async restart(presetId) {
      return buildConnectResult(presetId);
    },
    async stderr() {
      return ["[ui-lab mock] ACP Agent running in browser memory mode."];
    },
    async listSessions() {
      return {
        sessions: [...activeSessions],
      };
    },
    async newSession(params) {
      const sessionId = nextId("sess-new");
      const cwd = params?.cwd ?? SOLOLAB_CWD;
      const presetId = params?.presetId ?? activePresetId;
      SESSION_HISTORIES[sessionId] = [];
      activeSessions = [
        {
          sessionId,
          cwd,
          title: "新对话",
          updatedAt: new Date().toISOString(),
          presetId,
        },
        ...activeSessions,
      ];
      emit([
        {
          kind: "sessionUpdate",
          presetId,
          notification: {
            sessionId,
            update: { sessionUpdate: "available_commands_update", availableCommands: COMMANDS },
          },
        },
      ]);
      return {
        sessionId,
        cwd,
        presetId,
        configOptions: CONFIG_OPTIONS,
        modes: MODES,
      };
    },
    async loadSession({ sessionId, presetId }) {
      const targetPreset = presetId ?? activePresetId;
      const history = SESSION_HISTORIES[sessionId] ?? [];
      const events: AgentEvent[] = [
        {
          kind: "sessionUpdate",
          presetId: targetPreset,
          notification: {
            sessionId,
            update: { sessionUpdate: "available_commands_update", availableCommands: COMMANDS },
          },
        },
        ...history.map(
          (update): AgentEvent => ({
            kind: "sessionUpdate",
            presetId: targetPreset,
            notification: { sessionId, update },
          }),
        ),
      ];
      emit(events);
      return {
        configOptions: CONFIG_OPTIONS,
        modes: MODES,
      };
    },
    async forkSession({ sessionId, cwd, presetId }) {
      const forkedId = nextId("sess-fork");
      SESSION_HISTORIES[forkedId] = [...(SESSION_HISTORIES[sessionId] ?? [])];
      activeSessions = [
        {
          sessionId: forkedId,
          cwd,
          title: "分支会话副本",
          updatedAt: new Date().toISOString(),
          presetId: presetId ?? activePresetId,
        },
        ...activeSessions,
      ];
      return {
        sessionId: forkedId,
        configOptions: CONFIG_OPTIONS,
        modes: MODES,
      };
    },
    async closeSession() {
      return {};
    },
    async listArchivedSessions() {
      return [...archivedSessions];
    },
    async archiveSession(params) {
      const existing = activeSessions.find((s) => s.sessionId === params.sessionId);
      activeSessions = activeSessions.filter((s) => s.sessionId !== params.sessionId);
      const entry: ArchivedAgentSession = {
        presetId: params.presetId ?? existing?.presetId ?? activePresetId,
        sessionId: params.sessionId,
        cwd: params.cwd ?? existing?.cwd ?? SOLOLAB_CWD,
        title: params.title ?? existing?.title ?? undefined,
        updatedAt: params.updatedAt ?? existing?.updatedAt ?? new Date().toISOString(),
        archivedAt: new Date().toISOString(),
      };
      archivedSessions = [
        entry,
        ...archivedSessions.filter((s) => s.sessionId !== params.sessionId),
      ];
      return entry;
    },
    async unarchiveSession({ sessionId }) {
      const target = archivedSessions.find((s) => s.sessionId === sessionId);
      archivedSessions = archivedSessions.filter((s) => s.sessionId !== sessionId);
      if (target) {
        activeSessions = [
          {
            sessionId: target.sessionId,
            cwd: target.cwd ?? SOLOLAB_CWD,
            title: target.title,
            updatedAt: new Date().toISOString(),
            presetId: target.presetId,
          },
          ...activeSessions,
        ];
      }
    },
    async deleteSession({ sessionId }) {
      activeSessions = activeSessions.filter((s) => s.sessionId !== sessionId);
      archivedSessions = archivedSessions.filter((s) => s.sessionId !== sessionId);
      for (const key of Object.keys(sessionMeta)) {
        if (sessionMeta[key]?.sessionId === sessionId) {
          delete sessionMeta[key];
        }
      }
      return { mode: "deleted" };
    },
    async listDeletedSessions() {
      return [];
    },
    async purgeDeletedSessions() {
      return { total: 0, deletedCount: 0, remainingCount: 0, failed: [] };
    },
    async prompt({ sessionId, prompt, presetId }) {
      const targetPreset = presetId ?? activePresetId;
      const userText =
        prompt
          .map((block) => (block.type === "text" ? block.text : `[${block.type}]`))
          .join(" ")
          .trim() || "测试消息";

      const history = SESSION_HISTORIES[sessionId] ?? [];
      const userUpdate: SessionUpdate = {
        sessionUpdate: "user_message_chunk",
        content: { type: "text", text: userText },
      };
      const thoughtUpdate: SessionUpdate = {
        sessionUpdate: "agent_thought_chunk",
        content: { type: "text", text: "正在 UI Lab 内存 Mock 环境中生成示例响应…" },
      };
      const replyText = `收到你的输入：「${userText}」。\n\n当前页面运行的是 **100% 真实的 \`apps/web\` 整站代码**，底层由 \`apps/ui-lab/src/mock-desktop\` 提供内存数据。要修改任何组件样式，只需把对应文件复制到 \`apps/ui-lab/src/overrides/\` 同路径下即可。`;
      const replyUpdate: SessionUpdate = {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: replyText },
      };

      SESSION_HISTORIES[sessionId] = [...history, userUpdate, thoughtUpdate, replyUpdate];
      activeSessions = activeSessions.map((s) =>
        s.sessionId === sessionId
          ? {
              ...s,
              title: s.title === "新对话" ? userText.slice(0, 28) : s.title,
              updatedAt: new Date().toISOString(),
            }
          : s,
      );

      emit([
        {
          kind: "sessionUpdate",
          presetId: targetPreset,
          notification: { sessionId, update: thoughtUpdate },
        },
      ]);
      await new Promise((resolve) => setTimeout(resolve, 260));
      emit([
        {
          kind: "sessionUpdate",
          presetId: targetPreset,
          notification: { sessionId, update: replyUpdate },
        },
      ]);

      return {
        stopReason: "end_turn",
        usage: { inputTokens: 1200, outputTokens: 280, totalTokens: 1480 },
      };
    },
    async cancel() {},
    async setConfigOption() {
      return { configOptions: CONFIG_OPTIONS };
    },
    async setMode() {
      return {};
    },
    async respondPermission(requestId) {
      pendingPermissions = pendingPermissions.filter((p) => p.requestId !== requestId);
    },
    onEvents(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async listSessionMeta() {
      return { ...sessionMeta };
    },
    async updateSessionMeta(params) {
      const targetPresetId = params.presetId ?? activePresetId;
      const key = `${targetPresetId}:${params.sessionId}`;
      const existing = sessionMeta[key] ?? {
        presetId: targetPresetId,
        sessionId: params.sessionId,
      };
      const updated: AgentSessionMeta = {
        ...existing,
        ...(params.customTitle !== undefined
          ? { customTitle: params.customTitle || undefined }
          : {}),
        ...(params.pinned !== undefined
          ? {
              pinned: params.pinned,
              pinnedAt: params.pinned ? new Date().toISOString() : undefined,
            }
          : {}),
        ...(params.lastPromptAt !== undefined ? { lastPromptAt: params.lastPromptAt } : {}),
      };
      if (updated.customTitle || updated.pinned || updated.lastPromptAt) {
        sessionMeta[key] = updated;
      } else {
        delete sessionMeta[key];
      }
      return updated;
    },
    async listProjects() {
      return buildProjectsSnapshot();
    },
    async addProject(path) {
      if (!projects.some((p) => p.path === path)) {
        const name = path.split("/").filter(Boolean).pop() ?? path;
        projects = [{ path, name, addedAt: new Date().toISOString() }, ...projects];
        manualOrder = [path, ...manualOrder];
      }
      return buildProjectsSnapshot();
    },
    async removeProject(path) {
      projects = projects.filter((p) => p.path !== path);
      pinnedProjects = pinnedProjects.filter((p) => p !== path);
      manualOrder = manualOrder.filter((p) => p !== path);
      return buildProjectsSnapshot();
    },
    async deleteProject({ path }) {
      const beforeActive = activeSessions.length;
      const beforeArchived = archivedSessions.length;
      projects = projects.filter((p) => p.path !== path);
      pinnedProjects = pinnedProjects.filter((p) => p !== path);
      manualOrder = manualOrder.filter((p) => p !== path);
      activeSessions = activeSessions.filter((s) => s.cwd !== path);
      archivedSessions = archivedSessions.filter((s) => s.cwd !== path);
      return {
        snapshot: buildProjectsSnapshot(),
        deletedActiveCount: beforeActive - activeSessions.length,
        deletedArchivedCount: beforeArchived - archivedSessions.length,
      };
    },
    async pinProject(path, pinned) {
      pinnedProjects = pinned
        ? [path, ...pinnedProjects.filter((p) => p !== path)]
        : pinnedProjects.filter((p) => p !== path);
      return buildProjectsSnapshot();
    },
    async reorderProjects(paths) {
      manualOrder = [...paths];
      return buildProjectsSnapshot();
    },
    async projectGitMeta(paths) {
      const result: Record<string, AgentProjectGitMeta> = {};
      for (const path of paths) {
        const name = path.split("/").filter(Boolean).pop() ?? "repo";
        result[path] = {
          path,
          repoRoot: path,
          repoName: name,
          branch: path === SOLOLAB_CWD ? "dev" : "main",
          isWorktree: false,
        };
      }
      return result;
    },
    async pickProject() {
      return null;
    },
    async pickFolder() {
      return null;
    },
    async pickAttachments() {
      return [[`${SOLOLAB_CWD}/apps/web/src/pages/app-shell.tsx`, "file"]];
    },
    async droppedAttachments(files) {
      return files.map((file) => [`${SOLOLAB_CWD}/${file.name}`, "file"]);
    },
    async pastedAttachments(files) {
      return files.map((file) => [`/tmp/${file.name || "pasted.png"}`, "image"]);
    },
    async pasteClipboardImages() {
      return [];
    },
    async getConfig() {
      return buildConfigSnapshot();
    },
    async saveConfig(input) {
      if (input.activePresetId) activePresetId = input.activePresetId;
      if (input.enabledPresetIds && input.enabledPresetIds.length > 0) {
        enabledPresetIds = [...input.enabledPresetIds];
      }
      return buildConfigSnapshot();
    },
    async probeAgent(presetId) {
      return buildProbe(presetId ?? activePresetId);
    },
  };
}
