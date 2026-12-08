import type {
  BuiltinMcpId,
  ContextBudgetSnapshot,
  ExternalMcpServer,
  ExternalMcpServerInput,
  McpProbeResult,
  McpSnapshot,
  SkillCreateInput,
  SkillDetail,
  SkillEntry,
  SkillImportInput,
  SkillImportInspectResult,
  SkillsSnapshot,
} from "@sololab/desktop/api";
import { useNavigate } from "@tanstack/react-router";
import {
  Check,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileJson,
  KeyRound,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  Upload,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../components/ui/empty.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { findLocalMcp } from "../../lib/coding/local-mcps.ts";
import { externalMcpToShareJson } from "../../lib/coding/mcp-plugins.ts";
import { refreshAgentStatus } from "../../lib/coding/use-agent.tsx";
import { fileReveal } from "../../lib/desktop.ts";
import { type MessageKey, t, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { formatTokens } from "../../lib/usage-format.ts";
import { CodingContextBudgetSection } from "./coding-context-budget-section.tsx";
import { McpMentionIcon } from "./coding-mention-menu.tsx";
import {
  ExposeMcpDialog,
  ExternalMcpFormDialog,
  RemoveExternalMcpDialog,
} from "./coding-plugin-dialogs.tsx";
import {
  CreateSkillDialog,
  ImportSkillDialog,
  RemoveSkillDialog,
  SkillDetailDialog,
} from "./coding-skill-dialogs.tsx";
import {
  CodingSkillsSection,
  CodingSkillsToolbar,
  type SkillStatusFilter,
} from "./coding-skills-section.tsx";
import { type RowAction, RowMenuButton } from "./row-actions.tsx";

type PluginsTab = "mcp" | "skills" | "context";
type SectionFilter = "builtins" | "externals";

const BROWSER_PREVIEW_SNAPSHOT: McpSnapshot = {
  builtins: [
    {
      id: "sololab_notes",
      enabled: true,
      running: true,
      preferredPort: 47822,
      url: "http://127.0.0.1:47822/mcp",
    },
    {
      id: "sololab_memory",
      enabled: true,
      running: true,
      preferredPort: 47824,
      url: "http://127.0.0.1:47824/mcp",
    },
    {
      id: "sololab_canvas",
      enabled: true,
      running: true,
      preferredPort: 47826,
      url: "http://127.0.0.1:47826/mcp",
    },
    {
      id: "sololab_browser",
      enabled: true,
      running: true,
      preferredPort: 47828,
      url: "http://127.0.0.1:47828/mcp",
    },
  ],
  externals: [],
};

function buildBrowserPreviewSkillsSnapshot(): SkillsSnapshot {
  return {
    globalDir: "~/.agents/skills",
    globalDirExists: true,
    skills: [
      {
        id: "global:code-review",
        dirName: "code-review",
        name: "code-review",
        description: t("plugins.preview.skillDesc"),
        dirPath: "~/.agents/skills/code-review",
        skillFilePath: "~/.agents/skills/code-review/SKILL.md",
        isSymlink: false,
        enabled: true,
        extraFileCount: 1,
        updatedAt: "2026-12-05T00:00:00.000Z",
        indexTokens: 42,
        fullTokens: 680,
      },
    ],
  };
}

function buildBrowserPreviewContextBudget(): ContextBudgetSnapshot {
  return {
    generatedAt: "2026-12-06T00:00:00.000Z",
    projectPath: null,
    referenceBudgetTokens: 20_000,
    rulesBudgetTokens: 10_000,
    extensionsBudgetTokens: 20_000,
    totalBudgetTokens: 30_000,
    totalEstimatedTokens: 2_380,
    rules: {
      totalTokens: 540,
      projectTokens: 0,
      globalTokens: 540,
      enabledCount: 2,
      items: [
        {
          id: "sololab:memory",
          name: t("plugins.preview.memoryName"),
          kind: "sololab-memory",
          sourceLabel: t("plugins.preview.memorySource"),
          enabled: true,
          summary: t("plugins.preview.memorySummary"),
          chars: 420,
          maxChars: 4_000,
          maxTokens: 10_000,
          truncated: false,
          itemCount: 3,
          tokens: 240,
        },
        {
          id: "file:preview-agents",
          name: "AGENTS.md",
          kind: "global-rule",
          sourceLabel: t("plugins.preview.globalRuleSource"),
          enabled: true,
          path: "~/.agents/AGENTS.md",
          summary: t("plugins.preview.globalRuleSummary"),
          chars: 610,
          tokens: 300,
        },
      ],
    },
    skills: {
      totalTokens: 180,
      budgetTokens: 18_340,
      overheadTokens: 138,
      untruncatedIndexTokens: 42,
      enabledFullTokens: 680,
      usedChars: 240,
      maxChars: 6_000,
      totalCount: 1,
      enabledCount: 1,
      includedCount: 1,
      truncatedCount: 0,
      items: [
        {
          id: "global:code-review",
          name: "code-review",
          dirName: "code-review",
          description: t("plugins.preview.skillDesc"),
          skillFilePath: "~/.agents/skills/code-review/SKILL.md",
          enabled: true,
          included: true,
          truncated: false,
          deduplicated: false,
          isSymlink: false,
          extraFileCount: 1,
          indexTokens: 42,
          fullTokens: 680,
        },
      ],
    },
    mcp: {
      totalTokens: 1_660,
      enabledServerCount: 4,
      probedEnabledServerCount: 4,
      unprobedEnabledServerCount: 0,
      totalToolCount: 18,
      servers: [
        {
          key: "sololab_notes",
          id: "sololab_notes",
          name: t("plugins.mcp.builtin.notes.label"),
          source: "builtin",
          builtinId: "sololab_notes",
          transport: "http",
          enabled: true,
          running: true,
          probed: true,
          toolCount: 10,
          tokens: 720,
          instructionsTokens: 120,
          tools: [
            {
              name: "notes_list",
              description: t("plugins.preview.toolNotesList"),
              estimatedTokens: 64,
            },
            {
              name: "notes_read",
              description: t("plugins.preview.toolNotesRead"),
              estimatedTokens: 82,
            },
          ],
        },
      ],
    },
  };
}

const BUILTIN_DISPLAY_DESCRIPTION_KEYS: Record<BuiltinMcpId, MessageKey> = {
  sololab_notes: "plugins.mcp.builtin.notes.longDesc",
  sololab_memory: "plugins.mcp.builtin.memory.longDesc",
  sololab_canvas: "plugins.mcp.builtin.canvas.longDesc",
  sololab_browser: "plugins.mcp.builtin.browser.longDesc",
};

function parsePort(url: string | null): number | null {
  if (!url) return null;
  try {
    const port = Number(new URL(url).port);
    return Number.isFinite(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

function transportBadgeLabel(transport: ExternalMcpServer["transport"]): string {
  if (transport === "stdio") return "stdio";
  if (transport === "sse") return "SSE";
  return "HTTP";
}

function formatExternalCommandSummary(server: ExternalMcpServer): string {
  if (server.transport === "stdio") {
    return [server.command, ...server.args].join(" ");
  }
  return server.url;
}

export type CodingPluginsViewProps = {
  initialTab?: PluginsTab;
  tabRequest?: { tab: PluginsTab; nonce: number };
  snapshot?: McpSnapshot;
  loading?: boolean;
  error?: string;
  initialProbes?: Record<string, McpProbeResult>;
  probingIds?: ReadonlySet<string>;
  authorizingExternalIds?: ReadonlySet<string>;
  busyBuiltinIds?: ReadonlySet<BuiltinMcpId>;
  busyExternalIds?: ReadonlySet<string>;
  onRefresh?: () => void;
  onToggleBuiltin?: (id: BuiltinMcpId, enabled: boolean) => void;
  onRestartBuiltin?: (id: BuiltinMcpId) => void;
  onProbeBuiltin?: (id: BuiltinMcpId) => void;
  onToggleExternal?: (id: string, enabled: boolean) => void;
  onProbeExternal?: (id: string) => void;
  onAuthorizeExternal?: (server: ExternalMcpServer) => void;
  onRevokeExternalAuth?: (server: ExternalMcpServer) => void;
  onSaveExternal?: (input: ExternalMcpServerInput, editingId?: string) => Promise<void>;
  onImportExternals?: (
    inputs: ExternalMcpServerInput[],
  ) => Promise<{ addedCount: number; skippedCount: number }>;
  onRemoveExternal?: (server: ExternalMcpServer) => void;
  skillsSnapshot?: SkillsSnapshot;
  skillsLoading?: boolean;
  skillsError?: string;
  busySkillIds?: ReadonlySet<string>;
  onRefreshSkills?: () => void;
  onToggleSkill?: (skill: SkillEntry, enabled: boolean) => void;
  onToggleSkillById?: (id: string, enabled: boolean) => void;
  findSkillById?: (id: string) => SkillEntry | undefined;
  onReadSkillDetail?: (id: string) => Promise<SkillDetail>;
  onRevealSkillPath?: (targetPath: string) => void;
  onCreateSkill?: (input: SkillCreateInput) => Promise<void>;
  onPickSkillImportSource?: () => Promise<string | null>;
  onInspectSkillImportSource?: (sourcePath: string) => Promise<SkillImportInspectResult>;
  onImportSkill?: (input: SkillImportInput) => Promise<void>;
  onRemoveSkill?: (skill: SkillEntry) => void;
  contextBudgetSnapshot?: ContextBudgetSnapshot;
  contextBudgetLoading?: boolean;
  contextBudgetError?: string;
  probingAllMcps?: boolean;
  onRefreshContextBudget?: () => void;
  onProbeAllEnabledMcps?: () => void;
  onOpenMemorySettings?: () => void;
  onClearProject?: () => void;
};

/**
 * Coding 工作台的独立「插件」页面：
 * 1. MCP 标签页：暴露 SoloLab 4 个内置本机 HTTP MCP 给其他 AI 应用，并连接外部 MCP；
 * 2. Skills 标签页：管理 `~/.agents/skills/` 全局技能，跨所有项目与 ACP Agent 共用；
 * 3. 上下文占用标签页：直观统计规则、常驻记忆、Skills 索引与 MCP 工具占用的估算 Token。
 */
export function CodingPluginsPage({
  projectPath,
  tabRequest,
  onClearProject,
}: {
  projectPath?: string;
  tabRequest?: { tab: PluginsTab; nonce: number };
  onClearProject?: () => void;
} = {}) {
  const { t: translate } = useT();
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState<McpSnapshot | undefined>(() =>
    isDesktop ? undefined : BROWSER_PREVIEW_SNAPSHOT,
  );
  const [loading, setLoading] = useState(isDesktop);
  const [error, setError] = useState("");
  const [probes, setProbes] = useState<Record<string, McpProbeResult>>({});
  const [probingIds, setProbingIds] = useState<Set<string>>(() => new Set());
  const [authorizingExternalIds, setAuthorizingExternalIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [busyBuiltinIds, setBusyBuiltinIds] = useState<Set<BuiltinMcpId>>(() => new Set());
  const [busyExternalIds, setBusyExternalIds] = useState<Set<string>>(() => new Set());
  const autoProbedBuiltins = useRef(false);

  const [skillsSnapshot, setSkillsSnapshot] = useState<SkillsSnapshot | undefined>(() =>
    isDesktop ? undefined : buildBrowserPreviewSkillsSnapshot(),
  );
  const [skillsLoading, setSkillsLoading] = useState(isDesktop);
  const [skillsError, setSkillsError] = useState("");
  const [busySkillIds, setBusySkillIds] = useState<Set<string>>(() => new Set());
  const [contextBudgetSnapshot, setContextBudgetSnapshot] = useState<
    ContextBudgetSnapshot | undefined
  >(() => (isDesktop ? undefined : buildBrowserPreviewContextBudget()));
  const [contextBudgetLoading, setContextBudgetLoading] = useState(isDesktop);
  const [contextBudgetError, setContextBudgetError] = useState("");
  const [probingAllMcps, setProbingAllMcps] = useState(false);

  const reloadContextBudget = useCallback(async () => {
    if (!isDesktop) return;
    try {
      const next = await desktop().contextBudget.snapshot(projectPath);
      setContextBudgetSnapshot(next);
      setContextBudgetError("");
    } catch (reason) {
      setContextBudgetError(
        reason instanceof Error ? reason.message : translate("plugins.page.errBudget"),
      );
    } finally {
      setContextBudgetLoading(false);
    }
  }, [projectPath, translate]);

  const probeBuiltin = useCallback(
    async (id: BuiltinMcpId) => {
      if (!isDesktop) return;
      setProbingIds((prev) => new Set(prev).add(id));
      try {
        const result = await desktop().mcp.probeBuiltin(id);
        setProbes((prev) => ({ ...prev, [id]: result }));
        if (result.ok) {
          void reloadContextBudget();
        }
      } catch (reason) {
        setProbes((prev) => ({
          ...prev,
          [id]: {
            ok: false,
            latencyMs: 0,
            tools: [],
            error: reason instanceof Error ? reason.message : translate("plugins.page.errProbe"),
          },
        }));
      } finally {
        setProbingIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [reloadContextBudget, translate],
  );

  const probeExternal = useCallback(
    async (id: string) => {
      if (!isDesktop) return;
      const key = `ext:${id}`;
      setProbingIds((prev) => new Set(prev).add(key));
      try {
        const result = await desktop().mcp.probeExternal(id);
        setProbes((prev) => ({ ...prev, [key]: result }));
        if (result.ok) {
          void reloadContextBudget();
        }
      } catch (reason) {
        setProbes((prev) => ({
          ...prev,
          [key]: {
            ok: false,
            latencyMs: 0,
            tools: [],
            error:
              reason instanceof Error ? reason.message : translate("plugins.page.errTestConnect"),
          },
        }));
      } finally {
        setProbingIds((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [reloadContextBudget, translate],
  );

  const reload = useCallback(
    async ({ probeBuiltins = false }: { probeBuiltins?: boolean } = {}) => {
      if (!isDesktop) return;
      try {
        const next = await desktop().mcp.snapshot();
        setSnapshot(next);
        if (next.cachedProbes) {
          const cachedProbes = next.cachedProbes;
          setProbes((prev) => {
            const merged = { ...prev };
            for (const [key, cached] of Object.entries(cachedProbes)) {
              if (!merged[key]) {
                merged[key] = cached;
              }
            }
            return merged;
          });
        }
        setError("");
        if (probeBuiltins) {
          void Promise.all(
            next.builtins.filter((item) => item.running).map((item) => probeBuiltin(item.id)),
          );
        }
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : translate("plugins.page.errLoadMcp"));
      } finally {
        setLoading(false);
      }
    },
    [probeBuiltin, translate],
  );

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void reload({ probeBuiltins: !autoProbedBuiltins.current }).finally(() => {
      if (active) autoProbedBuiltins.current = true;
    });
    const unsubscribe = desktop().mcp.onEvent(() => {
      void reload();
      void reloadContextBudget();
      void refreshAgentStatus().catch(() => {});
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [reload, reloadContextBudget]);

  const reloadSkills = useCallback(async () => {
    if (!isDesktop) return;
    try {
      const next = await desktop().skills.snapshot();
      setSkillsSnapshot(next);
      setSkillsError("");
    } catch (reason) {
      setSkillsError(
        reason instanceof Error ? reason.message : translate("plugins.page.errLoadSkills"),
      );
    } finally {
      setSkillsLoading(false);
    }
  }, [translate]);

  useEffect(() => {
    if (!isDesktop) return;
    void reloadSkills();
    const unsubscribe = desktop().skills.onEvent(() => {
      void reloadSkills();
      void reloadContextBudget();
    });
    return unsubscribe;
  }, [reloadSkills, reloadContextBudget]);

  useEffect(() => {
    if (!isDesktop) return;
    void reloadContextBudget();
    const unsubscribe = desktop().memories.onEvent(() => {
      void reloadContextBudget();
    });
    return unsubscribe;
  }, [reloadContextBudget]);

  const handleToggleBuiltin = async (id: BuiltinMcpId, enabled: boolean) => {
    if (!isDesktop) return;
    setBusyBuiltinIds((prev) => new Set(prev).add(id));
    try {
      const next = await desktop().mcp.setBuiltinEnabled(id, enabled);
      setSnapshot(next);
      if (enabled) {
        void probeBuiltin(id);
      } else {
        setProbes((prev) => {
          const copy = { ...prev };
          delete copy[id];
          return copy;
        });
      }
      await reloadContextBudget();
      await refreshAgentStatus().catch(() => {});
    } catch (reason) {
      toast.error(
        reason instanceof Error ? reason.message : translate("plugins.page.errToggleBuiltin"),
      );
    } finally {
      setBusyBuiltinIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleRestartBuiltin = async (id: BuiltinMcpId) => {
    if (!isDesktop) return;
    setBusyBuiltinIds((prev) => new Set(prev).add(id));
    try {
      const next = await desktop().mcp.restartBuiltin(id);
      setSnapshot(next);
      void probeBuiltin(id);
      await refreshAgentStatus().catch(() => {});
    } catch (reason) {
      toast.error(
        reason instanceof Error ? reason.message : translate("plugins.page.errRestartBuiltin"),
      );
    } finally {
      setBusyBuiltinIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleToggleExternal = async (id: string, enabled: boolean) => {
    if (!isDesktop) return;
    setBusyExternalIds((prev) => new Set(prev).add(id));
    try {
      await desktop().mcp.setExternalEnabled(id, enabled);
      await reload();
      await reloadContextBudget();
      await refreshAgentStatus().catch(() => {});
    } catch (reason) {
      toast.error(
        reason instanceof Error ? reason.message : translate("plugins.page.errToggleExternal"),
      );
    } finally {
      setBusyExternalIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleSaveExternal = async (input: ExternalMcpServerInput, editingId?: string) => {
    if (!isDesktop) return;
    const saved = editingId
      ? await desktop().mcp.updateExternal(editingId, input)
      : await desktop().mcp.addExternal(input);
    if (editingId) {
      // 清掉前端旧缓存，若连接参数未变，随后 reload 会从后端 cachedProbes 自动回填。
      setProbes((prev) => {
        const copy = { ...prev };
        delete copy[`ext:${editingId}`];
        return copy;
      });
    }
    await reload();
    await reloadContextBudget();
    await refreshAgentStatus().catch(() => {});
    toast.success(
      editingId
        ? translate("plugins.page.toastUpdated", { name: saved.name })
        : translate("plugins.page.toastAdded", { name: saved.name }),
    );
  };

  const handleImportExternals = async (inputs: ExternalMcpServerInput[]) => {
    if (!isDesktop) return { addedCount: 0, skippedCount: 0 };
    const result = await desktop().mcp.importExternals(inputs);
    await reload();
    await reloadContextBudget();
    await refreshAgentStatus().catch(() => {});
    if (result.added.length > 0) {
      toast.success(
        result.skipped.length > 0
          ? translate("plugins.page.toastImportedWithSkip", {
              count: result.added.length,
              skipped: result.skipped.length,
            })
          : translate("plugins.page.toastImported", { count: result.added.length }),
      );
    } else if (result.skipped.length > 0) {
      toast.info(translate("plugins.page.toastImportNone", { skipped: result.skipped.length }));
    }
    return { addedCount: result.added.length, skippedCount: result.skipped.length };
  };

  const handleRemoveExternal = async (server: ExternalMcpServer) => {
    if (!isDesktop) return;
    setBusyExternalIds((prev) => new Set(prev).add(server.id));
    try {
      await desktop().mcp.removeExternal(server.id);
      setProbes((prev) => {
        const copy = { ...prev };
        delete copy[`ext:${server.id}`];
        return copy;
      });
      await reload();
      await reloadContextBudget();
      await refreshAgentStatus().catch(() => {});
      toast.success(translate("plugins.page.toastDeleted", { name: server.name }));
    } catch (reason) {
      toast.error(
        reason instanceof Error ? reason.message : translate("plugins.page.errRemoveExternal"),
      );
    } finally {
      setBusyExternalIds((prev) => {
        const next = new Set(prev);
        next.delete(server.id);
        return next;
      });
    }
  };

  const handleAuthorizeExternal = async (server: ExternalMcpServer) => {
    if (!isDesktop || server.transport === "stdio") return;
    const key = `ext:${server.id}`;
    setAuthorizingExternalIds((prev) => new Set(prev).add(server.id));
    try {
      const result = await desktop().mcp.authorizeRemote({
        transport: server.transport,
        url: server.url,
        headers: server.headers,
      });
      setProbes((prev) => ({ ...prev, [key]: result }));
      await reload();
      await refreshAgentStatus().catch(() => {});
      if (result.ok) {
        toast.success(
          translate("plugins.page.toastAuthorized", {
            name: server.name,
            count: result.tools.length,
          }),
        );
      } else {
        toast.error(
          result.error || translate("plugins.page.errConnectName", { name: server.name }),
        );
      }
    } catch (reason) {
      toast.error(
        reason instanceof Error
          ? reason.message
          : translate("plugins.page.errAuthorizeName", { name: server.name }),
      );
    } finally {
      setAuthorizingExternalIds((prev) => {
        const next = new Set(prev);
        next.delete(server.id);
        return next;
      });
    }
  };

  const handleRevokeExternalAuth = async (server: ExternalMcpServer) => {
    if (!isDesktop || server.transport === "stdio") return;
    const key = `ext:${server.id}`;
    setBusyExternalIds((prev) => new Set(prev).add(server.id));
    try {
      await desktop().mcp.revokeRemoteAuth(server.url);
      setProbes((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      await reload();
      await reloadContextBudget();
      await refreshAgentStatus().catch(() => {});
      toast.success(translate("plugins.page.toastRevokedAuth", { name: server.name }));
    } catch (reason) {
      toast.error(
        reason instanceof Error ? reason.message : translate("plugins.page.errRevokeAuth"),
      );
    } finally {
      setBusyExternalIds((prev) => {
        const next = new Set(prev);
        next.delete(server.id);
        return next;
      });
    }
  };

  const handleToggleSkill = async (skill: SkillEntry, enabled: boolean) => {
    if (!isDesktop) return;
    setBusySkillIds((prev) => new Set(prev).add(skill.id));
    try {
      const next = await desktop().skills.setEnabled(skill.id, enabled);
      setSkillsSnapshot(next);
      void reloadContextBudget();
    } catch (reason) {
      toast.error(
        reason instanceof Error ? reason.message : translate("plugins.page.errToggleSkill"),
      );
    } finally {
      setBusySkillIds((prev) => {
        const next = new Set(prev);
        next.delete(skill.id);
        return next;
      });
    }
  };

  const handleRevealSkillPath = (targetPath: string) => {
    if (!isDesktop) return;
    void fileReveal(targetPath).catch((reason) => {
      toast.error(
        reason instanceof Error ? reason.message : translate("plugins.page.errRevealFinder"),
      );
    });
  };

  const handleCreateSkill = async (input: SkillCreateInput) => {
    if (!isDesktop) return;
    const created = await desktop().skills.create(input);
    await reloadSkills();
    toast.success(translate("plugins.page.toastCreatedSkill", { name: created.name }));
  };

  const handleImportSkill = async (input: SkillImportInput) => {
    if (!isDesktop) return;
    const imported = await desktop().skills.importSkill(input);
    await reloadSkills();
    toast.success(translate("plugins.page.toastImportedSkill", { name: imported.name }));
  };

  const handleRemoveSkill = async (skill: SkillEntry) => {
    if (!isDesktop) return;
    setBusySkillIds((prev) => new Set(prev).add(skill.id));
    try {
      await desktop().skills.remove(skill.id);
      await reloadSkills();
      toast.success(
        skill.isSymlink
          ? translate("plugins.page.toastRemovedSymlink", { name: skill.name })
          : translate("plugins.page.toastDeletedSkill", { name: skill.name }),
      );
    } catch (reason) {
      toast.error(
        reason instanceof Error ? reason.message : translate("plugins.page.errRemoveSkill"),
      );
    } finally {
      setBusySkillIds((prev) => {
        const next = new Set(prev);
        next.delete(skill.id);
        return next;
      });
    }
  };

  const handleProbeAllEnabledMcps = useCallback(async () => {
    if (!isDesktop || probingAllMcps) return;
    setProbingAllMcps(true);
    try {
      const snap = snapshot ?? (await desktop().mcp.snapshot());
      const runningBuiltins = snap.builtins.filter((item) => item.running).map((item) => item.id);
      const enabledExternals = snap.externals.filter((item) => item.enabled).map((item) => item.id);

      await Promise.allSettled(runningBuiltins.map((id) => probeBuiltin(id)));

      // 外部 MCP 可能拉起本地 stdio 进程，限制最大并发 3 个避免瞬间并发过高。
      const queue = [...enabledExternals];
      const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
        while (queue.length > 0) {
          const id = queue.shift();
          if (id) await probeExternal(id);
        }
      });
      await Promise.allSettled(workers);

      await reloadContextBudget();
      const testedCount = runningBuiltins.length + enabledExternals.length;
      if (testedCount > 0) {
        toast.success(translate("plugins.page.toastProbedAll", { count: testedCount }));
      } else {
        toast.info(translate("plugins.page.toastNoEnabledMcp"));
      }
    } finally {
      setProbingAllMcps(false);
    }
  }, [probeBuiltin, probeExternal, probingAllMcps, reloadContextBudget, snapshot, translate]);

  const handleToggleSkillById = (id: string, enabled: boolean) => {
    const target = skillsSnapshot?.skills.find((item) => item.id === id);
    if (target) {
      void handleToggleSkill(target, enabled);
    }
  };

  const handleOpenSkillDetailById = (id: string) => {
    return skillsSnapshot?.skills.find((item) => item.id === id);
  };

  return (
    <CodingPluginsView
      snapshot={snapshot}
      loading={loading}
      error={error}
      initialProbes={probes}
      probingIds={probingIds}
      authorizingExternalIds={authorizingExternalIds}
      busyBuiltinIds={busyBuiltinIds}
      busyExternalIds={busyExternalIds}
      onRefresh={() => void reload({ probeBuiltins: true })}
      onToggleBuiltin={(id, enabled) => void handleToggleBuiltin(id, enabled)}
      onRestartBuiltin={(id) => void handleRestartBuiltin(id)}
      onProbeBuiltin={(id) => void probeBuiltin(id)}
      onToggleExternal={(id, enabled) => void handleToggleExternal(id, enabled)}
      onProbeExternal={(id) => void probeExternal(id)}
      onAuthorizeExternal={(server) => void handleAuthorizeExternal(server)}
      onRevokeExternalAuth={(server) => void handleRevokeExternalAuth(server)}
      onSaveExternal={handleSaveExternal}
      onImportExternals={handleImportExternals}
      onRemoveExternal={(server) => void handleRemoveExternal(server)}
      skillsSnapshot={skillsSnapshot}
      skillsLoading={skillsLoading}
      skillsError={skillsError}
      busySkillIds={busySkillIds}
      onRefreshSkills={() => void reloadSkills()}
      onToggleSkill={(skill, enabled) => void handleToggleSkill(skill, enabled)}
      onToggleSkillById={handleToggleSkillById}
      findSkillById={handleOpenSkillDetailById}
      onReadSkillDetail={(id) => desktop().skills.read(id)}
      onRevealSkillPath={handleRevealSkillPath}
      onCreateSkill={handleCreateSkill}
      onPickSkillImportSource={() => desktop().skills.pickImportSource()}
      onInspectSkillImportSource={(sourcePath) => desktop().skills.inspectImportSource(sourcePath)}
      onImportSkill={handleImportSkill}
      onRemoveSkill={(skill) => void handleRemoveSkill(skill)}
      contextBudgetSnapshot={contextBudgetSnapshot}
      contextBudgetLoading={contextBudgetLoading}
      contextBudgetError={contextBudgetError}
      probingAllMcps={probingAllMcps}
      tabRequest={tabRequest}
      onRefreshContextBudget={() => void reloadContextBudget()}
      onProbeAllEnabledMcps={() => void handleProbeAllEnabledMcps()}
      onOpenMemorySettings={() => {
        void navigate({ to: "/settings/memory", state: { settingsReturnTo: "/" } });
      }}
      onClearProject={onClearProject}
    />
  );
}

/** 纯展示与交互视图（便于 Storybook 复用与测试各种状态）。 */
export function CodingPluginsView({
  initialTab = "mcp",
  tabRequest,
  snapshot,
  loading = false,
  error = "",
  initialProbes = {},
  probingIds = new Set<string>(),
  authorizingExternalIds = new Set<string>(),
  busyBuiltinIds = new Set<BuiltinMcpId>(),
  busyExternalIds = new Set<string>(),
  onRefresh,
  onToggleBuiltin,
  onRestartBuiltin,
  onProbeBuiltin,
  onToggleExternal,
  onProbeExternal,
  onAuthorizeExternal,
  onRevokeExternalAuth,
  onSaveExternal,
  onImportExternals,
  onRemoveExternal,
  skillsSnapshot,
  skillsLoading = false,
  skillsError = "",
  busySkillIds = new Set<string>(),
  onRefreshSkills,
  onToggleSkill,
  onToggleSkillById,
  findSkillById,
  onReadSkillDetail,
  onRevealSkillPath,
  onCreateSkill,
  onPickSkillImportSource,
  onInspectSkillImportSource,
  onImportSkill,
  onRemoveSkill,
  contextBudgetSnapshot,
  contextBudgetLoading = false,
  contextBudgetError = "",
  probingAllMcps = false,
  onRefreshContextBudget,
  onProbeAllEnabledMcps,
  onOpenMemorySettings,
  onClearProject,
}: CodingPluginsViewProps) {
  const { t: translate } = useT();
  const [tab, setTab] = useState<PluginsTab>(tabRequest?.tab ?? initialTab);

  useEffect(() => {
    if (tabRequest) {
      setTab(tabRequest.tab);
    }
  }, [tabRequest]);
  const [section, setSection] = useState<SectionFilter>("builtins");
  const [keyword, setKeyword] = useState("");
  const [skillStatusFilter, setSkillStatusFilter] = useState<SkillStatusFilter>("all");
  const [skillsKeyword, setSkillsKeyword] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exposeState, setExposeState] = useState<{
    open: boolean;
    initialSelectedIds?: BuiltinMcpId[];
  }>({ open: false });
  const [formState, setFormState] = useState<{
    open: boolean;
    mode: "form" | "import";
    editing?: ExternalMcpServer;
  }>({ open: false, mode: "form" });
  const [removeTarget, setRemoveTarget] = useState<ExternalMcpServer | undefined>();
  const [detailState, setDetailState] = useState<{
    open: boolean;
    loading: boolean;
    detail?: SkillDetail;
    error: string;
  }>({ open: false, loading: false, error: "" });
  const [createSkillOpen, setCreateSkillOpen] = useState(false);
  const [importSkillOpen, setImportSkillOpen] = useState(false);
  const [removeSkillTarget, setRemoveSkillTarget] = useState<SkillEntry | undefined>();

  const copyText = (key: string, value: string, successLabel?: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopiedKey(key);
        if (successLabel) toast.success(successLabel);
        setTimeout(() => {
          setCopiedKey((current) => (current === key ? null : current));
        }, 1500);
      })
      .catch(() => {});
  };

  const openSkillDetail = async (skill: SkillEntry) => {
    if (!onReadSkillDetail) return;
    setDetailState({ open: true, loading: true, error: "" });
    try {
      const detail = await onReadSkillDetail(skill.id);
      setDetailState({ open: true, loading: false, detail, error: "" });
    } catch (reason) {
      setDetailState({
        open: true,
        loading: false,
        error: reason instanceof Error ? reason.message : translate("plugins.page.errReadSkill"),
      });
    }
  };

  const openSkillDetailById = async (id: string) => {
    if (!onReadSkillDetail) return;
    const found = findSkillById?.(id) ?? skillsSnapshot?.skills.find((item) => item.id === id);
    if (found) {
      await openSkillDetail(found);
      return;
    }
    setDetailState({ open: true, loading: true, error: "" });
    try {
      const detail = await onReadSkillDetail(id);
      setDetailState({ open: true, loading: false, detail, error: "" });
    } catch (reason) {
      setDetailState({
        open: true,
        loading: false,
        error: reason instanceof Error ? reason.message : translate("plugins.page.errReadSkill"),
      });
    }
  };

  const handleToggleSkillId = (id: string, enabled: boolean) => {
    if (onToggleSkillById) {
      onToggleSkillById(id, enabled);
      return;
    }
    const found = findSkillById?.(id) ?? skillsSnapshot?.skills.find((item) => item.id === id);
    if (found) onToggleSkill?.(found, enabled);
  };

  const builtins = snapshot?.builtins ?? [];
  const externals = snapshot?.externals ?? [];
  const runningBuiltinCount = builtins.filter((item) => item.running).length;
  const enabledExternalCount = externals.filter((item) => item.enabled).length;
  const skillsList = skillsSnapshot?.skills ?? [];
  const enabledSkillCount = skillsList.filter((item) => item.enabled).length;
  const disabledSkillCount = skillsList.length - enabledSkillCount;
  const canMutateMcp = isDesktop || Boolean(onSaveExternal || onImportExternals);
  const canMutateSkills = isDesktop || Boolean(onCreateSkill || onImportSkill || onToggleSkill);
  const normalizedQuery = keyword.trim().toLowerCase();

  const filteredBuiltins = useMemo(() => {
    if (!normalizedQuery) return builtins;
    return builtins.filter((item) => {
      const descriptor = findLocalMcp(item.id);
      const longDescKey = BUILTIN_DISPLAY_DESCRIPTION_KEYS[item.id];
      const text = [
        item.id,
        descriptor?.label ?? "",
        longDescKey ? translate(longDescKey) : "",
        item.url ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return text.includes(normalizedQuery);
    });
  }, [builtins, normalizedQuery, translate]);

  const filteredExternals = useMemo(() => {
    if (!normalizedQuery) return externals;
    return externals.filter((item) => {
      const text = [
        item.name,
        item.description ?? "",
        item.transport,
        formatExternalCommandSummary(item),
      ]
        .join(" ")
        .toLowerCase();
      return text.includes(normalizedQuery);
    });
  }, [externals, normalizedQuery]);

  const existingExternalNames = useMemo(() => externals.map((item) => item.name), [externals]);
  const showBuiltins = section === "builtins";
  const showExternals = section === "externals";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <header className="shrink-0 border-b border-border px-6 py-4">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="m-0 text-xl font-semibold">{translate("plugins.page.title")}</h1>
                <Tabs
                  value={tab}
                  onValueChange={(value) => {
                    if (value === "mcp" || value === "skills" || value === "context") {
                      setTab(value);
                    }
                  }}
                >
                  <TabsList aria-label={translate("plugins.page.tabsAria")}>
                    <TabsTrigger value="mcp">MCP</TabsTrigger>
                    <TabsTrigger value="skills">Skills</TabsTrigger>
                    <TabsTrigger value="context">
                      {translate("plugins.page.tabContext")}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                {tab === "mcp" && !loading && snapshot && (
                  <Badge variant="secondary" className="font-normal">
                    {translate("plugins.page.mcpBadge", {
                      running: runningBuiltinCount,
                      total: builtins.length,
                      enabled: enabledExternalCount,
                    })}
                  </Badge>
                )}
                {tab === "skills" && !skillsLoading && skillsSnapshot && (
                  <Badge variant="secondary" className="font-normal">
                    {translate("plugins.page.skillsBadge", {
                      enabled: enabledSkillCount,
                      total: skillsList.length,
                    })}
                  </Badge>
                )}
                {tab === "context" &&
                  !contextBudgetLoading &&
                  contextBudgetSnapshot &&
                  (() => {
                    const rulesBudget = contextBudgetSnapshot.rulesBudgetTokens || 10_000;
                    const extBudget = contextBudgetSnapshot.extensionsBudgetTokens || 20_000;
                    const totalBudget = contextBudgetSnapshot.totalBudgetTokens || 30_000;
                    const rulesRatio = contextBudgetSnapshot.rules.totalTokens / rulesBudget;
                    const extRatio =
                      (contextBudgetSnapshot.skills.totalTokens +
                        contextBudgetSnapshot.mcp.totalTokens) /
                      extBudget;
                    const totalRatio = contextBudgetSnapshot.totalEstimatedTokens / totalBudget;
                    const isOver = totalRatio >= 1 || rulesRatio >= 1 || extRatio >= 1;
                    const isHigh =
                      !isOver &&
                      (totalRatio >= 0.8 ||
                        rulesRatio >= 0.85 ||
                        extRatio >= 0.85 ||
                        contextBudgetSnapshot.skills.truncatedCount > 0);
                    return (
                      <Badge
                        variant={isOver || isHigh ? "outline" : "secondary"}
                        className={`font-mono font-normal ${
                          isOver
                            ? "border-destructive/50 bg-destructive/10 text-destructive"
                            : isHigh
                              ? "border-amber-600/50 bg-amber-500/10 text-amber-700 dark:border-amber-400/50 dark:text-amber-300"
                              : ""
                        }`}
                      >
                        ~{formatTokens(contextBudgetSnapshot.totalEstimatedTokens)} /{" "}
                        {formatTokens(totalBudget)} tokens
                      </Badge>
                    );
                  })()}
              </div>
              <p className="m-0 text-sm text-muted-foreground">
                {tab === "mcp"
                  ? translate("plugins.page.descMcp")
                  : tab === "skills"
                    ? translate("plugins.page.descSkills")
                    : translate("plugins.page.descContext")}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {tab === "mcp" ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={builtins.length === 0}
                    onClick={() => setExposeState({ open: true })}
                  >
                    <Share2 aria-hidden="true" /> {translate("plugins.page.exposeAction")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canMutateMcp}
                    onClick={() => setFormState({ open: true, mode: "form" })}
                  >
                    <Plus aria-hidden="true" /> {translate("plugins.page.addMcp")}
                  </Button>
                  {onRefresh && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={translate("plugins.page.refreshMcpAria")}
                      title={translate("plugins.page.refreshMcpTitle")}
                      onClick={onRefresh}
                    >
                      <RefreshCw aria-hidden="true" />
                    </Button>
                  )}
                </>
              ) : tab === "skills" ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canMutateSkills}
                    onClick={() => setImportSkillOpen(true)}
                  >
                    <Upload aria-hidden="true" /> {translate("plugins.page.importFolder")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canMutateSkills}
                    onClick={() => setCreateSkillOpen(true)}
                  >
                    <Plus aria-hidden="true" /> {translate("plugins.page.newSkill")}
                  </Button>
                  {onRefreshSkills && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={translate("plugins.page.refreshSkillsAria")}
                      title={translate("plugins.page.refreshSkillsTitle")}
                      onClick={onRefreshSkills}
                    >
                      <RefreshCw aria-hidden="true" />
                    </Button>
                  )}
                </>
              ) : (
                <>
                  {onProbeAllEnabledMcps && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={probingAllMcps}
                      onClick={onProbeAllEnabledMcps}
                    >
                      {probingAllMcps ? (
                        <Spinner aria-hidden="true" />
                      ) : (
                        <Wrench aria-hidden="true" />
                      )}
                      {translate("plugins.page.probeAllEnabled")}
                    </Button>
                  )}
                  {onRefreshContextBudget && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={translate("plugins.page.refreshBudgetAria")}
                      title={translate("plugins.page.refreshBudgetTitle")}
                      onClick={onRefreshContextBudget}
                    >
                      <RefreshCw aria-hidden="true" />
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>

          {tab === "mcp" ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <ToggleGroup
                type="single"
                variant="outline"
                aria-label={translate("plugins.page.filterAria")}
                value={section}
                onValueChange={(value) => {
                  if (value) setSection(value as SectionFilter);
                }}
              >
                <ToggleGroupItem value="builtins">
                  {translate("plugins.page.filterBuiltins", { count: builtins.length })}
                </ToggleGroupItem>
                <ToggleGroupItem value="externals">
                  {translate("plugins.page.filterExternals", { count: externals.length })}
                </ToggleGroupItem>
              </ToggleGroup>

              <div className="relative ml-auto min-w-52 flex-1 sm:max-w-72">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  aria-label={translate("plugins.page.searchMcpAria")}
                  placeholder={translate("plugins.page.searchMcpPlaceholder")}
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  className="h-8 pl-8 text-sm"
                />
              </div>
            </div>
          ) : tab === "skills" ? (
            <CodingSkillsToolbar
              globalDir={skillsSnapshot?.globalDir}
              globalDirExists={Boolean(skillsSnapshot?.globalDirExists)}
              statusFilter={skillStatusFilter}
              onStatusFilterChange={setSkillStatusFilter}
              totalCount={skillsList.length}
              enabledCount={enabledSkillCount}
              disabledCount={disabledSkillCount}
              keyword={skillsKeyword}
              onKeywordChange={setSkillsKeyword}
              onRevealDir={onRevealSkillPath}
            />
          ) : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-6">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
          {!isDesktop && !onSaveExternal && !onCreateSkill && (
            <p className="m-0 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              {translate("plugins.page.browserPreviewNotice")}
            </p>
          )}

          {tab === "context" ? (
            <CodingContextBudgetSection
              snapshot={contextBudgetSnapshot}
              loading={contextBudgetLoading}
              error={contextBudgetError}
              probingAllMcps={probingAllMcps}
              probingIds={probingIds}
              busyBuiltinIds={busyBuiltinIds}
              busyExternalIds={busyExternalIds}
              busySkillIds={busySkillIds}
              onRefresh={onRefreshContextBudget}
              onProbeAllEnabledMcps={onProbeAllEnabledMcps}
              onProbeBuiltin={onProbeBuiltin}
              onProbeExternal={onProbeExternal}
              onToggleBuiltin={onToggleBuiltin}
              onToggleExternal={onToggleExternal}
              onToggleSkill={onToggleSkill || onToggleSkillById ? handleToggleSkillId : undefined}
              onOpenSkillDetail={
                onReadSkillDetail ? (id) => void openSkillDetailById(id) : undefined
              }
              onRevealPath={onRevealSkillPath}
              onOpenMemorySettings={onOpenMemorySettings}
              onClearProject={onClearProject}
            />
          ) : tab === "skills" ? (
            <CodingSkillsSection
              snapshot={skillsSnapshot}
              loading={skillsLoading}
              error={skillsError}
              statusFilter={skillStatusFilter}
              keyword={skillsKeyword}
              busyIds={busySkillIds}
              canMutate={canMutateSkills}
              onToggleEnabled={onToggleSkill}
              onOpenDetail={(skill) => void openSkillDetail(skill)}
              onRevealPath={onRevealSkillPath}
              onCopyCommand={(skill) => {
                copyText(
                  `skill-cmd-${skill.id}`,
                  `/${skill.name}`,
                  translate("plugins.page.copiedCommand", { name: skill.name }),
                );
              }}
              onCopyPath={(skill) => {
                copyText(
                  `skill-path-${skill.id}`,
                  skill.dirPath,
                  translate("plugins.page.copiedPath"),
                );
              }}
              onRemove={(skill) => setRemoveSkillTarget(skill)}
              onOpenCreate={() => setCreateSkillOpen(true)}
              onOpenImport={() => setImportSkillOpen(true)}
            />
          ) : (
            <>
              {error && (
                <p role="alert" className="m-0 text-sm text-destructive">
                  {error}
                </p>
              )}

              {loading ? (
                <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Spinner aria-hidden="true" /> {translate("plugins.page.loadingMcp")}
                </p>
              ) : (
                <>
                  {showBuiltins && (
                    <section
                      aria-label={translate("plugins.page.builtinsAria")}
                      className="flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-col gap-0.5">
                          <h2 className="m-0 text-base font-medium">
                            {translate("plugins.page.builtinsHeading")}
                          </h2>
                          <p className="m-0 text-xs text-muted-foreground">
                            {translate("plugins.page.builtinsSubheading")}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={builtins.length === 0}
                          onClick={() => setExposeState({ open: true })}
                        >
                          <Code2 aria-hidden="true" /> {translate("plugins.page.generateAllConfig")}
                        </Button>
                      </div>

                      {filteredBuiltins.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          {translate("plugins.page.noMatchingBuiltins")}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                          {filteredBuiltins.map((item) => {
                            const descriptor = findLocalMcp(item.id);
                            const label = descriptor?.label ?? item.id;
                            const probe = initialProbes[item.id];
                            const probing = probingIds.has(item.id);
                            const busy = busyBuiltinIds.has(item.id);
                            const actualPort = parsePort(item.url);
                            const fallbackPortUsed =
                              item.running &&
                              actualPort !== null &&
                              item.preferredPort > 0 &&
                              actualPort !== item.preferredPort;

                            return (
                              <Card
                                key={item.id}
                                className={`gap-0 py-0 ring-0 transition-colors ${
                                  item.running
                                    ? "border-foreground/15 bg-muted/60"
                                    : "border-border bg-muted/25"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <McpMentionIcon server={item.id} />
                                    <span className="truncate text-sm font-medium">{label}</span>
                                    <Badge
                                      variant="outline"
                                      className="shrink-0 px-1.5 py-0 font-mono text-[11px]"
                                    >
                                      {item.id}
                                    </Badge>
                                  </div>
                                  <Switch
                                    aria-label={translate("plugins.page.enableBuiltinAria", {
                                      label,
                                    })}
                                    checked={item.enabled}
                                    disabled={busy || !onToggleBuiltin}
                                    onCheckedChange={(checked) =>
                                      onToggleBuiltin?.(item.id, checked)
                                    }
                                  />
                                </div>

                                <CardContent className="flex flex-col gap-3 px-4 py-3">
                                  <p className="m-0 text-xs text-muted-foreground">
                                    {BUILTIN_DISPLAY_DESCRIPTION_KEYS[item.id]
                                      ? translate(BUILTIN_DISPLAY_DESCRIPTION_KEYS[item.id])
                                      : descriptor?.description}
                                  </p>

                                  <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span
                                      aria-hidden="true"
                                      className={`size-2 rounded-full ${
                                        item.running
                                          ? "bg-emerald-600 dark:bg-emerald-400"
                                          : item.error
                                            ? "bg-destructive"
                                            : "bg-muted-foreground/50"
                                      }`}
                                    />
                                    <span
                                      className={
                                        item.running
                                          ? "font-medium text-emerald-600 dark:text-emerald-400"
                                          : item.error
                                            ? "font-medium text-destructive"
                                            : "text-muted-foreground"
                                      }
                                    >
                                      {item.running
                                        ? translate("plugins.page.statusRunningHttp")
                                        : item.error
                                          ? translate("plugins.page.statusStartFailed")
                                          : translate("common.disabled")}
                                    </span>
                                    {fallbackPortUsed && (
                                      <Badge
                                        variant="outline"
                                        className="border-amber-600/50 px-1.5 py-0 text-[10px] text-amber-600 dark:border-amber-400/50 dark:text-amber-400"
                                      >
                                        {translate("plugins.page.fallbackPortBadge", {
                                          preferred: item.preferredPort,
                                          actual: actualPort,
                                        })}
                                      </Badge>
                                    )}
                                    {!item.running && item.error && onRestartBuiltin && (
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={() => onRestartBuiltin(item.id)}
                                      >
                                        {translate("plugins.page.retryStart")}
                                      </Button>
                                    )}
                                  </div>

                                  {item.error && !item.running && (
                                    <p className="m-0 text-xs text-destructive">{item.error}</p>
                                  )}

                                  <div className="flex items-center gap-1.5 rounded-md border border-border bg-background/70 px-2.5 py-1.5">
                                    <code
                                      data-selectable
                                      className="min-w-0 flex-1 truncate font-mono text-xs text-foreground"
                                    >
                                      {item.url ??
                                        translate("plugins.page.notRunningUrl", {
                                          port: item.preferredPort,
                                        })}
                                    </code>
                                    <Button
                                      type="button"
                                      size="icon-xs"
                                      variant="ghost"
                                      aria-label={translate("plugins.page.copyMcpUrlAria", {
                                        label,
                                      })}
                                      title={translate("plugins.page.copyMcpUrlTitle")}
                                      disabled={!item.url}
                                      onClick={() =>
                                        item.url &&
                                        copyText(
                                          `url-${item.id}`,
                                          item.url,
                                          translate("plugins.page.copiedAddress"),
                                        )
                                      }
                                    >
                                      {copiedKey === `url-${item.id}` ? <Check /> : <Copy />}
                                    </Button>
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="ghost"
                                      disabled={!item.url}
                                      onClick={() =>
                                        setExposeState({
                                          open: true,
                                          initialSelectedIds: [item.id],
                                        })
                                      }
                                    >
                                      {translate("plugins.page.exposeConfigBtn")}
                                    </Button>
                                  </div>

                                  <ToolListSection
                                    probe={probe}
                                    probing={probing}
                                    canProbe={item.running && Boolean(onProbeBuiltin)}
                                    onProbe={() => onProbeBuiltin?.(item.id)}
                                  />
                                </CardContent>
                              </Card>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  )}

                  {showExternals && (
                    <section
                      aria-label={translate("plugins.page.externalsHeading")}
                      className="flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-col gap-0.5">
                          <h2 className="m-0 text-base font-medium">
                            {translate("plugins.page.externalsHeading")}
                          </h2>
                          <p className="m-0 text-xs text-muted-foreground">
                            {translate("plugins.page.externalsSubheading")}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!isDesktop && !onImportExternals}
                            onClick={() => setFormState({ open: true, mode: "import" })}
                          >
                            <FileJson aria-hidden="true" /> {translate("plugins.page.importJson")}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!isDesktop && !onSaveExternal}
                            onClick={() => setFormState({ open: true, mode: "form" })}
                          >
                            <Plus aria-hidden="true" /> {translate("plugins.page.addMcp")}
                          </Button>
                        </div>
                      </div>

                      {externals.length === 0 ? (
                        <Card className="border-dashed border-border bg-muted/20 py-0 ring-0">
                          <CardContent className="p-0">
                            <Empty className="py-10">
                              <EmptyHeader>
                                <EmptyMedia variant="icon">
                                  <Plug aria-hidden="true" />
                                </EmptyMedia>
                                <EmptyTitle>
                                  {translate("plugins.page.emptyExternalsTitle")}
                                </EmptyTitle>
                                <EmptyDescription>
                                  {translate("plugins.page.emptyExternalsDesc")}
                                </EmptyDescription>
                              </EmptyHeader>
                              <EmptyContent className="flex-row justify-center">
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={!isDesktop && !onSaveExternal}
                                  onClick={() => setFormState({ open: true, mode: "form" })}
                                >
                                  <Plus aria-hidden="true" />{" "}
                                  {translate("plugins.page.addExternalMcp")}
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={!isDesktop && !onImportExternals}
                                  onClick={() => setFormState({ open: true, mode: "import" })}
                                >
                                  <FileJson aria-hidden="true" />{" "}
                                  {translate("plugins.page.importJson")}
                                </Button>
                              </EmptyContent>
                            </Empty>
                          </CardContent>
                        </Card>
                      ) : filteredExternals.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          {translate("plugins.page.noMatchingExternals")}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                          {filteredExternals.map((server) => {
                            const probeKey = `ext:${server.id}`;
                            const probe = initialProbes[probeKey];
                            const probing = probingIds.has(probeKey);
                            const authorizing = authorizingExternalIds.has(server.id);
                            const busy = busyExternalIds.has(server.id);
                            const isRemote = server.transport !== "stdio";
                            const isOAuthAuthorized = isRemote && Boolean(server.oauth?.authorized);
                            const summary = formatExternalCommandSummary(server);
                            const extraCount =
                              server.transport === "stdio"
                                ? server.env.length
                                : server.headers.length;
                            const extraLabel =
                              server.transport === "stdio"
                                ? translate("plugins.page.envCount", { count: extraCount })
                                : translate("plugins.page.headerCount", { count: extraCount });

                            const actions: RowAction[] = [
                              ...(onProbeExternal
                                ? [
                                    {
                                      key: "probe",
                                      label: translate("plugins.page.actionProbe"),
                                      icon: Wrench,
                                      onSelect: () => onProbeExternal(server.id),
                                    },
                                  ]
                                : []),
                              ...(isRemote && onAuthorizeExternal
                                ? [
                                    {
                                      key: "authorize",
                                      label: isOAuthAuthorized
                                        ? translate("plugins.page.actionReauthorize")
                                        : translate("plugins.page.actionAuthorize"),
                                      icon: ExternalLink,
                                      onSelect: () => onAuthorizeExternal(server),
                                    },
                                  ]
                                : []),
                              ...(isOAuthAuthorized && onRevokeExternalAuth
                                ? [
                                    {
                                      key: "revoke-auth",
                                      label: translate("plugins.page.actionRevokeAuth"),
                                      icon: KeyRound,
                                      onSelect: () => onRevokeExternalAuth(server),
                                    },
                                  ]
                                : []),
                              ...(onSaveExternal
                                ? [
                                    {
                                      key: "edit",
                                      label: translate("plugins.page.actionEdit"),
                                      icon: Pencil,
                                      onSelect: () =>
                                        setFormState({ open: true, mode: "form", editing: server }),
                                    },
                                  ]
                                : []),
                              {
                                key: "copy-json",
                                label: translate("plugins.page.actionCopyJson"),
                                icon: Copy,
                                onSelect: () =>
                                  copyText(
                                    `ext-json-${server.id}`,
                                    externalMcpToShareJson(server),
                                    translate("plugins.page.copiedJson"),
                                  ),
                              },
                              ...(onRemoveExternal
                                ? [
                                    {
                                      key: "remove",
                                      label: translate("common.delete"),
                                      icon: Trash2,
                                      destructive: true,
                                      separatorBefore: true,
                                      onSelect: () => setRemoveTarget(server),
                                    },
                                  ]
                                : []),
                            ];

                            return (
                              <Card
                                key={server.id}
                                className={`gap-0 py-0 ring-0 transition-colors ${
                                  server.enabled
                                    ? "border-foreground/15 bg-muted/60"
                                    : "border-border bg-muted/25"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <Plug
                                      aria-hidden="true"
                                      className="size-4 shrink-0 text-muted-foreground"
                                    />
                                    <span className="truncate text-sm font-medium">
                                      {server.name}
                                    </span>
                                    <Badge
                                      variant="outline"
                                      className="shrink-0 px-1.5 py-0 text-[10px]"
                                    >
                                      {transportBadgeLabel(server.transport)}
                                    </Badge>
                                    {isOAuthAuthorized && (
                                      <Badge
                                        variant="secondary"
                                        className="shrink-0 px-1.5 py-0 text-[10px] text-emerald-700 dark:text-emerald-300"
                                      >
                                        {translate("plugins.page.badgeAuthorized")}
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <Switch
                                      aria-label={translate("plugins.page.enableExternalAria", {
                                        name: server.name,
                                      })}
                                      checked={server.enabled}
                                      disabled={busy || !onToggleExternal}
                                      onCheckedChange={(checked) =>
                                        onToggleExternal?.(server.id, checked)
                                      }
                                    />
                                    <RowMenuButton
                                      actions={actions}
                                      label={translate("plugins.page.itemActionsAria", {
                                        name: server.name,
                                      })}
                                    />
                                  </div>
                                </div>

                                <CardContent className="flex flex-col gap-3 px-4 py-3">
                                  {server.description && (
                                    <p className="m-0 text-xs text-muted-foreground">
                                      {server.description}
                                    </p>
                                  )}

                                  <div className="flex items-center gap-2 text-xs">
                                    <span
                                      aria-hidden="true"
                                      className={`size-2 rounded-full ${
                                        server.enabled
                                          ? "bg-emerald-600 dark:bg-emerald-400"
                                          : "bg-muted-foreground/50"
                                      }`}
                                    />
                                    <span
                                      className={
                                        server.enabled
                                          ? "font-medium text-emerald-600 dark:text-emerald-400"
                                          : "text-muted-foreground"
                                      }
                                    >
                                      {server.enabled
                                        ? translate("plugins.page.externalEnabledStatus")
                                        : translate("common.disabled")}
                                    </span>
                                    {extraCount > 0 && (
                                      <span className="ml-auto text-muted-foreground">
                                        {extraLabel}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1.5 rounded-md border border-border bg-background/70 px-2.5 py-1.5">
                                    <code
                                      data-selectable
                                      title={summary}
                                      className="min-w-0 flex-1 truncate font-mono text-xs text-foreground"
                                    >
                                      {summary}
                                    </code>
                                    <Button
                                      type="button"
                                      size="icon-xs"
                                      variant="ghost"
                                      aria-label={translate("plugins.page.copyCmdOrUrlAria", {
                                        name: server.name,
                                      })}
                                      title={translate("common.copy")}
                                      onClick={() =>
                                        copyText(
                                          `ext-cmd-${server.id}`,
                                          summary,
                                          translate("common.copied"),
                                        )
                                      }
                                    >
                                      {copiedKey === `ext-cmd-${server.id}` ? <Check /> : <Copy />}
                                    </Button>
                                  </div>

                                  <ToolListSection
                                    probe={probe}
                                    probing={probing}
                                    authorizing={authorizing}
                                    canProbe={Boolean(onProbeExternal)}
                                    onProbe={() => onProbeExternal?.(server.id)}
                                    onAuthorize={
                                      isRemote && onAuthorizeExternal
                                        ? () => onAuthorizeExternal(server)
                                        : undefined
                                    }
                                    idleLabel={translate("plugins.page.idleProbeExternal")}
                                  />
                                </CardContent>
                              </Card>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>

      <ExposeMcpDialog
        open={exposeState.open}
        onOpenChange={(open) => setExposeState((prev) => ({ ...prev, open }))}
        builtins={builtins}
        initialSelectedIds={exposeState.initialSelectedIds}
      />

      <ExternalMcpFormDialog
        open={formState.open}
        onOpenChange={(open) => setFormState((prev) => ({ ...prev, open }))}
        editing={formState.editing}
        initialMode={formState.mode}
        existingNames={existingExternalNames}
        onSave={async (input, editingId) => {
          if (onSaveExternal) {
            await onSaveExternal(input, editingId);
            setSection("externals");
          }
        }}
        onImport={async (inputs) => {
          if (onImportExternals) {
            const result = await onImportExternals(inputs);
            setSection("externals");
            return result;
          }
          return { addedCount: 0, skippedCount: 0 };
        }}
      />

      <RemoveExternalMcpDialog
        target={removeTarget}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(undefined);
        }}
        onConfirm={(server) => {
          setRemoveTarget(undefined);
          onRemoveExternal?.(server);
        }}
      />

      <SkillDetailDialog
        open={detailState.open}
        onOpenChange={(open) => setDetailState((prev) => ({ ...prev, open }))}
        detail={detailState.detail}
        loading={detailState.loading}
        error={detailState.error}
        onRevealPath={onRevealSkillPath}
      />

      <CreateSkillDialog
        open={createSkillOpen}
        onOpenChange={setCreateSkillOpen}
        onCreate={async (input) => {
          if (onCreateSkill) {
            await onCreateSkill(input);
          }
        }}
      />

      <ImportSkillDialog
        open={importSkillOpen}
        onOpenChange={setImportSkillOpen}
        onPickSource={onPickSkillImportSource}
        onInspectSource={onInspectSkillImportSource}
        onImport={async (input) => {
          if (onImportSkill) {
            await onImportSkill(input);
          }
        }}
      />

      <RemoveSkillDialog
        target={removeSkillTarget}
        onOpenChange={(open) => {
          if (!open) setRemoveSkillTarget(undefined);
        }}
        onConfirm={(skill) => {
          setRemoveSkillTarget(undefined);
          onRemoveSkill?.(skill);
        }}
      />
    </div>
  );
}

function ToolListSection({
  probe,
  probing,
  authorizing = false,
  canProbe,
  onProbe,
  onAuthorize,
  idleLabel,
}: {
  probe?: McpProbeResult;
  probing: boolean;
  authorizing?: boolean;
  canProbe: boolean;
  onProbe: () => void;
  onAuthorize?: () => void;
  idleLabel?: string;
}) {
  const { t: translate } = useT();
  const [open, setOpen] = useState(false);
  const resolvedIdleLabel = idleLabel ?? translate("plugins.page.idleProbeDefault");

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2 text-xs">
        <CollapsibleTrigger
          disabled={!probe?.ok || probe.tools.length === 0}
          className="group/tools flex min-w-0 items-center gap-1 text-left text-muted-foreground enabled:cursor-pointer enabled:hover:text-foreground disabled:cursor-default"
        >
          {probe?.ok && probe.tools.length > 0 && (
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 shrink-0 transition-transform group-data-[state=open]/tools:rotate-90"
            />
          )}
          <span className="truncate">
            {authorizing
              ? translate("plugins.page.waitingAuth")
              : probing
                ? translate("plugins.page.probingTools")
                : probe
                  ? probe.ok
                    ? [
                        translate("plugins.page.toolCountSummary", { count: probe.tools.length }),
                        probe.estimatedTokens !== undefined
                          ? `~${formatTokens(probe.estimatedTokens)} tokens`
                          : undefined,
                        `${probe.latencyMs}ms`,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : probe.authRequired
                      ? translate("plugins.page.authRequired")
                      : translate("plugins.page.connectFailed", {
                          error: probe.error ?? translate("plugins.page.unknownError"),
                        })
                  : resolvedIdleLabel}
          </span>
        </CollapsibleTrigger>

        <div className="flex shrink-0 items-center gap-1">
          {!probing && !authorizing && probe && !probe.ok && probe.authRequired && onAuthorize && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={onAuthorize}
              className="shrink-0"
            >
              <ExternalLink aria-hidden="true" className="size-3" />
              {translate("plugins.page.goAuthorize")}
            </Button>
          )}
          {canProbe && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={probing || authorizing}
              onClick={onProbe}
              className="shrink-0"
            >
              {probing || authorizing ? (
                <Spinner aria-hidden="true" className="size-3" />
              ) : (
                translate("plugins.page.actionProbe")
              )}
            </Button>
          )}
        </div>
      </div>

      {probe?.ok && probe.tools.length > 0 && (
        <CollapsibleContent className="pt-2">
          <ul className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto rounded-md border border-border bg-background/70 p-2.5">
            {probe.tools.map((tool) => {
              const tooltip = [
                tool.title && tool.title !== tool.name ? tool.title : undefined,
                tool.description?.trim() || undefined,
                tool.estimatedTokens !== undefined
                  ? translate("plugins.page.approxTokensParen", { tokens: tool.estimatedTokens })
                  : undefined,
              ]
                .filter(Boolean)
                .join("\n");
              return (
                <li key={tool.name} className="max-w-full">
                  <Badge
                    variant="secondary"
                    data-selectable
                    title={tooltip || tool.name}
                    className="h-auto max-w-full rounded-md px-2 py-0.5 font-mono text-[11px] font-normal text-foreground"
                  >
                    <span className="truncate">{tool.name}</span>
                  </Badge>
                </li>
              );
            })}
          </ul>
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}
