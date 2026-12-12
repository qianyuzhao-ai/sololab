import type {
  BuiltinMcpId,
  ContextBudgetSnapshot,
  ContextMcpServerItem,
  ContextRuleItem,
  ContextSkillItem,
} from "@sololab/desktop/api";
import {
  AlertTriangle,
  ArrowUpRight,
  Brain,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Plug,
  RefreshCw,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { formatLocaleNumber, useT } from "../../lib/i18n/index.ts";

function shortenHome(targetPath: string): string {
  return targetPath.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

function formatNumber(value: number): string {
  return formatLocaleNumber(Math.max(0, Math.round(value)));
}

function formatApproxTokens(tokens: number): string {
  return `~${formatNumber(tokens)}`;
}

function formatPercent(value: number, budget: number): string {
  if (budget <= 0) return "0.0%";
  return `${((Math.max(0, value) / budget) * 100).toFixed(1)}%`;
}

function barPercent(value: number, budget: number): number {
  if (budget <= 0 || value <= 0) return 0;
  return Math.min(100, Math.max(1.5, (value / budget) * 100));
}

function projectBasename(projectPath: string): string {
  const parts = projectPath.replace(/\/+$/, "").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? projectPath;
}

export type CodingContextBudgetSectionProps = {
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
  onOpenSkillDetail?: (id: string) => void;
  onRevealPath?: (targetPath: string) => void;
  onOpenMemorySettings?: () => void;
  onClearProject?: () => void;
};

/** 插件页「上下文占用」Tab：可视化展示规则与记忆、Skills 渐进式索引与 MCP 工具的估算 Token 构成。 */
export function CodingContextBudgetSection({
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
  onOpenSkillDetail,
  onRevealPath,
  onOpenMemorySettings,
  onClearProject,
}: CodingContextBudgetSectionProps) {
  const { t } = useT();
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [skillsExpanded, setSkillsExpanded] = useState(false);
  const [mcpExpanded, setMcpExpanded] = useState(true);
  const [disabledMcpExpanded, setDisabledMcpExpanded] = useState(false);
  const [expandedServerKeys, setExpandedServerKeys] = useState<Set<string>>(() => new Set());

  if (loading && !snapshot) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" /> {t("plugins.budget.loading")}
      </p>
    );
  }

  if (error && !snapshot) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
        <p role="alert" className="m-0 text-destructive">
          {error}
        </p>
        {onRefresh && (
          <div>
            <Button type="button" size="sm" variant="outline" onClick={onRefresh}>
              {t("plugins.budget.retry")}
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (!snapshot) {
    return <p className="text-sm text-muted-foreground">{t("plugins.budget.empty")}</p>;
  }

  const rulesBudget = snapshot.rulesBudgetTokens || 10_000;
  const extensionsBudget = snapshot.extensionsBudgetTokens || 20_000;
  const totalBudget = snapshot.totalBudgetTokens || rulesBudget + extensionsBudget;
  const rulesTokens = snapshot.rules.totalTokens;
  const skillsTokens = snapshot.skills.totalTokens;
  const mcpTokens = snapshot.mcp.totalTokens;
  const combinedExtensionsTokens = skillsTokens + mcpTokens;

  const rulesRatio = rulesBudget > 0 ? rulesTokens / rulesBudget : 0;
  const extensionsRatio = extensionsBudget > 0 ? combinedExtensionsTokens / extensionsBudget : 0;
  const totalRatio = totalBudget > 0 ? snapshot.totalEstimatedTokens / totalBudget : 0;
  const isTotalOver = totalRatio >= 1;
  const isRulesOver = rulesRatio >= 1;
  const isExtensionsOver = extensionsRatio >= 1;
  const isAnyOver = isTotalOver || isRulesOver || isExtensionsOver;
  const isHighUsage =
    isAnyOver ||
    totalRatio >= 0.8 ||
    rulesRatio >= 0.85 ||
    extensionsRatio >= 0.85 ||
    snapshot.skills.truncatedCount > 0;

  const warningReasons: string[] = [];
  if (isTotalOver) {
    warningReasons.push(
      t("plugins.budget.warnTotalOver", {
        budget: formatNumber(totalBudget),
        percent: formatPercent(snapshot.totalEstimatedTokens, totalBudget),
      }),
    );
  } else if (totalRatio >= 0.8) {
    warningReasons.push(
      t("plugins.budget.warnTotalHigh", {
        budget: formatNumber(totalBudget),
        percent: formatPercent(snapshot.totalEstimatedTokens, totalBudget),
      }),
    );
  }
  if (isRulesOver) {
    warningReasons.push(t("plugins.budget.warnRulesOver", { budget: formatNumber(rulesBudget) }));
  } else if (rulesRatio >= 0.85) {
    warningReasons.push(t("plugins.budget.warnRulesHigh", { budget: formatNumber(rulesBudget) }));
  }
  if (isExtensionsOver) {
    warningReasons.push(
      t("plugins.budget.warnExtOver", { budget: formatNumber(extensionsBudget) }),
    );
  } else if (extensionsRatio >= 0.85) {
    warningReasons.push(
      t("plugins.budget.warnExtHigh", { budget: formatNumber(extensionsBudget) }),
    );
  }
  if (snapshot.skills.truncatedCount > 0) {
    warningReasons.push(
      t("plugins.budget.warnSkillsTruncated", {
        count: snapshot.skills.truncatedCount,
        budget: formatNumber(extensionsBudget),
      }),
    );
  }

  const skillsWidth =
    extensionsBudget > 0 && skillsTokens > 0
      ? Math.min(100, Math.max(1.2, (skillsTokens / extensionsBudget) * 100))
      : 0;
  const mcpWidth =
    extensionsBudget > 0 && mcpTokens > 0
      ? Math.min(
          Math.max(0, 100 - skillsWidth),
          Math.max(1.2, (mcpTokens / extensionsBudget) * 100),
        )
      : 0;

  const enabledServers = snapshot.mcp.servers.filter((item) => item.enabled);
  const disabledServers = snapshot.mcp.servers.filter((item) => !item.enabled);
  const hasEnabledSkills = snapshot.skills.enabledCount > 0;
  const visibleSkills = hasEnabledSkills
    ? snapshot.skills.items.filter((item) => item.enabled)
    : snapshot.skills.items;

  const toggleServerTools = (key: string) => {
    setExpandedServerKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="flex flex-col gap-5">
      {error && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      )}

      <Card className="gap-0 rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-base font-semibold">{t("plugins.budget.heading")}</h2>
              {snapshot.projectPath ? (
                <>
                  <Badge
                    variant="outline"
                    title={snapshot.projectPath}
                    className="border-blue-500/40 bg-blue-500/5 font-normal text-blue-600 dark:border-blue-400/40 dark:text-blue-400"
                  >
                    {t("plugins.budget.projectBadge", {
                      name: projectBasename(snapshot.projectPath),
                    })}
                  </Badge>
                  {onClearProject && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={onClearProject}
                      className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                    >
                      {t("plugins.budget.switchGlobal")}
                    </Button>
                  )}
                </>
              ) : (
                <Badge variant="outline" className="font-normal">
                  {t("plugins.budget.globalBadge")}
                </Badge>
              )}
            </div>
            <p className="m-0 text-xs text-muted-foreground">
              {snapshot.projectPath
                ? t("plugins.budget.projectDesc", { name: projectBasename(snapshot.projectPath) })
                : t("plugins.budget.globalDesc")}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end">
            <span
              className={`font-mono text-lg font-semibold tabular-nums ${
                isAnyOver
                  ? "text-status-error"
                  : isHighUsage
                    ? "text-status-warning"
                    : "text-foreground"
              }`}
            >
              {formatApproxTokens(snapshot.totalEstimatedTokens)} / {formatNumber(totalBudget)}{" "}
              tokens
            </span>
            <span className="text-[11px] text-muted-foreground">
              {t("plugins.budget.totalBudgetPercent", {
                percent: formatPercent(snapshot.totalEstimatedTokens, totalBudget),
              })}
            </span>
          </div>
        </div>

        <CardContent className="flex flex-col gap-5 px-5 py-4">
          {isHighUsage && (
            <div
              role="status"
              className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
                isAnyOver
                  ? "border-status-error/35 bg-status-error-subtle text-status-error"
                  : "border-status-warning/35 bg-status-warning-subtle text-status-warning"
              }`}
            >
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-medium">
                  {isAnyOver
                    ? t("plugins.budget.alertOverTitle")
                    : t("plugins.budget.alertHighTitle")}
                </span>
                <span>
                  {t("plugins.budget.alertAdvice", {
                    reasons: warningReasons.join(t("plugins.budget.warnJoiner")),
                  })}
                </span>
              </div>
            </div>
          )}

          {/* 进度条 1：规则与常驻记忆（上限 10K） */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">
                  {t("plugins.budget.rulesHeading")}
                </span>
                {rulesRatio >= 1 ? (
                  <Badge
                    variant="outline"
                    className="border-status-error/40 bg-status-error-subtle px-1.5 py-0 text-[10px] text-status-error"
                  >
                    {t("plugins.budget.over10k")}
                  </Badge>
                ) : rulesRatio >= 0.85 ? (
                  <Badge
                    variant="outline"
                    className="border-status-warning/40 bg-status-warning-subtle px-1.5 py-0 text-[10px] text-status-warning"
                  >
                    {t("plugins.budget.near10k")}
                  </Badge>
                ) : null}
              </div>
              <span className="font-mono tabular-nums text-muted-foreground">
                {formatApproxTokens(rulesTokens)} / {formatNumber(rulesBudget)} tokens (
                {formatPercent(rulesTokens, rulesBudget)})
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={t("plugins.budget.rulesProgressAria")}
              aria-valuemin={0}
              aria-valuemax={rulesBudget}
              aria-valuenow={rulesTokens}
              className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-blue-500 transition-[width] dark:bg-blue-400"
                style={{ width: `${barPercent(rulesTokens, rulesBudget)}%` }}
              />
            </div>
            {snapshot.projectPath && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                <span>
                  {snapshot.rules.projectTokens > 0
                    ? t("plugins.budget.projectRulesTokens", {
                        tokens: formatApproxTokens(snapshot.rules.projectTokens),
                      })
                    : t("plugins.budget.noProjectRules")}
                </span>
                <span>·</span>
                <span>
                  {t("plugins.budget.globalRulesTokens", {
                    tokens: formatApproxTokens(snapshot.rules.globalTokens),
                  })}
                </span>
              </div>
            )}
          </div>

          {/* 进度条 2：Skills 与 MCP 工具（共用上限 20K） */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">
                  {t("plugins.budget.extHeading")}
                </span>
                {extensionsRatio >= 1 ? (
                  <Badge
                    variant="outline"
                    className="border-status-error/40 bg-status-error-subtle px-1.5 py-0 text-[10px] text-status-error"
                  >
                    {t("plugins.budget.over20k")}
                  </Badge>
                ) : extensionsRatio >= 0.85 ? (
                  <Badge
                    variant="outline"
                    className="border-status-warning/40 bg-status-warning-subtle px-1.5 py-0 text-[10px] text-status-warning"
                  >
                    {t("plugins.budget.near20k")}
                  </Badge>
                ) : null}
              </div>
              <span className="font-mono tabular-nums text-muted-foreground">
                {formatApproxTokens(combinedExtensionsTokens)} / {formatNumber(extensionsBudget)}{" "}
                tokens ({formatPercent(combinedExtensionsTokens, extensionsBudget)})
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={t("plugins.budget.extProgressAria")}
              aria-valuemin={0}
              aria-valuemax={extensionsBudget}
              aria-valuenow={combinedExtensionsTokens}
              className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
            >
              {skillsWidth > 0 && (
                <div
                  className="h-full bg-emerald-600 transition-[width] dark:bg-emerald-400"
                  style={{ width: `${skillsWidth}%` }}
                />
              )}
              {mcpWidth > 0 && (
                <div
                  className="h-full bg-amber-500 transition-[width] dark:bg-amber-400"
                  style={{ width: `${mcpWidth}%` }}
                />
              )}
            </div>
          </div>

          {snapshot.mcp.unprobedEnabledServerCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-status-warning/35 bg-status-warning-subtle px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2 text-status-warning">
                <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                <span>
                  {t("plugins.budget.unprobedBanner", {
                    count: snapshot.mcp.unprobedEnabledServerCount,
                  })}
                </span>
              </div>
              {onProbeAllEnabledMcps && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={probingAllMcps}
                  onClick={onProbeAllEnabledMcps}
                >
                  {probingAllMcps ? (
                    <>
                      <Spinner aria-hidden="true" className="size-3" />{" "}
                      {t("plugins.budget.probing")}
                    </>
                  ) : (
                    <>
                      <Wrench aria-hidden="true" className="size-3" />{" "}
                      {t("plugins.page.probeAllEnabled")}
                    </>
                  )}
                </Button>
              )}
            </div>
          )}

          <div className="flex flex-col divide-y divide-border/60 border-t border-border/60 pt-1">
            {/* 分类 1：规则与常驻记忆 */}
            <BreakdownSection
              dotClass="bg-blue-500 dark:bg-blue-400"
              title={t("plugins.budget.rulesHeading")}
              tokens={rulesTokens}
              budget={rulesBudget}
              extraNote={
                snapshot.projectPath
                  ? t("plugins.budget.rulesExtraNote", {
                      project: formatNumber(snapshot.rules.projectTokens),
                      global: formatNumber(snapshot.rules.globalTokens),
                    })
                  : undefined
              }
              toggleLabel={
                rulesExpanded
                  ? t("plugins.budget.collapseDetails")
                  : t("plugins.budget.expandDetails", { count: snapshot.rules.items.length })
              }
              expanded={rulesExpanded}
              onExpandedChange={setRulesExpanded}
            >
              {snapshot.rules.items.length === 0 ? (
                <p className="m-0 py-2 text-xs text-muted-foreground">
                  {t("plugins.budget.rulesEmpty")}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {snapshot.rules.items.map((rule) => (
                    <RuleRow
                      key={rule.id}
                      rule={rule}
                      onRevealPath={onRevealPath}
                      onOpenMemorySettings={onOpenMemorySettings}
                    />
                  ))}
                </ul>
              )}
            </BreakdownSection>

            {/* 分类 2：Skills 渐进式索引 */}
            <BreakdownSection
              dotClass="bg-emerald-600 dark:bg-emerald-400"
              title={t("plugins.budget.skillsHeading")}
              tokens={skillsTokens}
              budget={extensionsBudget}
              extraNote={
                snapshot.skills.truncatedCount > 0
                  ? t("plugins.budget.skillsExtraTruncated", {
                      included: snapshot.skills.includedCount,
                      enabled: snapshot.skills.enabledCount,
                      truncated: snapshot.skills.truncatedCount,
                    })
                  : t("plugins.budget.skillsExtraNormal", {
                      included: snapshot.skills.includedCount,
                      full: formatNumber(snapshot.skills.enabledFullTokens),
                    })
              }
              toggleLabel={
                skillsExpanded
                  ? t("plugins.budget.collapseDetails")
                  : t("plugins.budget.expandDetails", {
                      count: snapshot.skills.enabledCount || snapshot.skills.totalCount,
                    })
              }
              expanded={skillsExpanded}
              onExpandedChange={setSkillsExpanded}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/65 bg-background px-3 py-2 text-xs text-muted-foreground">
                <span>
                  {t("plugins.budget.skillsQuotaNote", {
                    used: formatApproxTokens(snapshot.skills.totalTokens),
                    budget: formatApproxTokens(snapshot.skills.budgetTokens),
                    extBudget: formatNumber(extensionsBudget),
                  })}
                </span>
                <span className="font-mono tabular-nums">
                  {t("plugins.budget.skillsFullRef", {
                    tokens: formatApproxTokens(snapshot.skills.enabledFullTokens),
                  })}
                </span>
              </div>

              {visibleSkills.length === 0 ? (
                <p className="m-0 py-2 text-xs text-muted-foreground">
                  {t("plugins.budget.skillsEmpty")}
                </p>
              ) : (
                <>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {visibleSkills.map((skill) => (
                      <SkillRow
                        key={skill.id}
                        skill={skill}
                        busy={busySkillIds.has(skill.id)}
                        onToggleSkill={onToggleSkill}
                        onOpenDetail={onOpenSkillDetail}
                      />
                    ))}
                  </ul>
                  {hasEnabledSkills &&
                    snapshot.skills.totalCount > snapshot.skills.enabledCount && (
                      <p className="m-0 pt-1 text-xs text-muted-foreground">
                        {t("plugins.budget.skillsDisabledNote", {
                          count: snapshot.skills.totalCount - snapshot.skills.enabledCount,
                        })}
                      </p>
                    )}
                </>
              )}
            </BreakdownSection>

            {/* 分类 3：MCP 工具 */}
            <BreakdownSection
              dotClass="bg-amber-500 dark:bg-amber-400"
              title={t("plugins.context.cat.mcp")}
              tokens={mcpTokens}
              budget={extensionsBudget}
              extraNote={t("plugins.budget.mcpExtraNote", {
                probed: snapshot.mcp.probedEnabledServerCount,
                enabled: snapshot.mcp.enabledServerCount,
                tools: snapshot.mcp.totalToolCount,
              })}
              toggleLabel={
                mcpExpanded
                  ? t("plugins.budget.collapseDetails")
                  : t("plugins.budget.expandDetails", { count: enabledServers.length })
              }
              expanded={mcpExpanded}
              onExpandedChange={setMcpExpanded}
              headerAction={
                onProbeAllEnabledMcps ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={probingAllMcps || enabledServers.length === 0}
                    onClick={onProbeAllEnabledMcps}
                    className="h-6 px-2 text-xs"
                  >
                    {probingAllMcps ? (
                      <Spinner aria-hidden="true" className="size-3" />
                    ) : (
                      <RefreshCw aria-hidden="true" className="size-3" />
                    )}
                    {t("plugins.budget.probeAllShort")}
                  </Button>
                ) : undefined
              }
            >
              {enabledServers.length === 0 ? (
                <p className="m-0 py-2 text-xs text-muted-foreground">
                  {t("plugins.budget.mcpEmpty")}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {enabledServers.map((server) => {
                    const isReadOnlyCli = Boolean(server.readOnly || server.source === "cli");
                    const canProbeRow =
                      server.source === "builtin"
                        ? Boolean(server.builtinId && onProbeBuiltin)
                        : server.source === "external"
                          ? Boolean(onProbeExternal)
                          : server.transport === "stdio" && Boolean(onProbeCli);
                    return (
                      <McpServerRow
                        key={server.key}
                        server={server}
                        expanded={expandedServerKeys.has(server.key)}
                        probing={probingIds.has(server.key)}
                        busy={
                          server.source === "builtin" && server.builtinId
                            ? busyBuiltinIds.has(server.builtinId)
                            : server.source === "external"
                              ? busyExternalIds.has(server.id)
                              : false
                        }
                        onToggleExpand={() => toggleServerTools(server.key)}
                        onProbe={
                          canProbeRow
                            ? () => {
                                if (server.source === "builtin" && server.builtinId) {
                                  onProbeBuiltin?.(server.builtinId);
                                } else if (server.source === "external") {
                                  onProbeExternal?.(server.id);
                                } else if (server.source === "cli") {
                                  onProbeCli?.(server.id);
                                }
                              }
                            : undefined
                        }
                        onToggleEnabled={
                          isReadOnlyCli
                            ? undefined
                            : (checked) => {
                                if (server.source === "builtin" && server.builtinId) {
                                  onToggleBuiltin?.(server.builtinId, checked);
                                } else if (server.source === "external") {
                                  onToggleExternal?.(server.id, checked);
                                }
                              }
                        }
                        onRevealPath={onRevealPath}
                      />
                    );
                  })}
                </ul>
              )}

              {disabledServers.length > 0 && (
                <Collapsible
                  open={disabledMcpExpanded}
                  onOpenChange={setDisabledMcpExpanded}
                  className="pt-1"
                >
                  <CollapsibleTrigger className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
                    <ChevronRight
                      aria-hidden="true"
                      className={`size-3.5 transition-transform ${disabledMcpExpanded ? "rotate-90" : ""}`}
                    />
                    <span>
                      {t("plugins.budget.disabledMcpTrigger", { count: disabledServers.length })}
                    </span>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-1.5">
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                      {disabledServers.map((server) => {
                        const isReadOnlyCli = Boolean(server.readOnly || server.source === "cli");
                        return (
                          <McpServerRow
                            key={server.key}
                            server={server}
                            expanded={expandedServerKeys.has(server.key)}
                            probing={probingIds.has(server.key)}
                            busy={
                              server.source === "builtin" && server.builtinId
                                ? busyBuiltinIds.has(server.builtinId)
                                : server.source === "external"
                                  ? busyExternalIds.has(server.id)
                                  : false
                            }
                            onToggleExpand={() => toggleServerTools(server.key)}
                            onToggleEnabled={
                              isReadOnlyCli
                                ? undefined
                                : (checked) => {
                                    if (server.source === "builtin" && server.builtinId) {
                                      onToggleBuiltin?.(server.builtinId, checked);
                                    } else if (server.source === "external") {
                                      onToggleExternal?.(server.id, checked);
                                    }
                                  }
                            }
                            onRevealPath={onRevealPath}
                          />
                        );
                      })}
                    </ul>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </BreakdownSection>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function BreakdownSection({
  dotClass,
  title,
  tokens,
  budget,
  extraNote,
  toggleLabel,
  expanded,
  onExpandedChange,
  headerAction,
  children,
}: {
  dotClass: string;
  title: string;
  tokens: number;
  budget: number;
  extraNote?: string;
  toggleLabel: string;
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Collapsible
      open={expanded}
      onOpenChange={onExpandedChange}
      className="py-3 first:pt-2 last:pb-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${dotClass}`} />
          <span className="font-medium text-foreground">{title}</span>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            ({formatApproxTokens(tokens)} tokens)
          </span>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {formatPercent(tokens, budget)}
          </span>
          {extraNote && (
            <span className="truncate text-xs text-muted-foreground">· {extraNote}</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {headerAction}
          <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-accent">
            <span>{toggleLabel}</span>
            {expanded ? (
              <ChevronDown aria-hidden="true" className="size-3.5" />
            ) : (
              <ChevronRight aria-hidden="true" className="size-3.5" />
            )}
          </CollapsibleTrigger>
        </div>
      </div>

      <CollapsibleContent className="flex flex-col gap-2 pt-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function RuleRow({
  rule,
  onRevealPath,
  onOpenMemorySettings,
}: {
  rule: ContextRuleItem;
  onRevealPath?: (targetPath: string) => void;
  onOpenMemorySettings?: () => void;
}) {
  const { t } = useT();
  const rulePath = rule.path;
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg border border-border/65 bg-background px-3 py-2">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {rule.kind === "sololab-memory" ? (
            <Brain
              aria-hidden="true"
              className="size-3.5 shrink-0 text-blue-500 dark:text-blue-400"
            />
          ) : (
            <FileText aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className={`text-sm font-medium ${rule.enabled ? "" : "opacity-60"}`}>
            {rule.name}
          </span>
          <Badge
            variant="outline"
            className={`px-1.5 py-0 text-[10px] font-normal ${
              rule.kind === "project-rule"
                ? "border-blue-500/40 text-blue-600 dark:border-blue-400/40 dark:text-blue-400"
                : ""
            }`}
          >
            {rule.sourceLabel}
          </Badge>
          {!rule.enabled && (
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">
              {t("plugins.context.popover.paused")}
            </Badge>
          )}
          {rule.truncated && (
            <Badge
              variant="outline"
              className="border-status-warning/40 bg-status-warning-subtle px-1.5 py-0 text-[10px] text-status-warning"
            >
              {t("plugins.budget.ruleTruncatedBadge", {
                max: formatNumber(rule.maxTokens ?? 10_000),
              })}
            </Badge>
          )}
        </div>
        {rule.path ? (
          <code
            data-selectable
            title={rule.path}
            className="truncate font-mono text-[11px] text-muted-foreground"
          >
            {shortenHome(rule.path)}
            {rule.summary ? ` · ${rule.summary}` : ""}
          </code>
        ) : (
          <span className="truncate text-xs text-muted-foreground">{rule.summary}</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span className="font-mono text-xs tabular-nums text-foreground">
          {formatApproxTokens(rule.tokens)}
        </span>
        {rule.kind === "sololab-memory" && onOpenMemorySettings && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={onOpenMemorySettings}
            title={t("plugins.budget.manageMemoryTitle")}
          >
            <ExternalLink aria-hidden="true" className="size-3" />{" "}
            {t("plugins.budget.manageMemory")}
          </Button>
        )}
        {rulePath && onRevealPath && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t("plugins.skillDialog.revealFileAria", { path: rule.name })}
            title={t("plugins.skillDialog.revealFileAria", { path: rulePath })}
            onClick={() => onRevealPath(rulePath)}
          >
            <FolderOpen aria-hidden="true" className="size-3.5" />
          </Button>
        )}
      </div>
    </li>
  );
}

