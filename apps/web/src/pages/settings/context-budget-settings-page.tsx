import type { BuiltinMcpId, ContextBudgetSnapshot, SkillDetail } from "@sololab/desktop/api";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { RefreshCw, Wrench } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { refreshAgentStatus } from "../../lib/coding/use-agent.tsx";
import { fileReveal } from "../../lib/desktop.ts";
import { t as translateStatic, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { formatTokens } from "../../lib/usage-format.ts";
import { CodingContextBudgetSection } from "../coding/coding-context-budget-section.tsx";
import { SkillDetailDialog } from "../coding/coding-skill-dialogs.tsx";
import { useHasSettingsHeaderSlot, useSettingsHeaderAction } from "./settings-layout.tsx";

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
          name: translateStatic("plugins.preview.memoryName"),
          kind: "sololab-memory",
          sourceLabel: translateStatic("plugins.preview.memorySource"),
          enabled: true,
          summary: translateStatic("plugins.preview.memorySummary"),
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
          sourceLabel: translateStatic("plugins.preview.globalRuleSource"),
          enabled: true,
          path: "~/.agents/AGENTS.md",
          summary: translateStatic("plugins.preview.globalRuleSummary"),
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
          description: translateStatic("plugins.preview.skillDesc"),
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
          name: translateStatic("plugins.mcp.builtin.notes.label"),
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
              description: translateStatic("plugins.preview.toolNotesList"),
              estimatedTokens: 64,
            },
            {
              name: "notes_read",
              description: translateStatic("plugins.preview.toolNotesRead"),
              estimatedTokens: 82,
            },
          ],
        },
      ],
    },
  };
}

export type ContextBudgetSettingsViewProps = {
  snapshot?: ContextBudgetSnapshot;
  loading?: boolean;
  error?: string;
  probingAllMcps?: boolean;
  probingIds?: ReadonlySet<string>;
  busyBuiltinIds?: ReadonlySet<BuiltinMcpId>;
  busyExternalIds?: ReadonlySet<string>;
  busySkillIds?: ReadonlySet<string>;
  onRefresh?: () => void;
  onProbeAllEnabledMcps?: () => void;
  onProbeBuiltin?: (id: BuiltinMcpId) => void;
  onProbeExternal?: (id: string) => void;
  onProbeCli?: (id: string) => void;
  onToggleBuiltin?: (id: BuiltinMcpId, enabled: boolean) => void;
  onToggleExternal?: (id: string, enabled: boolean) => void;
  onToggleSkill?: (id: string, enabled: boolean) => void;
  onReadSkillDetail?: (id: string) => Promise<SkillDetail>;
  onRevealPath?: (targetPath: string) => void;
  onOpenMemorySettings?: () => void;
  onClearProject?: () => void;
};

/**
 * 设置页 · 上下文占用：
 * 独立可视化 30K 预算（10K 规则与常驻记忆 + 20K Skills 与 MCP 共享上限），
 * 同时支持从 Coding 工作台携带 `contextProjectPath` 跳进来查看单项目叠加占用。
 */
