import type {
  BuiltinMcpId,
  CliMcpServer,
  ExternalMcpServer,
  ExternalMcpServerInput,
  McpProbeResult,
  McpSnapshot,
} from "@sololab/desktop/api";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Bot,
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
  Terminal,
  Trash2,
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
import { findLocalMcp } from "../../lib/coding/local-mcps.ts";
import { externalMcpToShareJson } from "../../lib/coding/mcp-plugins.ts";
import { refreshAgentStatus } from "../../lib/coding/use-agent.tsx";
import { fileReveal } from "../../lib/desktop.ts";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { formatTokens } from "../../lib/usage-format.ts";
import { McpMentionIcon } from "../coding/coding-mention-menu.tsx";
import {
  ExposeMcpDialog,
  ExternalMcpFormDialog,
  RemoveExternalMcpDialog,
} from "../coding/coding-plugin-dialogs.tsx";
import { type RowAction, RowMenuButton } from "../coding/row-actions.tsx";
import { useHasSettingsHeaderSlot, useSettingsHeaderAction } from "./settings-layout.tsx";

export type McpCategoryFilter = "all" | "builtins" | "externals" | "cli";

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
  cliServers: [],
  scannedAgents: [],
};

const BUILTIN_DISPLAY_DESCRIPTION_KEYS: Record<BuiltinMcpId, MessageKey> = {
  sololab_notes: "plugins.mcp.builtin.notes.longDesc",
  sololab_memory: "plugins.mcp.builtin.memory.longDesc",
  sololab_canvas: "plugins.mcp.builtin.canvas.longDesc",
  sololab_browser: "plugins.mcp.builtin.browser.longDesc",
};