function SkillRow({
  skill,
  busy,
  onToggleSkill,
  onOpenDetail,
}: {
  skill: ContextSkillItem;
  busy: boolean;
  onToggleSkill?: (id: string, enabled: boolean) => void;
  onOpenDetail?: (id: string) => void;
}) {
  const { t } = useT();
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-accent/55">
      <button
        type="button"
        onClick={() => onOpenDetail?.(skill.id)}
        className={`flex min-w-0 flex-1 items-center gap-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          skill.enabled ? "" : "opacity-55"
        } ${onOpenDetail ? "cursor-pointer" : "cursor-default"}`}
      >
        <Sparkles
          aria-hidden="true"
          className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
        />
        <span className="shrink-0 text-sm font-medium text-foreground">/{skill.name}</span>
        {skill.truncated && (
          <Badge
            variant="outline"
            className="shrink-0 border-status-warning/40 bg-status-warning-subtle px-1.5 py-0 text-[10px] text-status-warning"
          >
            {t("plugins.budget.skillTruncatedBadge")}
          </Badge>
        )}
        {skill.deduplicated && (
          <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px] font-normal">
            {t("plugins.budget.skillDeduplicatedBadge")}
          </Badge>
        )}
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {skill.description || skill.dirName}
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-2.5">
        <div
          className="flex items-center gap-1.5 font-mono text-xs tabular-nums"
          title={t("plugins.skills.tokensTitleWithFull", {
            index: skill.indexTokens,
            full: skill.fullTokens,
          })}
        >
          <span className="text-foreground">
            {t("plugins.budget.skillIndexTokens", {
              tokens: formatApproxTokens(skill.indexTokens),
            })}
          </span>
          <span className="text-muted-foreground">
            {t("plugins.budget.skillFullTokens", { tokens: formatApproxTokens(skill.fullTokens) })}
          </span>
        </div>
        {onToggleSkill && (
          <Switch
            aria-label={t("plugins.skills.enableAria", { name: skill.name })}
            checked={skill.enabled}
            disabled={busy}
            onCheckedChange={(checked) => onToggleSkill(skill.id, checked)}
          />
        )}
      </div>
    </li>
  );
}