export function ContextBudgetSettingsPage() {
  const { t } = useT();
  const navigate = useNavigate();
  const routeProjectPath = useLocation({
    select: (location) => location.state.contextProjectPath,
  });
  const [projectPath, setProjectPath] = useState<string | undefined>(routeProjectPath);

  useEffect(() => {
    if (routeProjectPath !== undefined) {
      setProjectPath(routeProjectPath);
    }
  }, [routeProjectPath]);

  const [snapshot, setSnapshot] = useState<ContextBudgetSnapshot | undefined>(() =>
    isDesktop ? undefined : buildBrowserPreviewContextBudget(),
  );
  const [loading, setLoading] = useState(isDesktop);
  const [error, setError] = useState("");
  const [probingIds, setProbingIds] = useState<Set<string>>(() => new Set());
  const [probingAllMcps, setProbingAllMcps] = useState(false);
  const [busyBuiltinIds, setBusyBuiltinIds] = useState<Set<BuiltinMcpId>>(() => new Set());
  const [busyExternalIds, setBusyExternalIds] = useState<Set<string>>(() => new Set());
  const [busySkillIds, setBusySkillIds] = useState<Set<string>>(() => new Set());

  const reload = useCallback(async () => {
    if (!isDesktop) return;
    try {
      const next = await desktop().contextBudget.snapshot(projectPath);
      setSnapshot(next);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("plugins.page.errBudget"));
    } finally {
      setLoading(false);
    }
  }, [projectPath, t]);

  useEffect(() => {
    if (!isDesktop) return;
    void reload();
    const offMcp = desktop().mcp.onEvent(() => {
      void reload();
    });
    const offSkills = desktop().skills.onEvent(() => {
      void reload();
    });
    const offMemories = desktop().memories.onEvent(() => {
      void reload();
    });
    return () => {
      offMcp();
      offSkills();
      offMemories();
    };
  }, [reload]);

  const probeBuiltin = useCallback(
    async (id: BuiltinMcpId) => {
      if (!isDesktop) return;
      setProbingIds((prev) => new Set(prev).add(id));
      try {
        const result = await desktop().mcp.probeBuiltin(id);
        if (result.ok) await reload();
      } catch (reason) {
        toast.error(reason instanceof Error ? reason.message : t("plugins.page.errProbe"));
      } finally {
        setProbingIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [reload, t],
  );

  const probeExternal = useCallback(
    async (id: string) => {
      if (!isDesktop) return;
      const key = `ext:${id}`;
      setProbingIds((prev) => new Set(prev).add(key));
      try {
        const result = await desktop().mcp.probeExternal(id);
        if (result.ok) await reload();
      } catch (reason) {
        toast.error(reason instanceof Error ? reason.message : t("plugins.page.errTestConnect"));
      } finally {
        setProbingIds((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [reload, t],
  );

  const probeCli = useCallback(
    async (id: string) => {
      if (!isDesktop) return;
      const key = `cli:${id}`;
      setProbingIds((prev) => new Set(prev).add(key));
      try {
        const result = await desktop().mcp.probeCli(id, projectPath);
        if (result.ok) await reload();
      } catch (reason) {
        toast.error(reason instanceof Error ? reason.message : t("plugins.page.errProbe"));
      } finally {
        setProbingIds((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [projectPath, reload, t],
  );

  const handleProbeAllEnabledMcps = useCallback(async () => {
    if (!isDesktop || probingAllMcps) return;
    setProbingAllMcps(true);
    try {
      const mcpSnap = await desktop().mcp.snapshot(projectPath);
      const runningBuiltins = mcpSnap.builtins
        .filter((item) => item.running)
        .map((item) => item.id);
      const enabledExternals = mcpSnap.externals
        .filter((item) => item.enabled)
        .map((item) => item.id);
      const probeableCliStdio = (mcpSnap.cliServers ?? [])
        .filter((item) => item.enabled && item.transport === "stdio" && !item.hasCliSchemaCache)
        .map((item) => item.id);

      await Promise.allSettled(runningBuiltins.map((id) => desktop().mcp.probeBuiltin(id)));

      const tasks: Array<() => Promise<unknown>> = [
        ...enabledExternals.map((id) => () => desktop().mcp.probeExternal(id)),
        ...probeableCliStdio.map((id) => () => desktop().mcp.probeCli(id, projectPath)),
      ];
      const queue = [...tasks];
      const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
        while (queue.length > 0) {
          const run = queue.shift();
          if (run) await run().catch(() => {});
        }
      });
      await Promise.allSettled(workers);

      await reload();
      const testedCount =
        runningBuiltins.length + enabledExternals.length + probeableCliStdio.length;
      if (testedCount > 0) {
        toast.success(t("plugins.page.toastProbedAll", { count: testedCount }));
      } else {
        toast.info(t("plugins.page.toastNoEnabledMcp"));
      }
    } finally {
      setProbingAllMcps(false);
    }
  }, [probingAllMcps, projectPath, reload, t]);

  const handleToggleBuiltin = async (id: BuiltinMcpId, enabled: boolean) => {
    if (!isDesktop) return;
    setBusyBuiltinIds((prev) => new Set(prev).add(id));
    try {
      await desktop().mcp.setBuiltinEnabled(id, enabled);
      if (enabled)
        await desktop()
          .mcp.probeBuiltin(id)
          .catch(() => {});
      await reload();
      await refreshAgentStatus().catch(() => {});
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("plugins.page.errToggleBuiltin"));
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
      await refreshAgentStatus().catch(() => {});
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("plugins.page.errToggleExternal"));
    } finally {
      setBusyExternalIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleToggleSkill = async (id: string, enabled: boolean) => {
    if (!isDesktop) return;
    setBusySkillIds((prev) => new Set(prev).add(id));
    try {
      await desktop().skills.setEnabled(id, enabled);
      await reload();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("plugins.page.errToggleSkill"));
    } finally {
      setBusySkillIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleRevealPath = (targetPath: string) => {
    if (!isDesktop) return;
    void fileReveal(targetPath).catch((reason) => {
      toast.error(reason instanceof Error ? reason.message : t("plugins.page.errRevealFinder"));
    });
  };

  return (
    <ContextBudgetSettingsView
      snapshot={snapshot}
      loading={loading}
      error={error}
      probingAllMcps={probingAllMcps}
      probingIds={probingIds}
      busyBuiltinIds={busyBuiltinIds}
      busyExternalIds={busyExternalIds}
      busySkillIds={busySkillIds}
      onRefresh={() => void reload()}
      onProbeAllEnabledMcps={() => void handleProbeAllEnabledMcps()}
      onProbeBuiltin={(id) => void probeBuiltin(id)}
      onProbeExternal={(id) => void probeExternal(id)}
      onProbeCli={(id) => void probeCli(id)}
      onToggleBuiltin={(id, enabled) => void handleToggleBuiltin(id, enabled)}
      onToggleExternal={(id, enabled) => void handleToggleExternal(id, enabled)}
      onToggleSkill={(id, enabled) => void handleToggleSkill(id, enabled)}
      onReadSkillDetail={(id) => desktop().skills.read(id)}
      onRevealPath={handleRevealPath}
      onOpenMemorySettings={() => {
        void navigate({ to: "/settings/memory", replace: true });
      }}
      onClearProject={() => setProjectPath(undefined)}
    />
  );
}

export function ContextBudgetSettingsView({
  snapshot,
  loading = false,
  error = "",
  probingAllMcps = false,
  probingIds = new Set<string>(),
  busyBuiltinIds = new Set<BuiltinMcpId>(),
  busyExternalIds = new Set<string>(),
  busySkillIds = new Set<string>(),
  onRefresh,
  onProbeAllEnabledMcps,
  onProbeBuiltin,
  onProbeExternal,
  onProbeCli,
  onToggleBuiltin,
  onToggleExternal,
  onToggleSkill,
  onReadSkillDetail,
  onRevealPath,
  onOpenMemorySettings,
  onClearProject,
}: ContextBudgetSettingsViewProps) {
  const { t } = useT();
  const hasHeaderSlot = useHasSettingsHeaderSlot();
  const [detailState, setDetailState] = useState<{
    open: boolean;
    loading: boolean;
    detail?: SkillDetail;
    error: string;
  }>({ open: false, loading: false, error: "" });

  const openSkillDetailById = async (id: string) => {
    if (!onReadSkillDetail) return;
    setDetailState({ open: true, loading: true, error: "" });
    try {
      const detail = await onReadSkillDetail(id);
      setDetailState({ open: true, loading: false, detail, error: "" });
    } catch (reason) {
      setDetailState({
        open: true,
        loading: false,
        error: reason instanceof Error ? reason.message : t("plugins.page.errReadSkill"),
      });
    }
  };

  const headerControls = useMemo(() => {
    const totalBudget = snapshot?.totalBudgetTokens || 30_000;
    return (
      <>
        {!loading && snapshot && (
          <span className="font-mono text-[11px] text-muted-foreground">
            ~{formatTokens(snapshot.totalEstimatedTokens)} / {formatTokens(totalBudget)} tokens
          </span>
        )}
        {onProbeAllEnabledMcps && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={probingAllMcps}
            onClick={onProbeAllEnabledMcps}
          >
            {probingAllMcps ? (
              <Spinner aria-hidden="true" className="size-3" />
            ) : (
              <Wrench aria-hidden="true" className="size-3" />
            )}
            {t("plugins.page.probeAllEnabled")}
          </Button>
        )}
        {onRefresh && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("plugins.page.refreshBudgetAria")}
            title={t("plugins.page.refreshBudgetTitle")}
            onClick={onRefresh}
          >
            <RefreshCw aria-hidden="true" className="size-3" />
          </Button>
        )}
      </>
    );
  }, [loading, onProbeAllEnabledMcps, onRefresh, probingAllMcps, snapshot, t]);
  useSettingsHeaderAction(headerControls);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <header className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="m-0 text-xl font-semibold tracking-tight">
            {t("plugins.settings.contextTitle")}
          </h1>
          <p className="m-0 text-[13px] text-muted-foreground">
            {t("plugins.settings.contextSubtitle")}
          </p>
        </header>
        {!hasHeaderSlot && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{headerControls}</div>
        )}
      </div>

      {!isDesktop && !onToggleBuiltin && !onToggleSkill && (
        <p className="m-0 rounded-xl border border-border/75 bg-surface-elevated/60 px-3.5 py-2.5 text-xs text-muted-foreground">
          {t("plugins.page.browserPreviewNotice")}
        </p>
      )}

      <CodingContextBudgetSection
        snapshot={snapshot}
        loading={loading}
        error={error}
        probingAllMcps={probingAllMcps}
        probingIds={probingIds}
        busyBuiltinIds={busyBuiltinIds}
        busyExternalIds={busyExternalIds}
        busySkillIds={busySkillIds}
        onRefresh={onRefresh}
        onProbeAllEnabledMcps={onProbeAllEnabledMcps}
        onProbeBuiltin={onProbeBuiltin}
        onProbeExternal={onProbeExternal}
        onProbeCli={onProbeCli}
        onToggleBuiltin={onToggleBuiltin}
        onToggleExternal={onToggleExternal}
        onToggleSkill={onToggleSkill}
        onOpenSkillDetail={onReadSkillDetail ? (id) => void openSkillDetailById(id) : undefined}
        onRevealPath={onRevealPath}
        onOpenMemorySettings={onOpenMemorySettings}
        onClearProject={onClearProject}
      />

      <SkillDetailDialog
        open={detailState.open}
        onOpenChange={(open) => setDetailState((prev) => ({ ...prev, open }))}
        detail={detailState.detail}
        loading={detailState.loading}
        error={detailState.error}
        onRevealPath={onRevealPath}
      />
    </div>
  );
}