function shortenHome(targetPath: string): string {
  return targetPath.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

function parsePort(url: string | null): number | null {
  if (!url) return null;
  try {
    const port = Number(new URL(url).port);
    return Number.isFinite(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

function transportBadgeLabel(transport: "stdio" | "http" | "sse"): string {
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

export type McpSettingsViewProps = {
  initialFilter?: McpCategoryFilter;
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
  onProbeCli?: (id: string) => void;
  onAuthorizeExternal?: (server: ExternalMcpServer) => void;
  onRevokeExternalAuth?: (server: ExternalMcpServer) => void;
  onSaveExternal?: (input: ExternalMcpServerInput, editingId?: string) => Promise<void>;
  onImportExternals?: (
    inputs: ExternalMcpServerInput[],
  ) => Promise<{ addedCount: number; skippedCount: number }>;
  onRemoveExternal?: (server: ExternalMcpServer) => void;
  onRevealPath?: (targetPath: string) => void;
  onOpenAgentSettings?: () => void;
};

/**
 * 设置页 · MCP 服务（v3.0 方案 A）：
 * 单排筛选栏（全部 | 内置 MCP | 外部 MCP | CLI 智能体）+ 搜索框，
 * 默认一页纵向呈现三类 MCP，CLI 智能体 MCP 保持严格只读，只提供状态、工具缓存和配置文件定位。
 */
export function McpSettingsPage() {
  const { t } = useT();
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

  const probeBuiltin = useCallback(
    async (id: BuiltinMcpId) => {
      if (!isDesktop) return;
      setProbingIds((prev) => new Set(prev).add(id));
      try {
        const result = await desktop().mcp.probeBuiltin(id);
        setProbes((prev) => ({ ...prev, [id]: result }));
      } catch (reason) {
        setProbes((prev) => ({
          ...prev,
          [id]: {
            ok: false,
            latencyMs: 0,
            tools: [],
            error: reason instanceof Error ? reason.message : t("plugins.page.errProbe"),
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
    [t],
  );

  const probeExternal = useCallback(
    async (id: string) => {
      if (!isDesktop) return;
      const key = `ext:${id}`;
      setProbingIds((prev) => new Set(prev).add(key));
      try {
        const result = await desktop().mcp.probeExternal(id);
        setProbes((prev) => ({ ...prev, [key]: result }));
      } catch (reason) {
        setProbes((prev) => ({
          ...prev,
          [key]: {
            ok: false,
            latencyMs: 0,
            tools: [],
            error: reason instanceof Error ? reason.message : t("plugins.page.errTestConnect"),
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
    [t],
  );

  const probeCli = useCallback(
    async (id: string) => {
      if (!isDesktop) return;
      const key = `cli:${id}`;
      setProbingIds((prev) => new Set(prev).add(key));
      try {
        const result = await desktop().mcp.probeCli(id);
        setProbes((prev) => ({ ...prev, [key]: result }));
      } catch (reason) {
        setProbes((prev) => ({
          ...prev,
          [key]: {
            ok: false,
            latencyMs: 0,
            tools: [],
            error: reason instanceof Error ? reason.message : t("plugins.page.errProbe"),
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
    [t],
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
        setError(reason instanceof Error ? reason.message : t("plugins.page.errLoadMcp"));
      } finally {
        setLoading(false);
      }
    },
    [probeBuiltin, t],
  );

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void reload({ probeBuiltins: !autoProbedBuiltins.current }).finally(() => {
      if (active) autoProbedBuiltins.current = true;
    });
    const unsubscribe = desktop().mcp.onEvent(() => {
      void reload();
      void refreshAgentStatus().catch(() => {});
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [reload]);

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

  const handleRestartBuiltin = async (id: BuiltinMcpId) => {
    if (!isDesktop) return;
    setBusyBuiltinIds((prev) => new Set(prev).add(id));
    try {
      const next = await desktop().mcp.restartBuiltin(id);
      setSnapshot(next);
      void probeBuiltin(id);
      await refreshAgentStatus().catch(() => {});
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("plugins.page.errRestartBuiltin"));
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

  const handleSaveExternal = async (input: ExternalMcpServerInput, editingId?: string) => {
    if (!isDesktop) return;
    const saved = editingId
      ? await desktop().mcp.updateExternal(editingId, input)
      : await desktop().mcp.addExternal(input);
    if (editingId) {
      setProbes((prev) => {
        const copy = { ...prev };
        delete copy[`ext:${editingId}`];
        return copy;
      });
    }
    await reload();
    await refreshAgentStatus().catch(() => {});
    toast.success(
      editingId
        ? t("plugins.page.toastUpdated", { name: saved.name })
        : t("plugins.page.toastAdded", { name: saved.name }),
    );
  };

  const handleImportExternals = async (inputs: ExternalMcpServerInput[]) => {
    if (!isDesktop) return { addedCount: 0, skippedCount: 0 };
    const result = await desktop().mcp.importExternals(inputs);
    await reload();
    await refreshAgentStatus().catch(() => {});
    if (result.added.length > 0) {
      toast.success(
        result.skipped.length > 0
          ? t("plugins.page.toastImportedWithSkip", {
              count: result.added.length,
              skipped: result.skipped.length,
            })
          : t("plugins.page.toastImported", { count: result.added.length }),
      );
    } else if (result.skipped.length > 0) {
      toast.info(t("plugins.page.toastImportNone", { skipped: result.skipped.length }));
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
      await refreshAgentStatus().catch(() => {});
      toast.success(t("plugins.page.toastDeleted", { name: server.name }));
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("plugins.page.errRemoveExternal"));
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
          t("plugins.page.toastAuthorized", {
            name: server.name,
            count: result.tools.length,
          }),
        );
      } else {
        toast.error(result.error || t("plugins.page.errConnectName", { name: server.name }));
      }
    } catch (reason) {
      toast.error(
        reason instanceof Error
          ? reason.message
          : t("plugins.page.errAuthorizeName", { name: server.name }),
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
      await refreshAgentStatus().catch(() => {});
      toast.success(t("plugins.page.toastRevokedAuth", { name: server.name }));
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("plugins.page.errRevokeAuth"));
    } finally {
      setBusyExternalIds((prev) => {
        const next = new Set(prev);
        next.delete(server.id);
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
    <McpSettingsView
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
      onProbeCli={(id) => void probeCli(id)}
      onAuthorizeExternal={(server) => void handleAuthorizeExternal(server)}
      onRevokeExternalAuth={(server) => void handleRevokeExternalAuth(server)}
      onSaveExternal={handleSaveExternal}
      onImportExternals={handleImportExternals}
      onRemoveExternal={(server) => void handleRemoveExternal(server)}
      onRevealPath={handleRevealPath}
      onOpenAgentSettings={() => {
        void navigate({ to: "/settings/coding/editor", replace: true });
      }}
    />
  );
}

export function McpSettingsView({
  initialFilter = "all",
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
  onProbeCli,
  onAuthorizeExternal,
  onRevokeExternalAuth,
  onSaveExternal,
  onImportExternals,
  onRemoveExternal,
  onRevealPath,
  onOpenAgentSettings,
}: McpSettingsViewProps) {
  const { t } = useT();
  const hasHeaderSlot = useHasSettingsHeaderSlot();
  const [filter, setFilter] = useState<McpCategoryFilter>(initialFilter);
  const [keyword, setKeyword] = useState("");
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

  const builtins = snapshot?.builtins ?? [];
  const externals = snapshot?.externals ?? [];
  const cliServers = snapshot?.cliServers ?? [];
  const scannedAgents = snapshot?.scannedAgents ?? [];

  const runningBuiltinCount = builtins.filter((item) => item.running).length;
  const enabledExternalCount = externals.filter((item) => item.enabled).length;
  const enabledCliCount = cliServers.filter((item) => item.enabled).length;
  const totalCount = builtins.length + externals.length + cliServers.length;
  const canMutateMcp = isDesktop || Boolean(onSaveExternal || onImportExternals);
  const normalizedQuery = keyword.trim().toLowerCase();

  // 记录已启用的 CLI MCP 名称，当 SoloLab 外部 MCP 重名时在卡片里提示将跳过重复注入。
  const enabledCliByLowerName = useMemo(() => {
    const map = new Map<string, CliMcpServer[]>();
    for (const item of cliServers) {
      if (!item.enabled) continue;
      const key = item.name.trim().toLowerCase();
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    return map;
  }, [cliServers]);

  const filteredBuiltins = useMemo(() => {
    if (!normalizedQuery) return builtins;
    return builtins.filter((item) => {
      const descriptor = findLocalMcp(item.id);
      const longDescKey = BUILTIN_DISPLAY_DESCRIPTION_KEYS[item.id];
      const text = [
        item.id,
        descriptor?.label ?? "",
        longDescKey ? t(longDescKey) : "",
        item.url ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return text.includes(normalizedQuery);
    });
  }, [builtins, normalizedQuery, t]);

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

  const filteredCliServers = useMemo(() => {
    if (!normalizedQuery) return cliServers;
    return cliServers.filter((item) => {
      const text = [
        item.name,
        item.sourceLabel,
        item.presetId,
        item.transport,
        item.endpoint,
        item.configPath,
      ]
        .join(" ")
        .toLowerCase();
      return text.includes(normalizedQuery);
    });
  }, [cliServers, normalizedQuery]);

  const existingExternalNames = useMemo(() => externals.map((item) => item.name), [externals]);

  const headerControls = useMemo(
    () => (
      <>
        {!loading && snapshot && (
          <span className="font-mono text-[11px] text-muted-foreground">
            {t("plugins.settings.mcpHeaderSummary", {
              running: runningBuiltinCount,
              total: builtins.length,
              external: enabledExternalCount,
              cli: enabledCliCount,
            })}
          </span>
        )}
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={builtins.length === 0}
          onClick={() => setExposeState({ open: true })}
        >
          <ArrowUpRight aria-hidden="true" className="size-3" />
          {t("plugins.page.exposeAction")}
        </Button>
        <Button
          type="button"
          size="xs"
          disabled={!canMutateMcp}
          onClick={() => setFormState({ open: true, mode: "form" })}
        >
          <Plus aria-hidden="true" className="size-3" />
          {t("plugins.page.addMcp")}
        </Button>
        {onRefresh && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("plugins.page.refreshMcpAria")}
            title={t("plugins.page.refreshMcpTitle")}
            onClick={onRefresh}
          >
            <RefreshCw aria-hidden="true" className="size-3" />
          </Button>
        )}
      </>
    ),
    [
      builtins.length,
      canMutateMcp,
      enabledCliCount,
      enabledExternalCount,
      loading,
      onRefresh,
      runningBuiltinCount,
      snapshot,
      t,
    ],
  );
  useSettingsHeaderAction(headerControls);

  const showBuiltins = filter === "all" || filter === "builtins";
  const showExternals = filter === "all" || filter === "externals";
  const showCli = filter === "all" || filter === "cli";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <header className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="m-0 text-xl font-semibold tracking-tight">
            {t("plugins.settings.mcpTitle")}
          </h1>
          <p className="m-0 text-[13px] text-muted-foreground">
            {t("plugins.settings.mcpSubtitle")}
          </p>
        </header>
        {!hasHeaderSlot && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{headerControls}</div>
        )}
      </div>

      {/* 单排分类筛选与全局搜索框（方案 A：无嵌套 Tab） */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={filter}
          onValueChange={(value) => {
            if (
              value === "all" ||
              value === "builtins" ||
              value === "externals" ||
              value === "cli"
            ) {
              setFilter(value);
            }
          }}
        >
          <TabsList aria-label={t("plugins.page.filterAria")}>
            <TabsTrigger value="all" className="text-xs">
              {t("plugins.page.filterAll", { count: totalCount })}
            </TabsTrigger>
            <TabsTrigger value="builtins" className="text-xs">
              {t("plugins.page.filterBuiltins", { count: builtins.length })}
            </TabsTrigger>
            <TabsTrigger value="externals" className="text-xs">
              {t("plugins.page.filterExternals", { count: externals.length })}
            </TabsTrigger>
            <TabsTrigger value="cli" className="text-xs">
              {t("plugins.page.filterCli", { count: cliServers.length })}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="relative ml-auto min-w-52 flex-1 sm:max-w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label={t("plugins.page.searchMcpAria")}
            placeholder={t("plugins.page.searchMcpPlaceholder")}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            className="h-8 bg-surface-elevated/60 pl-8 text-xs"
          />
        </div>
      </div>

      {!isDesktop && !onSaveExternal && (
        <p className="m-0 rounded-xl border border-border/75 bg-surface-elevated/60 px-3.5 py-2.5 text-xs text-muted-foreground">
          {t("plugins.page.browserPreviewNotice")}
        </p>
      )}

      {error && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden="true" /> {t("plugins.page.loadingMcp")}
        </p>
      ) : (
        <div className="flex flex-col gap-7">
          {showBuiltins && (
            <section aria-label={t("plugins.page.builtinsAria")} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <h2 className="m-0 text-sm font-semibold text-foreground">
                    {t("plugins.page.builtinsHeading")}
                  </h2>
                  <p className="m-0 text-xs text-muted-foreground">
                    {t("plugins.page.builtinsSubheading")}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={builtins.length === 0}
                  onClick={() => setExposeState({ open: true })}
                >
                  <Code2 aria-hidden="true" /> {t("plugins.page.generateAllConfig")}
                </Button>
              </div>

              {filteredBuiltins.length === 0 ? (
                <p className="m-0 text-sm text-muted-foreground">
                  {t("plugins.page.noMatchingBuiltins")}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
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
                        className={`gap-0 rounded-xl border py-0 shadow-none ring-0 transition-colors ${
                          item.running
                            ? "border-border/75 bg-background"
                            : "border-border/60 bg-surface-elevated/35"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-surface-elevated">
                              <McpMentionIcon server={item.id} />
                            </span>
                            <span className="truncate text-sm font-medium">{label}</span>
                            <Badge
                              variant="outline"
                              className="shrink-0 px-1.5 py-0 font-mono text-[11px]"
                            >
                              {item.id}
                            </Badge>
                          </div>
                          <Switch
                            aria-label={t("plugins.page.enableBuiltinAria", { label })}
                            checked={item.enabled}
                            disabled={busy || !onToggleBuiltin}
                            onCheckedChange={(checked) => onToggleBuiltin?.(item.id, checked)}
                          />
                        </div>

                        <CardContent className="flex flex-col gap-3 px-4 py-3">
                          <p className="m-0 text-xs text-muted-foreground">
                            {BUILTIN_DISPLAY_DESCRIPTION_KEYS[item.id]
                              ? t(BUILTIN_DISPLAY_DESCRIPTION_KEYS[item.id])
                              : descriptor?.description}
                          </p>

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              aria-hidden="true"
                              className={`size-2 rounded-full ${
                                item.running
                                  ? "bg-status-success"
                                  : item.error
                                    ? "bg-status-error"
                                    : "bg-muted-foreground/50"
                              }`}
                            />
                            <span
                              className={
                                item.running
                                  ? "font-medium text-status-success"
                                  : item.error
                                    ? "font-medium text-status-error"
                                    : "text-muted-foreground"
                              }
                            >
                              {item.running
                                ? t("plugins.page.statusRunningHttp")
                                : item.error
                                  ? t("plugins.page.statusStartFailed")
                                  : t("common.disabled")}
                            </span>
                            {fallbackPortUsed && (
                              <Badge
                                variant="outline"
                                className="border-status-warning/40 bg-status-warning-subtle px-1.5 py-0 text-[10px] text-status-warning"
                              >
                                {t("plugins.page.fallbackPortBadge", {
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
                                {t("plugins.page.retryStart")}
                              </Button>
                            )}
                          </div>

                          {item.error && !item.running && (
                            <p className="m-0 text-xs text-destructive">{item.error}</p>
                          )}

                          <div className="flex items-center gap-1.5 rounded-lg border border-border/65 bg-surface-elevated/55 px-2.5 py-1.5">
                            <code
                              data-selectable
                              className="min-w-0 flex-1 truncate font-mono text-xs text-foreground"
                            >
                              {item.url ??
                                t("plugins.page.notRunningUrl", {
                                  port: item.preferredPort,
                                })}
                            </code>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={t("plugins.page.copyMcpUrlAria", { label })}
                              title={t("plugins.page.copyMcpUrlTitle")}
                              disabled={!item.url}
                              onClick={() =>
                                item.url &&
                                copyText(
                                  `url-${item.id}`,
                                  item.url,
                                  t("plugins.page.copiedAddress"),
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
                              {t("plugins.page.exposeConfigBtn")}
                            </Button>
                          </div>

                          <McpToolListSection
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
              aria-label={t("plugins.page.externalsHeading")}
              className="flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <h2 className="m-0 text-sm font-semibold text-foreground">
                    {t("plugins.page.externalsHeading")}
                  </h2>
                  <p className="m-0 text-xs text-muted-foreground">
                    {t("plugins.page.externalsSubheading")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canMutateMcp}
                    onClick={() => setFormState({ open: true, mode: "import" })}
                  >
                    <FileJson aria-hidden="true" /> {t("plugins.page.importJson")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canMutateMcp}
                    onClick={() => setFormState({ open: true, mode: "form" })}
                  >
                    <Plus aria-hidden="true" /> {t("plugins.page.addMcp")}
                  </Button>
                </div>
              </div>

              {externals.length === 0 ? (
                <Empty className="rounded-xl border border-dashed border-border py-9">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Plug aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyTitle>{t("plugins.page.emptyExternalsTitle")}</EmptyTitle>
                    <EmptyDescription>{t("plugins.page.emptyExternalsDesc")}</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent className="flex-row justify-center">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!canMutateMcp}
                      onClick={() => setFormState({ open: true, mode: "form" })}
                    >
                      <Plus aria-hidden="true" /> {t("plugins.page.addExternalMcp")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canMutateMcp}
                      onClick={() => setFormState({ open: true, mode: "import" })}
                    >
                      <FileJson aria-hidden="true" /> {t("plugins.page.importJson")}
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : filteredExternals.length === 0 ? (
                <p className="m-0 text-sm text-muted-foreground">
                  {t("plugins.page.noMatchingExternals")}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {filteredExternals.map((server) => {
                    const probeKey = `ext:${server.id}`;
                    const probe = initialProbes[probeKey];
                    const probing = probingIds.has(probeKey);
                    const authorizing = authorizingExternalIds.has(server.id);
                    const busy = busyExternalIds.has(server.id);
                    const isRemote = server.transport !== "stdio";
                    const isOAuthAuthorized = isRemote && Boolean(server.oauth?.authorized);
                    const needsOAuth = Boolean(probe && !probe.ok && probe.authRequired);
                    const hasProbeError = Boolean(probe && !probe.ok && !probe.authRequired);
                    const summary = formatExternalCommandSummary(server);
                    const extraCount =
                      server.transport === "stdio" ? server.env.length : server.headers.length;
                    const extraLabel =
                      server.transport === "stdio"
                        ? t("plugins.page.envCount", { count: extraCount })
                        : t("plugins.page.headerCount", { count: extraCount });
                    const matchingCli = server.enabled
                      ? enabledCliByLowerName.get(server.name.trim().toLowerCase())
                      : undefined;
                    const firstMatchingCli = matchingCli?.[0];
                    const duplicateSources = matchingCli
                      ? Array.from(new Set(matchingCli.map((item) => item.sourceLabel))).join(", ")
                      : "";

                    const actions: RowAction[] = [
                      ...(onProbeExternal
                        ? [
                            {
                              key: "probe",
                              label: t("plugins.page.actionProbe"),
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
                                ? t("plugins.page.actionReauthorize")
                                : t("plugins.page.actionAuthorize"),
                              icon: ExternalLink,
                              onSelect: () => onAuthorizeExternal(server),
                            },
                          ]
                        : []),
                      ...(isOAuthAuthorized && onRevokeExternalAuth
                        ? [
                            {
                              key: "revoke-auth",
                              label: t("plugins.page.actionRevokeAuth"),
                              icon: KeyRound,
                              onSelect: () => onRevokeExternalAuth(server),
                            },
                          ]
                        : []),
                      ...(onSaveExternal
                        ? [
                            {
                              key: "edit",
                              label: t("plugins.page.actionEdit"),
                              icon: Pencil,
                              onSelect: () =>
                                setFormState({ open: true, mode: "form", editing: server }),
                            },
                          ]
                        : []),
                      {
                        key: "copy-json",
                        label: t("plugins.page.actionCopyJson"),
                        icon: Copy,
                        onSelect: () =>
                          copyText(
                            `ext-json-${server.id}`,
                            externalMcpToShareJson(server),
                            t("plugins.page.copiedJson"),
                          ),
                      },
                      ...(onRemoveExternal
                        ? [
                            {
                              key: "remove",
                              label: t("common.delete"),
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
                        className={`gap-0 rounded-xl border py-0 shadow-none ring-0 transition-colors ${
                          !server.enabled
                            ? "border-border/60 bg-surface-elevated/35"
                            : needsOAuth
                              ? "border-status-warning/45 bg-background"
                              : hasProbeError
                                ? "border-status-error/40 bg-background"
                                : "border-border/75 bg-background"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-surface-elevated text-muted-foreground">
                              <Plug aria-hidden="true" className="size-3.5" />
                            </span>
                            <span className="truncate text-sm font-medium">{server.name}</span>
                            <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
                              {transportBadgeLabel(server.transport)}
                            </Badge>
                            {isOAuthAuthorized && (
                              <Badge
                                variant="outline"
                                className="shrink-0 border-status-success/40 bg-status-success-subtle px-1.5 py-0 text-[10px] text-status-success"
                              >
                                {t("plugins.page.badgeAuthorized")}
                              </Badge>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Switch
                              aria-label={t("plugins.page.enableExternalAria", {
                                name: server.name,
                              })}
                              checked={server.enabled}
                              disabled={busy || !onToggleExternal}
                              onCheckedChange={(checked) => onToggleExternal?.(server.id, checked)}
                            />
                            <RowMenuButton
                              actions={actions}
                              label={t("plugins.page.itemActionsAria", { name: server.name })}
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
                                !server.enabled
                                  ? "bg-muted-foreground/50"
                                  : needsOAuth
                                    ? "bg-status-warning"
                                    : hasProbeError
                                      ? "bg-status-error"
                                      : "bg-status-success"
                              }`}
                            />
                            <span
                              className={
                                !server.enabled
                                  ? "text-muted-foreground"
                                  : needsOAuth
                                    ? "font-medium text-status-warning"
                                    : hasProbeError
                                      ? "font-medium text-status-error"
                                      : "font-medium text-status-success"
                              }
                            >
                              {server.enabled
                                ? needsOAuth
                                  ? t("plugins.page.authRequired")
                                  : t("plugins.page.externalEnabledStatus")
                                : t("common.disabled")}
                            </span>
                            {extraCount > 0 && (
                              <span className="ml-auto text-muted-foreground">{extraLabel}</span>
                            )}
                          </div>

                          {matchingCli && matchingCli.length > 0 && (
                            <div className="flex items-center justify-between gap-2 rounded-lg border border-status-progress/30 bg-status-progress-subtle px-2.5 py-1.5 text-[11px] text-status-progress">
                              <span className="min-w-0 flex-1">
                                {t("plugins.cli.duplicateSkipNotice", {
                                  sources: duplicateSources,
                                })}
                              </span>
                              {onRevealPath && firstMatchingCli && (
                                <button
                                  type="button"
                                  onClick={() => onRevealPath(firstMatchingCli.configPath)}
                                  className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-medium underline-offset-2 hover:underline"
                                >
                                  <span>{t("plugins.cli.revealConfigBtn")}</span>
                                  <ArrowUpRight aria-hidden="true" className="size-3" />
                                </button>
                              )}
                            </div>
                          )}

                          <div className="flex items-center gap-1.5 rounded-lg border border-border/65 bg-surface-elevated/55 px-2.5 py-1.5">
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
                              aria-label={t("plugins.page.copyCmdOrUrlAria", { name: server.name })}
                              title={t("common.copy")}
                              onClick={() =>
                                copyText(`ext-cmd-${server.id}`, summary, t("common.copied"))
                              }
                            >
                              {copiedKey === `ext-cmd-${server.id}` ? <Check /> : <Copy />}
                            </Button>
                          </div>

                          <McpToolListSection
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
                            idleLabel={t("plugins.page.idleProbeExternal")}
                          />
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {showCli && (
            <section aria-label={t("plugins.cli.sectionHeading")} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="m-0 text-sm font-semibold text-foreground">
                      {t("plugins.cli.sectionHeading")}
                    </h2>
                    {scannedAgents.length > 0 && (
                      <Badge
                        variant="outline"
                        className="border-status-progress/30 bg-status-progress-subtle px-2 py-0 text-[11px] font-normal text-status-progress"
                      >
                        {t("plugins.cli.scopedBadge", {
                          agents: scannedAgents.map((agent) => agent.name).join(", "),
                        })}
                      </Badge>
                    )}
                  </div>
                  <p className="m-0 text-xs text-muted-foreground">
                    {t("plugins.cli.sectionSubheading")}
                  </p>
                </div>
              </div>

              {cliServers.length === 0 ? (
                <Empty className="rounded-xl border border-dashed border-border py-9">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Terminal aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyTitle>{t("plugins.cli.emptyTitle")}</EmptyTitle>
                    <EmptyDescription>{t("plugins.cli.emptyDesc")}</EmptyDescription>
                  </EmptyHeader>
                  {onOpenAgentSettings && (
                    <EmptyContent className="flex-row justify-center">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onOpenAgentSettings}
                      >
                        <Bot aria-hidden="true" />
                        {t("plugins.cli.manageAgentsLink")}
                      </Button>
                    </EmptyContent>
                  )}
                </Empty>
              ) : filteredCliServers.length === 0 ? (
                <p className="m-0 text-sm text-muted-foreground">{t("plugins.cli.noMatching")}</p>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {filteredCliServers.map((server) => {
                    const probeKey = `cli:${server.id}`;
                    const probe = initialProbes[probeKey];
                    const probing = probingIds.has(probeKey);
                    const hasTools = Boolean(probe?.ok && probe.tools.length > 0);
                    const isRemote = server.transport !== "stdio";
                    const canProbe =
                      server.enabled &&
                      server.transport === "stdio" &&
                      !server.hasCliSchemaCache &&
                      Boolean(onProbeCli);
                    const rightTag = canProbe
                      ? undefined
                      : server.enabled && isRemote && !hasTools
                        ? t("plugins.cli.cliManagedTag")
                        : t("plugins.cli.readOnlyTag");

                    return (
                      <Card
                        key={server.id}
                        className={`gap-0 rounded-xl border py-0 shadow-none ring-0 transition-colors ${
                          server.enabled
                            ? "border-border/75 bg-background"
                            : "border-border/60 bg-surface-elevated/35 opacity-80"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-surface-elevated text-muted-foreground">
                              <Terminal aria-hidden="true" className="size-3.5" />
                            </span>
                            <span className="truncate text-sm font-medium text-foreground">
                              {server.name}
                            </span>
                            <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
                              {transportBadgeLabel(server.transport)}
                            </Badge>
                            {server.scope === "project" && (
                              <Badge
                                variant="secondary"
                                className="shrink-0 px-1.5 py-0 text-[10px] font-normal"
                              >
                                {t("plugins.cli.projectScopeBadge")}
                              </Badge>
                            )}
                          </div>

                          <Badge
                            variant="outline"
                            title={server.sourceLabel}
                            className={
                              server.enabled
                                ? "shrink-0 gap-1 border-status-progress/30 bg-status-progress-subtle px-2 py-0.5 text-[11px] font-medium text-status-progress"
                                : "shrink-0 gap-1 border-border/70 bg-muted/60 px-2 py-0.5 text-[11px] font-normal text-muted-foreground"
                            }
                          >
                            <Bot aria-hidden="true" className="size-3 shrink-0" />
                            <span className="max-w-36 truncate">{server.sourceLabel}</span>
                          </Badge>
                        </div>

                        <CardContent className="flex flex-col gap-2.5 px-4 py-3">
                          <div className="flex min-w-0 flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span
                                aria-hidden="true"
                                className={`size-2 rounded-full ${
                                  !server.enabled
                                    ? "bg-muted-foreground/50"
                                    : probe && !probe.ok
                                      ? "bg-status-error"
                                      : hasTools || isRemote
                                        ? "bg-status-success"
                                        : "bg-status-progress"
                                }`}
                              />
                              <span
                                className={
                                  !server.enabled
                                    ? "text-muted-foreground"
                                    : probe && !probe.ok
                                      ? "font-medium text-status-error"
                                      : hasTools || isRemote
                                        ? "font-medium text-status-success"
                                        : "font-medium text-status-progress"
                                }
                              >
                                {!server.enabled
                                  ? t("plugins.cli.statusDisabled")
                                  : hasTools || isRemote
                                    ? t("plugins.cli.statusConnected")
                                    : t("plugins.cli.statusConfigured")}
                              </span>
                              {server.hasCliSchemaCache && (
                                <span className="text-muted-foreground">
                                  · {t("plugins.cli.schemaCacheNote")}
                                </span>
                              )}
                            </div>

                            <code
                              data-selectable
                              title={server.endpoint}
                              className="block truncate font-mono text-xs text-muted-foreground"
                            >
                              {server.endpoint}
                            </code>
                          </div>

                          <div className="flex items-center gap-1.5 rounded-lg border border-border/65 bg-surface-elevated/55 px-2.5 py-1.5">
                            <FileJson
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-muted-foreground"
                            />
                            <code
                              data-selectable
                              title={server.configPath}
                              className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground"
                            >
                              {shortenHome(server.configPath)}
                            </code>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={t("plugins.cli.copyConfigPathAria", {
                                name: server.name,
                              })}
                              title={t("common.copy")}
                              onClick={() =>
                                copyText(
                                  `cli-cfg-${server.id}`,
                                  server.configPath,
                                  t("plugins.page.copiedPath"),
                                )
                              }
                            >
                              {copiedKey === `cli-cfg-${server.id}` ? <Check /> : <Copy />}
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={!onRevealPath}
                              title={t("plugins.cli.revealConfigTitle", {
                                path: server.configPath,
                              })}
                              onClick={() => onRevealPath?.(server.configPath)}
                              className="h-6 shrink-0 gap-0.5 px-2 text-xs"
                            >
                              <span>{t("plugins.cli.revealConfigBtn")}</span>
                              <ArrowUpRight aria-hidden="true" className="size-3" />
                            </Button>
                          </div>

                          <McpToolListSection
                            probe={probe}
                            probing={probing}
                            canProbe={canProbe}
                            onProbe={() => onProbeCli?.(server.id)}
                            rightTag={rightTag}
                            hideZeroLatency={Boolean(server.hasCliSchemaCache)}
                            idleLabel={
                              !server.enabled
                                ? t("plugins.cli.idleDisabled")
                                : isRemote
                                  ? t("plugins.cli.idleRemoteOAuth")
                                  : undefined
                            }
                          />
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border/80 bg-surface-elevated/35 px-4 py-3">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-xs font-medium text-foreground">
                    {t("plugins.cli.scopeCardTitle")}
                  </span>
                  <p className="m-0 text-xs text-muted-foreground">
                    {t("plugins.cli.scopeCardDesc")}
                  </p>
                </div>
                {onOpenAgentSettings && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={onOpenAgentSettings}
                    className="shrink-0"
                  >
                    <span>{t("plugins.cli.manageAgentsLink")}</span>
                    <ArrowUpRight aria-hidden="true" className="size-3" />
                  </Button>
                )}
              </div>
            </section>
          )}
        </div>
      )}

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
          }
        }}
        onImport={async (inputs) => {
          if (onImportExternals) {
            return await onImportExternals(inputs);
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
    </div>
  );
}

export function McpToolListSection({
  probe,
  probing,
  authorizing = false,
  canProbe,
  onProbe,
  onAuthorize,
  idleLabel,
  rightTag,
  hideZeroLatency = false,
}: {
  probe?: McpProbeResult;
  probing: boolean;
  authorizing?: boolean;
  canProbe: boolean;
  onProbe: () => void;
  onAuthorize?: () => void;
  idleLabel?: string;
  rightTag?: string;
  hideZeroLatency?: boolean;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const resolvedIdleLabel = idleLabel ?? t("plugins.page.idleProbeDefault");

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-xs">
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
              ? t("plugins.page.waitingAuth")
              : probing
                ? t("plugins.page.probingTools")
                : probe
                  ? probe.ok
                    ? [
                        t("plugins.page.toolCountSummary", { count: probe.tools.length }),
                        probe.estimatedTokens !== undefined
                          ? `~${formatTokens(probe.estimatedTokens)} tokens`
                          : undefined,
                        hideZeroLatency && probe.latencyMs === 0
                          ? undefined
                          : `${probe.latencyMs}ms`,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : probe.authRequired
                      ? t("plugins.page.authRequired")
                      : t("plugins.page.connectFailed", {
                          error: probe.error ?? t("plugins.page.unknownError"),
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
              {t("plugins.page.goAuthorize")}
            </Button>
          )}
          {canProbe ? (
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
                t("plugins.page.actionProbe")
              )}
            </Button>
          ) : rightTag ? (
            <span className="px-1 text-[11px] text-muted-foreground">{rightTag}</span>
          ) : null}
        </div>
      </div>

      {probe?.ok && probe.tools.length > 0 && (
        <CollapsibleContent className="pt-2">
          <ul className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-border/65 bg-surface-elevated/45 p-2.5">
            {probe.tools.map((tool) => {
              const tooltip = [
                tool.title && tool.title !== tool.name ? tool.title : undefined,
                tool.description?.trim() || undefined,
                tool.estimatedTokens !== undefined
                  ? t("plugins.page.approxTokensParen", { tokens: tool.estimatedTokens })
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