function McpServerRow({
  server,
  expanded,
  probing,
  busy,
  onToggleExpand,
  onProbe,
  onToggleEnabled,
  onRevealPath,
}: {
  server: ContextMcpServerItem;
  expanded: boolean;
  probing: boolean;
  busy: boolean;
  onToggleExpand: () => void;
  onProbe?: () => void;
  onToggleEnabled?: (enabled: boolean) => void;
  onRevealPath?: (targetPath: string) => void;
}) {
  const { t } = useT();
  const canExpand = server.probed && server.tools.length > 0;
  const isCli = server.source === "cli" || Boolean(server.readOnly);
  const configPath = server.configPath;

  return (
    <li
      className={`overflow-hidden rounded-lg border border-border/65 bg-background transition-colors ${
        server.enabled ? "" : "opacity-65"
      }`}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          disabled={!canExpand}
          onClick={onToggleExpand}
          className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default enabled:cursor-pointer"
        >
          {canExpand ? (
            <ChevronRight
              aria-hidden="true"
              className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${
                expanded ? "rotate-90" : ""
              }`}
            />
          ) : isCli ? (
            <Terminal aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <Plug aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate text-sm font-medium text-foreground">{server.name}</span>
          {server.source === "cli" ? (
            <Badge
              variant="outline"
              className="shrink-0 border-status-progress/30 bg-status-progress-subtle px-1.5 py-0 text-[10px] font-normal text-status-progress"
            >
              {t("plugins.budget.sourceCli", {
                source: server.sourceLabel || "CLI",
              })}
            </Badge>
          ) : (
            <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px] font-normal">
              {server.source === "builtin"
                ? t("plugins.budget.sourceBuiltin")
                : t("plugins.budget.sourceExternal")}
            </Badge>
          )}
          <span className="truncate text-xs text-muted-foreground">
            {server.probed
              ? t("plugins.context.popover.serverToolsCount", { count: server.toolCount })
              : isCli && server.enabled && server.transport !== "stdio"
                ? t("plugins.budget.serverCliManaged")
                : server.enabled
                  ? t("plugins.budget.serverPendingProbe")
                  : t("plugins.budget.serverNotProbed")}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          {!server.probed && server.enabled && onProbe && (
            <Button type="button" size="xs" variant="outline" disabled={probing} onClick={onProbe}>
              {probing ? (
                <Spinner aria-hidden="true" className="size-3" />
              ) : (
                t("plugins.budget.probeBtn")
              )}
            </Button>
          )}
          {server.probed && onProbe && (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t("plugins.budget.reprobeAria", { name: server.name })}
              title={t("plugins.budget.reprobeTitle")}
              disabled={probing}
              onClick={onProbe}
            >
              {probing ? (
                <Spinner aria-hidden="true" className="size-3" />
              ) : (
                <RefreshCw aria-hidden="true" className="size-3" />
              )}
            </Button>
          )}
          <span className="min-w-14 text-right font-mono text-xs tabular-nums text-foreground">
            {server.probed ? formatApproxTokens(server.tokens) : "—"}
          </span>
          {isCli ? (
            configPath && onRevealPath ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                title={t("plugins.cli.revealConfigTitle", { path: configPath })}
                onClick={() => onRevealPath(configPath)}
                className="h-6 gap-0.5 px-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <span>{t("plugins.cli.revealConfigBtn")}</span>
                <ArrowUpRight aria-hidden="true" className="size-3" />
              </Button>
            ) : (
              <span className="px-1.5 text-[11px] text-muted-foreground">
                {t("plugins.cli.readOnlyTag")}
              </span>
            )
          ) : (
            onToggleEnabled && (
              <Switch
                aria-label={t("plugins.budget.enableMcpAria", { name: server.name })}
                checked={server.enabled}
                disabled={busy}
                onCheckedChange={onToggleEnabled}
              />
            )
          )}
        </div>
      </div>

      {expanded && canExpand && (
        <div className="border-t border-border/60 bg-surface-elevated/45 px-3 py-2">
          <ul className="m-0 flex max-h-56 list-none flex-col gap-1 overflow-y-auto p-0">
            {server.tools.map((tool) => (
              <li
                key={tool.name}
                className="flex items-center justify-between gap-2 rounded-md px-1.5 py-0.5 text-xs hover:bg-accent/60"
                title={tool.description || tool.title || tool.name}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <code data-selectable className="shrink-0 font-mono text-[11px] text-foreground">
                    {tool.name}
                  </code>
                  {(tool.title || tool.description) && (
                    <span className="min-w-0 truncate text-[11px] text-muted-foreground">
                      {tool.title && tool.title !== tool.name ? tool.title : tool.description}
                    </span>
                  )}
                </div>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                  {tool.estimatedTokens !== undefined
                    ? formatApproxTokens(tool.estimatedTokens)
                    : "—"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}
