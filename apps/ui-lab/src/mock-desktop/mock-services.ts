import type {
  AISettings,
  BuiltinMcpInfo,
  CanvasDocument,
  CanvasSummary,
  ContextBudgetSnapshot,
  DesktopApi,
  ExternalMcpServer,
  McpProbeResult,
  McpSnapshot,
  MemoryItem,
  MemorySettings,
  NotesAISettings,
  Page,
  PageTreeNode,
  QuotaSnapshot,
  RemoteControlEvent,
  RemoteControlSnapshot,
  ScreenshotSettings,
  SkillDetail,
  SkillEntry,
  TerminalEvent,
  TrashedPage,
  UpdateState,
  UsageSettings,
  VoiceSettings,
} from "@sololab/desktop/api";

const NOW = new Date().toISOString();

export function createMockServices(): Omit<DesktopApi, "agent" | "files"> {
  // 1. 统一 AI 设置
  let aiSettings: AISettings = {
    providers: {
      dashscope: {
        id: "dashscope",
        baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
        hasKey: true,
      },
      deepseek: { id: "deepseek", baseURL: "https://api.deepseek.com/v1", hasKey: false },
      openai: { id: "openai", baseURL: "https://api.openai.com/v1", hasKey: true },
      google: {
        id: "google",
        baseURL: "https://generativelanguage.googleapis.com/v1beta",
        hasKey: true,
      },
      xai: { id: "xai", baseURL: "https://api.x.ai/v1", hasKey: false },
      custom: { id: "custom", baseURL: "", hasKey: false },
    },
    notes: { provider: "openai", model: "gpt-4.1-mini" },
    voice: { polishEnabled: true },
    screenshotTranslate: {
      provider: "google",
      model: "gemini-2.5-flash",
      targetLanguage: "zh-CN",
    },
  };

  let notesAISettings: NotesAISettings = {
    provider: "openai",
    model: "gpt-4.1-mini",
    baseURL: "https://api.openai.com/v1",
    hasKey: true,
  };

  // 2. 截屏设置
  let screenshotSettings: ScreenshotSettings = {
    enabled: true,
    shortcut: "Alt+Command+A",
    shortcutRegistered: true,
  };

  // 3. 终端内存流
  const terminalListeners = new Map<string, (event: TerminalEvent) => void>();

  // 4. 笔记内存库
  const pages = new Map<string, Page>([
    [
      "page-ui-guide",
      {
        id: "page-ui-guide",
        parentId: null,
        title: "UI Lab 影子覆写工作流说明",
        icon: "📐",
        createdAt: NOW,
        updatedAt: NOW,
        blocks: [
          {
            id: "b-1",
            type: "heading",
            props: { level: 2 },
            content: [{ type: "text", text: "如何无侵入修改 SoloLab 任意页面样式", styles: {} }],
            children: [],
          },
          {
            id: "b-2",
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "当前运行的是 100% 真实的 apps/web 整站代码。想修改哪个组件，只需将 apps/web/src 下的对应文件复制到 apps/ui-lab/src/overrides 相同相对路径下直接编辑即可。",
                styles: {},
              },
            ],
            children: [],
          },
        ],
      },
    ],
    [
      "page-design-tokens",
      {
        id: "page-design-tokens",
        parentId: null,
        title: "Oreo 语义色阶与圆角规范",
        icon: "🎨",
        createdAt: NOW,
        updatedAt: NOW,
        blocks: [
          {
            id: "b-3",
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "主窗口外框使用 --sidebar，主内容浮卡保留 6px 外边距与 12px 圆角（rounded-xl）。",
                styles: {},
              },
            ],
            children: [],
          },
        ],
      },
    ],
  ]);
  let trashedPages: TrashedPage[] = [];

  const buildPageTree = (parentId: string | null = null): PageTreeNode[] =>
    Array.from(pages.values())
      .filter((p) => p.parentId === parentId)
      .map((p) => ({
        id: p.id,
        title: p.title,
        icon: p.icon,
        updatedAt: p.updatedAt,
        children: buildPageTree(p.id),
      }));

  // 5. 个人记忆内存库
  let memorySettings: MemorySettings = { enabled: true };
  let memories: MemoryItem[] = [
    {
      id: "mem-commit",
      content: "每次做完一个功能点之后都要及时 commit，只提交自己改动的部分。",
      pinned: true,
      source: "user",
      createdAt: NOW,
      updatedAt: NOW,
    },
    {
      id: "mem-doc-style",
      content: "注释与说明用中文大白话，句子短一点，代码与包名保持英文原样。",
      pinned: true,
      source: "agent",
      createdAt: NOW,
      updatedAt: NOW,
    },
  ];

  // 6. 画布内存库
  const canvases = new Map<string, CanvasDocument>([
    [
      "canvas-arch",
      {
        id: "canvas-arch",
        title: "SoloLab 主界面布局草图",
        elementCount: 0,
        createdAt: NOW,
        updatedAt: NOW,
        elements: [],
        appState: {},
        files: {},
      },
    ],
  ]);

  const toCanvasSummary = (doc: CanvasDocument): CanvasSummary => ({
    id: doc.id,
    title: doc.title,
    elementCount: doc.elementCount,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  });

  // 7. MCP / Skills / ContextBudget
  let builtins: BuiltinMcpInfo[] = [
    {
      id: "sololab_notes",
      enabled: true,
      running: true,
      preferredPort: 43111,
      url: "http://127.0.0.1:43111/mcp",
    },
    {
      id: "sololab_memory",
      enabled: true,
      running: true,
      preferredPort: 43112,
      url: "http://127.0.0.1:43112/mcp",
    },
    {
      id: "sololab_canvas",
      enabled: true,
      running: true,
      preferredPort: 43113,
      url: "http://127.0.0.1:43113/mcp",
    },
    {
      id: "sololab_browser",
      enabled: true,
      running: true,
      preferredPort: 43114,
      url: "http://127.0.0.1:43114/mcp",
    },
  ];
  let externals: ExternalMcpServer[] = [];

  const mockProbe: McpProbeResult = {
    ok: true,
    latencyMs: 12,
    tools: [
      { name: "read", description: "读取指定资源内容", estimatedTokens: 180 },
      { name: "search", description: "按关键字检索条目", estimatedTokens: 210 },
    ],
    estimatedTokens: 390,
    instructionsTokens: 80,
    probedAt: NOW,
  };

  const buildMcpSnapshot = (): McpSnapshot => ({
    builtins: [...builtins],
    externals: [...externals],
    cliServers: [],
    scannedAgents: [],
    cachedProbes: {
      sololab_notes: mockProbe,
      sololab_memory: mockProbe,
      sololab_canvas: mockProbe,
      sololab_browser: mockProbe,
    },
  });

  const defaultSkill: SkillEntry = {
    id: "shadcn-ui",
    dirName: "shadcn-ui",
    name: "shadcn-ui",
    description: "shadcn/ui 组件规范、语义色变量与定制指南",
    dirPath: "/Users/hugo/.agents/skills/shadcn-ui",
    skillFilePath: "/Users/hugo/.agents/skills/shadcn-ui/SKILL.md",
    isSymlink: false,
    enabled: true,
    extraFileCount: 2,
    updatedAt: NOW,
    indexTokens: 140,
    fullTokens: 2400,
  };

  let skills: SkillEntry[] = [
    defaultSkill,
    {
      id: "react-best-practices",
      dirName: "react-best-practices",
      name: "react-best-practices",
      description: "React 19 渲染性能与组件拆分最佳实践",
      dirPath: "/Users/hugo/.agents/skills/react-best-practices",
      skillFilePath: "/Users/hugo/.agents/skills/react-best-practices/SKILL.md",
      isSymlink: false,
      enabled: true,
      extraFileCount: 0,
      updatedAt: NOW,
      indexTokens: 130,
      fullTokens: 3100,
    },
  ];

  // 8. 用量与语音、更新器
  let usageSettings: UsageSettings = { menuBarEnabled: true };
  let voiceSettings: VoiceSettings = {
    baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    asrModel: "paraformer-realtime-v2",
    polishEnabled: true,
    polishModel: "qwen-turbo",
    hasKey: true,
  };
  let updateState: UpdateState = {
    phase: "idle",
    currentVersion: "3.1.1-ui-lab",
  };
  const updaterListeners = new Set<(state: UpdateState) => void>();
  const emitUpdater = (next: UpdateState) => {
    updateState = next;
    for (const listener of updaterListeners) listener(updateState);
  };

  const quotaSnapshot: QuotaSnapshot = {
    planLabel: "Pro",
    fetchedAt: Date.now(),
    syncing: false,
    groups: [
      {
        name: "Gemini 4",
        buckets: [
          {
            id: "5h",
            name: "5 小时窗口",
            window: "5h",
            windowDurationMins: 300,
            remainingFraction: 0.78,
            resetTime: new Date(Date.now() + 3 * 3600_000).toISOString(),
          },
        ],
      },
    ],
  };

  let remoteSnapshot: RemoteControlSnapshot = {
    settings: {
      enabled: false,
      preventSleep: true,
      port: 17890,
      tunnelMode: "quick",
      namedTunnelHostname: "",
      hasNamedTunnelToken: false,
      apns: {
        mode: "disabled",
        environment: "sandbox",
        bundleId: "com.sololab.mobile",
        teamId: "",
        keyId: "",
        hasP8Key: false,
        relayUrl: "",
        hasRelayToken: false,
        notifyOnPermission: true,
        notifyOnTurnFinish: true,
        liveActivitiesEnabled: true,
      },
    },
    gatewayRunning: false,
    gatewayPort: null,
    sleepBlockingActive: false,
    cloudflared: {
      installed: true,
      resolvedPath: "/opt/homebrew/bin/cloudflared",
      version: "cloudflared version 2026.10.1",
    },
    tunnelState: "stopped",
    tunnelPublicUrl: null,
    tunnelLogs: [],
    devices: [
      {
        deviceId: "mock-iphone-1",
        name: "Hugo 的 iPhone",
        pairedAt: NOW,
        lastSeenAt: NOW,
        online: true,
        pushRegistered: true,
        liveActivityCapable: true,
      },
    ],
  };
  const remoteListeners = new Set<(event: RemoteControlEvent) => void>();
  const emitRemote = () => {
    const event: RemoteControlEvent = { kind: "changed", snapshot: remoteSnapshot };
    for (const listener of remoteListeners) listener(event);
  };

  return {
    ai: {
      async settings() {
        return aiSettings;
      },
      async saveSettings(input) {
        aiSettings = {
          ...aiSettings,
          notes: input.notes ?? aiSettings.notes,
          voice: input.voice ?? aiSettings.voice,
          screenshotTranslate: input.screenshotTranslate ?? aiSettings.screenshotTranslate,
        };
        return aiSettings;
      },
      async clearProviderKey(provider) {
        aiSettings = {
          ...aiSettings,
          providers: {
            ...aiSettings.providers,
            [provider]: { ...aiSettings.providers[provider], hasKey: false },
          },
        };
        return aiSettings;
      },
      async testConnection() {},
    },
    screenshot: {
      async settings() {
        return screenshotSettings;
      },
      async saveSettings(input) {
        screenshotSettings = { ...screenshotSettings, ...input };
        return screenshotSettings;
      },
      async permissionStatus() {
        return "granted";
      },
      async openPermissionSettings() {},
      async start() {
        return { ok: true };
      },
      async getSession(captureId, displayId) {
        return {
          captureId,
          displayId,
          logicalWidth: 1440,
          logicalHeight: 900,
          scaleFactor: 2,
          isCursorDisplay: true,
          imageBytes: new Uint8Array(),
          defaultTargetLanguage: "zh-CN",
          hasTranslateAiKey: true,
        };
      },
      async ready() {},
      async claimDisplay() {},
      async copyAndClose() {},
      async saveImage() {
        return { saved: false };
      },
      async cancel() {},
      async translate() {
        return { blocks: [], engine: "vision-ocr", targetLanguage: "zh-CN" };
      },
      async cancelTranslate() {},
      async openSettings() {},
      onSettingsChanged() {
        return () => {};
      },
    },
    notesAI: {
      async start(_id, _req, onEvent) {
        onEvent({ type: "end" });
      },
      async cancel() {},
      async settings() {
        return notesAISettings;
      },
      async saveSettings(input) {
        notesAISettings = {
          provider: input.provider,
          model: input.model,
          baseURL: input.baseURL,
          hasKey: Boolean(input.apiKey) || notesAISettings.hasKey,
        };
        return notesAISettings;
      },
      async testConnection() {},
    },
    terminal: {
      async start(id, cwd, _cols, _rows, onEvent) {
        terminalListeners.set(id, onEvent);
        window.setTimeout(() => {
          onEvent({
            type: "output",
            data: `\x1b[90m# UI Lab Mock Terminal (${cwd})\x1b[0m\r\n\x1b[32m➜\x1b[0m \x1b[36msololab\x1b[0m $ `,
          });
        }, 30);
      },
      async write(id, data) {
        const listener = terminalListeners.get(id);
        if (!listener) return;
        const text = typeof data === "string" ? data : new TextDecoder().decode(data);
        if (text === "\r") {
          listener({ type: "output", data: "\r\n\x1b[32m➜\x1b[0m \x1b[36msololab\x1b[0m $ " });
        } else {
          listener({ type: "output", data: text });
        }
      },
      async resize() {},
      async stop(id) {
        terminalListeners.delete(id);
      },
    },
    browser: {
      async open(_id, url, _rect, onEvent) {
        window.setTimeout(() => {
          onEvent({ type: "title", title: "UI Lab Preview" });
          onEvent({ type: "load", url, loading: false, canGoBack: false, canGoForward: false });
        }, 20);
      },
      async setBounds() {},
      async setVisible() {},
      async captureSnapshot() {
        return null;
      },
      async navigate() {},
      async go() {},
      async reload() {},
      async stop() {},
      async setZoom(_id, factor) {
        return factor;
      },
      async setEmulation(_id, input) {
        return {
          mode: input.width ? "emulated" : "responsive",
          width: input.width ?? null,
          height: input.height ?? null,
          scale: input.fitScale ?? 1,
          mobile: input.mobile ?? false,
          colorScheme: input.colorScheme ?? "auto",
          reducedMotion: input.reducedMotion ?? "no-preference",
        };
      },
      async toggleDevTools() {
        return false;
      },
      async pickElement() {
        return null;
      },
      async cancelPickElement() {},
      async captureForChat() {
        return {
          path: "/tmp/browser-capture.png",
          pageUrl: "http://localhost:5174",
          pageTitle: "UI Lab",
          width: 1280,
          height: 800,
        };
      },
      async close() {},
      async clearData() {},
      async portOpen(port) {
        return port === 5173 || port === 5174;
      },
      async openInChrome(url) {
        window.open(url, "_blank", "noopener,noreferrer");
      },
      onControl() {
        return () => {};
      },
    },
    pages: {
      async tree() {
        return buildPageTree(null);
      },
      async read(id) {
        const found = pages.get(id);
        if (!found) {
          return {
            id,
            parentId: null,
            title: "未命名笔记",
            createdAt: NOW,
            updatedAt: NOW,
            blocks: [],
          };
        }
        return found;
      },
      async create(input) {
        const id = `page-${Date.now()}`;
        const page: Page = {
          id,
          parentId: input.parentId ?? null,
          title: input.title ?? "",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          blocks: [],
        };
        pages.set(id, page);
        return page;
      },
      async save(id, blocks) {
        const existing = pages.get(id);
        const next: Page = existing
          ? { ...existing, blocks, updatedAt: new Date().toISOString() }
          : { id, parentId: null, title: "", createdAt: NOW, updatedAt: NOW, blocks };
        pages.set(id, next);
        return next;
      },
      async rename(id, title) {
        const existing = pages.get(id);
        const next: Page = existing
          ? { ...existing, title, updatedAt: new Date().toISOString() }
          : { id, parentId: null, title, createdAt: NOW, updatedAt: NOW, blocks: [] };
        pages.set(id, next);
        return next;
      },
      async setIcon(id, icon) {
        const existing = pages.get(id);
        const next: Page = existing
          ? { ...existing, icon, updatedAt: new Date().toISOString() }
          : { id, parentId: null, title: "", icon, createdAt: NOW, updatedAt: NOW, blocks: [] };
        pages.set(id, next);
        return next;
      },
      async move(id, parentId) {
        const existing = pages.get(id);
        if (existing) pages.set(id, { ...existing, parentId });
      },
      async remove(id) {
        const existing = pages.get(id);
        if (!existing) return;
        pages.delete(id);
        trashedPages = [
          {
            id: existing.id,
            title: existing.title,
            icon: existing.icon,
            deletedAt: new Date().toISOString(),
          },
          ...trashedPages,
        ];
      },
      async trash() {
        return [...trashedPages];
      },
      async restore(id) {
        const target = trashedPages.find((t) => t.id === id);
        trashedPages = trashedPages.filter((t) => t.id !== id);
        const restored: Page = {
          id,
          parentId: null,
          title: target?.title ?? "恢复的笔记",
          icon: target?.icon,
          createdAt: NOW,
          updatedAt: new Date().toISOString(),
          blocks: [],
        };
        pages.set(id, restored);
        return restored;
      },
      async purge(id) {
        trashedPages = trashedPages.filter((t) => t.id !== id);
      },
      async search(query) {
        const q = query.trim().toLowerCase();
        return Array.from(pages.values())
          .filter((p) => !q || p.title.toLowerCase().includes(q))
          .map((p) => ({
            id: p.id,
            title: p.title,
            icon: p.icon,
            snippet: "UI Lab 内存示例笔记内容",
          }));
      },
      async backlinks() {
        return [];
      },
      async saveAsset(_id, fileName) {
        return fileName;
      },
      async readAsset() {
        return new Uint8Array();
      },
      async readExportImage() {
        return { bytes: new Uint8Array(), type: "image/png" };
      },
      async exportFile() {
        return null;
      },
      onEvent() {
        return () => {};
      },
    },
    memories: {
      async list() {
        return [...memories];
      },
      async search(query) {
        const q = query.trim().toLowerCase();
        return memories.filter((m) => !q || m.content.toLowerCase().includes(q));
      },
      async create(input) {
        const item: MemoryItem = {
          id: `mem-${Date.now()}`,
          content: input.content,
          pinned: input.pinned ?? false,
          source: input.source ?? "user",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        memories = [item, ...memories];
        return item;
      },
      async update(id, input) {
        let updated: MemoryItem | undefined;
        memories = memories.map((m) => {
          if (m.id !== id) return m;
          updated = {
            ...m,
            ...(input.content !== undefined ? { content: input.content } : {}),
            ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
            updatedAt: new Date().toISOString(),
          };
          return updated;
        });
        return (
          updated ?? {
            id,
            content: input.content ?? "",
            pinned: input.pinned ?? false,
            source: "user",
            createdAt: NOW,
            updatedAt: NOW,
          }
        );
      },
      async remove(id) {
        memories = memories.filter((m) => m.id !== id);
      },
      async clear() {
        const count = memories.length;
        memories = [];
        return count;
      },
      async settings() {
        return memorySettings;
      },
      async saveSettings(input) {
        memorySettings = { ...memorySettings, ...input };
        return memorySettings;
      },
      onEvent() {
        return () => {};
      },
    },
    canvas: {
      async list() {
        return Array.from(canvases.values()).map(toCanvasSummary);
      },
      async read(id) {
        return canvases.get(id) ?? null;
      },
      async create(title) {
        const id = `canvas-${Date.now()}`;
        const doc: CanvasDocument = {
          id,
          title: title ?? "未命名画布",
          elementCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          elements: [],
          appState: {},
          files: {},
        };
        canvases.set(id, doc);
        return doc;
      },
      async save(id, input) {
        const existing = canvases.get(id);
        const doc: CanvasDocument = {
          id,
          title: existing?.title ?? "未命名画布",
          elementCount: Array.isArray(input.elements) ? input.elements.length : 0,
          createdAt: existing?.createdAt ?? NOW,
          updatedAt: new Date().toISOString(),
          elements: input.elements,
          appState: input.appState ?? {},
          files: input.files ?? {},
        };
        canvases.set(id, doc);
        return toCanvasSummary(doc);
      },
      async rename(id, title) {
        const existing = canvases.get(id);
        const doc: CanvasDocument = existing
          ? { ...existing, title, updatedAt: new Date().toISOString() }
          : {
              id,
              title,
              elementCount: 0,
              createdAt: NOW,
              updatedAt: NOW,
              elements: [],
              appState: {},
              files: {},
            };
        canvases.set(id, doc);
        return toCanvasSummary(doc);
      },
      async remove(id) {
        canvases.delete(id);
      },
      onEvent() {
        return () => {};
      },
    },
    usage: {
      async getQuota() {
        return quotaSnapshot;
      },
      async refreshQuota() {
        return quotaSnapshot;
      },
      async summary(range) {
        return {
          range,
          requests: 42,
          inputTokens: 184_000,
          outputTokens: 32_600,
          cachedReadTokens: 512_000,
          cachedWriteTokens: 28_000,
          thoughtTokens: 9_400,
          totalTokens: 756_600,
          cacheHitRate: 0.71,
          estimatedCostUsd: 1.84,
          savedByCacheUsd: 2.36,
          avgTtftMs: 620,
          avgTokensPerSec: 74,
          latestTtftMs: 540,
          latestTokensPerSec: 81,
          latestModelId: "gemini-4-neon",
          daily: [],
          byModel: [],
          byPreset: [],
          availablePresets: ["agy", "codex", "claude"],
          availableModels: ["gemini-4-neon", "gpt-5.3-codex"],
          activeTasks: [],
        };
      },
      async logs() {
        return [];
      },
      async pricing() {
        return [];
      },
      async settings() {
        return usageSettings;
      },
      async saveSettings(input) {
        usageSettings = { ...usageSettings, ...input };
        return usageSettings;
      },
      async openDetails() {},
      async resizeTray() {},
      onEvent() {
        return () => {};
      },
    },
    voice: {
      async settings() {
        return voiceSettings;
      },
      async saveSettings(input) {
        voiceSettings = {
          ...voiceSettings,
          baseURL: input.baseURL,
          polishEnabled: input.polishEnabled,
          hasKey: Boolean(input.apiKey) || voiceSettings.hasKey,
        };
        return voiceSettings;
      },
      async testConnection() {},
      async requestMicrophonePermission() {
        return true;
      },
      async startStream() {},
      async pushStreamAudio() {},
      async finishStream() {},
      async cancelStream() {},
    },
    app: {
      async showEmojiPanel() {},
      async openExternal(url) {
        window.open(url, "_blank", "noopener,noreferrer");
      },
      async setTheme() {},
      async setLocale() {},
      onNavigate() {
        return () => {};
      },
    },
    notifications: {
      async show() {
        return { shown: true };
      },
      async dismiss() {},
      async openSettings() {},
      onClick() {
        return () => {};
      },
    },
    updater: {
      async state() {
        return updateState;
      },
      async check() {
        emitUpdater({ phase: "checking", currentVersion: updateState.currentVersion });
        window.setTimeout(() => {
          emitUpdater({ phase: "not-available", currentVersion: updateState.currentVersion });
        }, 650);
        return updateState;
      },
      async quitAndInstall() {},
      onEvent(listener) {
        updaterListeners.add(listener);
        return () => {
          updaterListeners.delete(listener);
        };
      },
    },
    mcp: {
      async snapshot() {
        return buildMcpSnapshot();
      },
      async setBuiltinEnabled(id, enabled) {
        builtins = builtins.map((b) => (b.id === id ? { ...b, enabled, running: enabled } : b));
        return buildMcpSnapshot();
      },
      async restartBuiltin() {
        return buildMcpSnapshot();
      },
      async probeBuiltin() {
        return mockProbe;
      },
      async addExternal(input) {
        const id = `ext-${Date.now()}`;
        const server: ExternalMcpServer =
          input.transport === "stdio"
            ? {
                id,
                name: input.name,
                description: input.description,
                enabled: input.enabled ?? true,
                transport: "stdio",
                command: input.command,
                args: input.args ?? [],
                env: input.env ?? [],
                createdAt: NOW,
                updatedAt: NOW,
              }
            : {
                id,
                name: input.name,
                description: input.description,
                enabled: input.enabled ?? true,
                transport: input.transport,
                url: input.url,
                headers: input.headers ?? [],
                createdAt: NOW,
                updatedAt: NOW,
              };
        externals = [...externals, server];
        return server;
      },
      async updateExternal(id, input) {
        const existing = externals.find((e) => e.id === id);
        const server: ExternalMcpServer =
          input.transport === "stdio"
            ? {
                id,
                name: input.name,
                description: input.description,
                enabled: input.enabled ?? existing?.enabled ?? true,
                transport: "stdio",
                command: input.command,
                args: input.args ?? [],
                env: input.env ?? [],
                createdAt: existing?.createdAt ?? NOW,
                updatedAt: new Date().toISOString(),
              }
            : {
                id,
                name: input.name,
                description: input.description,
                enabled: input.enabled ?? existing?.enabled ?? true,
                transport: input.transport,
                url: input.url,
                headers: input.headers ?? [],
                createdAt: existing?.createdAt ?? NOW,
                updatedAt: new Date().toISOString(),
              };
        externals = externals.map((e) => (e.id === id ? server : e));
        return server;
      },
      async setExternalEnabled(id, enabled) {
        let target: ExternalMcpServer | undefined;
        externals = externals.map((e) => {
          if (e.id !== id) return e;
          target = { ...e, enabled };
          return target;
        });
        if (!target) throw new Error(`External MCP ${id} not found`);
        return target;
      },
      async removeExternal(id) {
        externals = externals.filter((e) => e.id !== id);
      },
      async importExternals() {
        return { added: [], skipped: [] };
      },
      async probeExternal() {
        return mockProbe;
      },
      async probeCli() {
        return mockProbe;
      },
      async probeInput() {
        return mockProbe;
      },
      async authorizeRemote() {
        return mockProbe;
      },
      async cancelAuthorize() {},
      async revokeRemoteAuth() {},
      onEvent() {
        return () => {};
      },
    },
    skills: {
      async snapshot() {
        return {
          globalDir: "/Users/hugo/.agents/skills",
          globalDirExists: true,
          skills: [...skills],
        };
      },
      async read(id): Promise<SkillDetail> {
        const entry = skills.find((s) => s.id === id) ?? defaultSkill;
        return {
          ...entry,
          rawContent: `---\nname: ${entry.name}\ndescription: ${entry.description}\n---\n\n# ${entry.name}\n\nUI Lab 示例 Skill 正文。`,
          body: `# ${entry.name}\n\nUI Lab 示例 Skill 正文。`,
          frontmatter: { name: entry.name, description: entry.description },
          extraFiles: [],
          extraFilesTruncated: false,
        };
      },
      async setEnabled(id, enabled) {
        skills = skills.map((s) => (s.id === id ? { ...s, enabled } : s));
        return {
          globalDir: "/Users/hugo/.agents/skills",
          globalDirExists: true,
          skills: [...skills],
        };
      },
      async create(input) {
        const entry: SkillEntry = {
          id: input.slug,
          dirName: input.slug,
          name: input.name || input.slug,
          description: input.description,
          dirPath: `/Users/hugo/.agents/skills/${input.slug}`,
          skillFilePath: `/Users/hugo/.agents/skills/${input.slug}/SKILL.md`,
          isSymlink: false,
          enabled: true,
          extraFileCount: 0,
          updatedAt: new Date().toISOString(),
        };
        skills = [entry, ...skills];
        return entry;
      },
      async pickImportSource() {
        return null;
      },
      async inspectImportSource() {
        return {
          valid: false,
          error: "UI Lab 浏览器模式下不支持选择本地文件系统目录",
        };
      },
      async importSkill() {
        return defaultSkill;
      },
      async remove(id) {
        skills = skills.filter((s) => s.id !== id);
      },
      onEvent() {
        return () => {};
      },
    },
    contextBudget: {
      async snapshot(projectPath): Promise<ContextBudgetSnapshot> {
        return {
          generatedAt: new Date().toISOString(),
          projectPath: projectPath ?? "/Users/hugo/Developer/sololab",
          referenceBudgetTokens: 20_000,
          rulesBudgetTokens: 10_000,
          extensionsBudgetTokens: 20_000,
          totalBudgetTokens: 30_000,
          totalEstimatedTokens: 4_870,
          rules: {
            totalTokens: 2_740,
            projectTokens: 2_320,
            globalTokens: 420,
            enabledCount: 2,
            items: [
              {
                id: "rule-memory",
                name: "SoloLab 常驻记忆",
                kind: "sololab-memory",
                sourceLabel: "SoloLab 记忆",
                enabled: true,
                summary: "每次功能点及时 commit；说明用中文大白话",
                chars: 980,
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
                summary: "项目架构、依赖规范与样式约定",
                chars: 6400,
                tokens: 2320,
              },
            ],
          },
          skills: {
            totalTokens: 570,
            budgetTokens: 18_440,
            overheadTokens: 300,
            untruncatedIndexTokens: 570,
            enabledFullTokens: 5_500,
            usedChars: 1_800,
            maxChars: 6_000,
            totalCount: skills.length,
            enabledCount: skills.filter((s) => s.enabled).length,
            includedCount: skills.filter((s) => s.enabled).length,
            truncatedCount: 0,
            items: skills.map((s) => ({
              id: s.id,
              name: s.name,
              dirName: s.dirName,
              description: s.description,
              skillFilePath: s.skillFilePath,
              enabled: s.enabled,
              included: s.enabled,
              truncated: false,
              deduplicated: false,
              isSymlink: s.isSymlink,
              extraFileCount: s.extraFileCount,
              indexTokens: s.indexTokens ?? 140,
              fullTokens: s.fullTokens ?? 2500,
            })),
          },
          mcp: {
            totalTokens: 1_560,
            enabledServerCount: builtins.filter((b) => b.enabled).length,
            probedEnabledServerCount: builtins.filter((b) => b.enabled).length,
            unprobedEnabledServerCount: 0,
            totalToolCount: 8,
            servers: builtins.map((b) => ({
              key: b.id,
              id: b.id,
              name: b.id,
              source: "builtin",
              builtinId: b.id,
              transport: "http",
              enabled: b.enabled,
              running: b.running,
              probed: true,
              toolCount: 2,
              tokens: 390,
              instructionsTokens: 80,
              tools: mockProbe.tools,
            })),
          },
        };
      },
    },
    remote: {
      async snapshot() {
        return remoteSnapshot;
      },
      async probeCloudflared() {
        return remoteSnapshot;
      },
      async saveSettings(input) {
        const enabled = input.enabled ?? remoteSnapshot.settings.enabled;
        const preventSleep = input.preventSleep ?? remoteSnapshot.settings.preventSleep;
        const tunnelMode = input.tunnelMode ?? remoteSnapshot.settings.tunnelMode;
        const port = input.port ?? remoteSnapshot.settings.port;
        const namedTunnelHostname =
          input.namedTunnelHostname ?? remoteSnapshot.settings.namedTunnelHostname;
        const hasNamedTunnelToken =
          input.namedTunnelToken !== undefined
            ? Boolean(input.namedTunnelToken.trim())
            : remoteSnapshot.settings.hasNamedTunnelToken;
        const prevApns = remoteSnapshot.settings.apns;
        const apns = input.apns
          ? {
              mode: input.apns.mode ?? prevApns.mode,
              environment: input.apns.environment ?? prevApns.environment,
              bundleId: input.apns.bundleId ?? prevApns.bundleId,
              teamId: input.apns.teamId ?? prevApns.teamId,
              keyId: input.apns.keyId ?? prevApns.keyId,
              hasP8Key:
                input.apns.p8Key !== undefined
                  ? Boolean(input.apns.p8Key.trim())
                  : prevApns.hasP8Key,
              relayUrl: input.apns.relayUrl ?? prevApns.relayUrl,
              hasRelayToken:
                input.apns.relayToken !== undefined
                  ? Boolean(input.apns.relayToken.trim())
                  : prevApns.hasRelayToken,
              notifyOnPermission: input.apns.notifyOnPermission ?? prevApns.notifyOnPermission,
              notifyOnTurnFinish: input.apns.notifyOnTurnFinish ?? prevApns.notifyOnTurnFinish,
              liveActivitiesEnabled:
                input.apns.liveActivitiesEnabled ?? prevApns.liveActivitiesEnabled,
            }
          : prevApns;
        remoteSnapshot = {
          ...remoteSnapshot,
          settings: {
            enabled,
            preventSleep,
            port,
            tunnelMode,
            namedTunnelHostname,
            hasNamedTunnelToken,
            apns,
          },
          gatewayRunning: enabled,
          gatewayPort: enabled ? port : null,
          sleepBlockingActive: enabled && preventSleep,
          tunnelState: enabled ? "running" : "stopped",
          tunnelPublicUrl: enabled
            ? tunnelMode === "named" && namedTunnelHostname
              ? namedTunnelHostname
              : "https://sololab-demo.trycloudflare.com"
            : null,
        };
        emitRemote();
        return remoteSnapshot;
      },
      async createPairingTicket() {
        const baseUrl = remoteSnapshot.tunnelPublicUrl ?? "http://127.0.0.1:17890";
        const expiresAt = new Date(Date.now() + 120_000).toISOString();
        return {
          pairingUri: `sololab://pair?v=1&url=${encodeURIComponent(baseUrl)}&secret=mock_secret_token_12345678&exp=${encodeURIComponent(expiresAt)}`,
          localPairingUri: `sololab://pair?v=1&url=${encodeURIComponent("http://127.0.0.1:17890")}&secret=mock_secret_token_12345678&exp=${encodeURIComponent(expiresAt)}`,
          qrSvg:
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fff"/><rect x="10" y="10" width="30" height="30" fill="#000"/><rect x="60" y="10" width="30" height="30" fill="#000"/><rect x="10" y="60" width="30" height="30" fill="#000"/><rect x="50" y="50" width="25" height="25" fill="#000"/></svg>',
          baseUrl,
          expiresAt,
        };
      },
      async revokeDevice(deviceId) {
        remoteSnapshot = {
          ...remoteSnapshot,
          devices: remoteSnapshot.devices.filter((d) => d.deviceId !== deviceId),
        };
        emitRemote();
        return remoteSnapshot;
      },
      async testPush() {
        return { sentCount: 1, failedCount: 0, errors: [] };
      },
      onEvent(listener) {
        remoteListeners.add(listener);
        return () => remoteListeners.delete(listener);
      },
    },
  };
}
