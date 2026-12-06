import type {
  BuiltinMcpId,
  ContextBudgetSnapshot,
  ContextMcpServerItem,
  ContextRuleItem,
  ContextSkillItem,
} from "@sololab/desktop/api";
import {
  AlertTriangle,
  Brain,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Plug,
  RefreshCw,
  Sparkles,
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

function shortenHome(targetPath: string): string {
  return targetPath.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

function formatNumber(value: number): string {
  return Math.max(0, Math.round(value)).toLocaleString("en-US");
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
  onToggleBuiltin,
  onToggleExternal,
  onToggleSkill,
  onOpenSkillDetail,
  onRevealPath,
  onOpenMemorySettings,
  onClearProject,
}: CodingContextBudgetSectionProps) {
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [skillsExpanded, setSkillsExpanded] = useState(false);
  const [mcpExpanded, setMcpExpanded] = useState(true);
  const [disabledMcpExpanded, setDisabledMcpExpanded] = useState(false);
  const [expandedServerKeys, setExpandedServerKeys] = useState<Set<string>>(() => new Set());

  if (loading && !snapshot) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" /> 正在统计上下文 Token 占用…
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
              重试统计
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (!snapshot) {
    return <p className="text-sm text-muted-foreground">暂无上下文占用数据，请稍后刷新重试。</p>;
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
      `总估算占用已超出 ${formatNumber(totalBudget)} tokens 上限（${formatPercent(snapshot.totalEstimatedTokens, totalBudget)}）`,
    );
  } else if (totalRatio >= 0.8) {
    warningReasons.push(
      `总估算占用已达 ${formatNumber(totalBudget)} tokens 上限的 ${formatPercent(snapshot.totalEstimatedTokens, totalBudget)}`,
    );
  }
  if (isRulesOver) {
    warningReasons.push(`规则与常驻记忆已超出 ${formatNumber(rulesBudget)} tokens 上限`);
  } else if (rulesRatio >= 0.85) {
    warningReasons.push(`规则与常驻记忆接近 ${formatNumber(rulesBudget)} tokens 上限`);
  }
  if (isExtensionsOver) {
    warningReasons.push(
      `Skills 与 MCP 工具合计已超出 ${formatNumber(extensionsBudget)} tokens 上限`,
    );
  } else if (extensionsRatio >= 0.85) {
    warningReasons.push(`Skills 与 MCP 工具接近 ${formatNumber(extensionsBudget)} tokens 上限`);
  }
  if (snapshot.skills.truncatedCount > 0) {
    warningReasons.push(
      `已自动略过靠后的 ${snapshot.skills.truncatedCount} 个 Skill（防止超出 ${formatNumber(extensionsBudget)} tokens 共享预算）`,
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

      <Card className="gap-0 border-border bg-card py-0 ring-0">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-base font-semibold">上下文定制项 Token 估算</h2>
              {snapshot.projectPath ? (
                <>
                  <Badge
                    variant="outline"
                    title={snapshot.projectPath}
                    className="border-blue-500/40 bg-blue-500/5 font-normal text-blue-600 dark:border-blue-400/40 dark:text-blue-400"
                  >
                    项目：{projectBasename(snapshot.projectPath)}
                  </Badge>
                  {onClearProject && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={onClearProject}
                      className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                    >
                      切回全局
                    </Button>
                  )}
                </>
              ) : (
                <Badge variant="outline" className="font-normal">
                  全局配置（不含项目规则）
                </Badge>
              )}
            </div>
            <p className="m-0 text-xs text-muted-foreground">
              {snapshot.projectPath
                ? `已叠加「${projectBasename(snapshot.projectPath)}」项目内的 AGENTS.md / CLAUDE.md 等规则；支持按需懒加载工具的 Agent 实际单轮注入开销会更低。`
                : "仅统计全局规则、常驻记忆、Skills 索引与 MCP 工具；要查看单个项目 AGENTS.md 的叠加占用，请在左侧项目列表菜单点击「查看上下文占用」。"}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end">
            <span
              className={`font-mono text-lg font-semibold tabular-nums ${
                isAnyOver
                  ? "text-destructive"
                  : isHighUsage
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-foreground"
              }`}
            >
              {formatApproxTokens(snapshot.totalEstimatedTokens)} / {formatNumber(totalBudget)}{" "}
              tokens
            </span>
            <span className="text-[11px] text-muted-foreground">
              已占总预算 {formatPercent(snapshot.totalEstimatedTokens, totalBudget)}
            </span>
          </div>
        </div>

        <CardContent className="flex flex-col gap-5 px-5 py-4">
          {isHighUsage && (
            <div
              role="status"
              className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
                isAnyOver
                  ? "border-destructive/40 bg-destructive/10 text-destructive"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              }`}
            >
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-medium">
                  {isAnyOver ? "上下文定制项占用已超限" : "上下文定制项占用偏高"}
                </span>
                <span>
                  {warningReasons.join("；")}。建议精简规则正文，或停用低频 MCP 服务与 Skill
                  以保留更多对话上下文。
                </span>
              </div>
            </div>
          )}

          {/* 进度条 1：规则与常驻记忆（上限 10K） */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">规则与常驻记忆</span>
                {rulesRatio >= 1 ? (
                  <Badge
                    variant="outline"
                    className="border-destructive/50 px-1.5 py-0 text-[10px] text-destructive"
                  >
                    已超 10K 上限
                  </Badge>
                ) : rulesRatio >= 0.85 ? (
                  <Badge
                    variant="outline"
                    className="border-amber-600/50 px-1.5 py-0 text-[10px] text-amber-600 dark:border-amber-400/50 dark:text-amber-400"
                  >
                    接近 10K 上限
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
              aria-label="规则与常驻记忆估算占用"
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
                    ? `本项目规则 ${formatApproxTokens(snapshot.rules.projectTokens)} tokens`
                    : "当前项目未检测到规则文件"}
                </span>
                <span>·</span>
                <span>全局规则与记忆 {formatApproxTokens(snapshot.rules.globalTokens)} tokens</span>
              </div>
            )}
          </div>

          {/* 进度条 2：Skills 与 MCP 工具（共用上限 20K） */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">Skills 与 MCP 工具</span>
                {extensionsRatio >= 1 ? (
                  <Badge
                    variant="outline"
                    className="border-destructive/50 px-1.5 py-0 text-[10px] text-destructive"
                  >
                    已超 20K 上限
                  </Badge>
                ) : extensionsRatio >= 0.85 ? (
                  <Badge
                    variant="outline"
                    className="border-amber-600/50 px-1.5 py-0 text-[10px] text-amber-600 dark:border-amber-400/50 dark:text-amber-400"
                  >
                    接近 20K 上限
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
              aria-label="Skills 与 MCP 工具估算占用"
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
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                <span>
                  还有 {snapshot.mcp.unprobedEnabledServerCount} 个已启用的 MCP
                  尚未检测工具定义，暂未计入上方 MCP 占用。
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
                      <Spinner aria-hidden="true" className="size-3" /> 检测中…
                    </>
                  ) : (
                    <>
                      <Wrench aria-hidden="true" className="size-3" /> 检测全部已启用 MCP
                    </>
                  )}
                </Button>
              )}
            </div>
          )}

          <div className="flex flex-col divide-y divide-border/70 border-t border-border/70 pt-1">
            {/* 分类 1：规则与常驻记忆 */}
            <BreakdownSection
              dotClass="bg-blue-500 dark:bg-blue-400"
              title="规则与常驻记忆"
              tokens={rulesTokens}
              budget={rulesBudget}
              extraNote={
                snapshot.projectPath
                  ? `本项目 ~${formatNumber(snapshot.rules.projectTokens)} · 全局 ~${formatNumber(snapshot.rules.globalTokens)} tokens`
                  : undefined
              }
              toggleLabel={
                rulesExpanded ? "收起明细" : `展开 ${snapshot.rules.items.length} 项明细`
              }
              expanded={rulesExpanded}
              onExpandedChange={setRulesExpanded}
            >
              {snapshot.rules.items.length === 0 ? (
                <p className="m-0 py-2 text-xs text-muted-foreground">
                  暂未检测到常驻记忆或项目 / 本机全局规则文件。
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
              title="Skills 渐进式索引"
              tokens={skillsTokens}
              budget={extensionsBudget}
              extraNote={
                snapshot.skills.truncatedCount > 0
                  ? `${snapshot.skills.includedCount}/${snapshot.skills.enabledCount} 纳入索引 · ${snapshot.skills.truncatedCount} 个超出 20K 共享预算已略过`
                  : `${snapshot.skills.includedCount} 个已启用 · 触发后读取全文共约 ${formatNumber(snapshot.skills.enabledFullTokens)} tokens`
              }
              toggleLabel={
                skillsExpanded
                  ? "收起明细"
                  : `展开 ${snapshot.skills.enabledCount || snapshot.skills.totalCount} 项明细`
              }
              expanded={skillsExpanded}
              onExpandedChange={setSkillsExpanded}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/35 px-3 py-2 text-xs text-muted-foreground">
                <span>
                  Skill 可用额度：{formatApproxTokens(snapshot.skills.totalTokens)} /{" "}
                  {formatApproxTokens(snapshot.skills.budgetTokens)} tokens（与 MCP 共用{" "}
                  {formatNumber(extensionsBudget)} tokens 上限；超出时自动略过靠后的 Skill）
                </span>
                <span className="font-mono tabular-nums">
                  全文参考 {formatApproxTokens(snapshot.skills.enabledFullTokens)} tokens
                </span>
              </div>

              {visibleSkills.length === 0 ? (
                <p className="m-0 py-2 text-xs text-muted-foreground">
                  还没有安装任何全局 Skill（~/.agents/skills/）。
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
                        另有 {snapshot.skills.totalCount - snapshot.skills.enabledCount} 个已停用
                        Skill 未计入
                      </p>
                    )}
                </>
              )}
            </BreakdownSection>

            {/* 分类 3：MCP 工具 */}
            <BreakdownSection
              dotClass="bg-amber-500 dark:bg-amber-400"
              title="MCP 工具"
              tokens={mcpTokens}
              budget={extensionsBudget}
              extraNote={`${snapshot.mcp.probedEnabledServerCount}/${snapshot.mcp.enabledServerCount} 服务已检测 · 共 ${snapshot.mcp.totalToolCount} 个工具`}
              toggleLabel={mcpExpanded ? "收起明细" : `展开 ${enabledServers.length} 项明细`}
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
                    检测全部
                  </Button>
                ) : undefined
              }
            >
              {enabledServers.length === 0 ? (
                <p className="m-0 py-2 text-xs text-muted-foreground">当前没有启用的 MCP 服务。</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {enabledServers.map((server) => (
                    <McpServerRow
                      key={server.key}
                      server={server}
                      expanded={expandedServerKeys.has(server.key)}
                      probing={probingIds.has(server.key)}
                      busy={
                        server.source === "builtin" && server.builtinId
                          ? busyBuiltinIds.has(server.builtinId)
                          : busyExternalIds.has(server.id)
                      }
                      onToggleExpand={() => toggleServerTools(server.key)}
                      onProbe={() => {
                        if (server.source === "builtin" && server.builtinId) {
                          onProbeBuiltin?.(server.builtinId);
                        } else if (server.source === "external") {
                          onProbeExternal?.(server.id);
                        }
                      }}
                      onToggleEnabled={(checked) => {
                        if (server.source === "builtin" && server.builtinId) {
                          onToggleBuiltin?.(server.builtinId, checked);
                        } else if (server.source === "external") {
                          onToggleExternal?.(server.id, checked);
                        }
                      }}
                    />
                  ))}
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
                    <span>查看 {disabledServers.length} 个已停用的 MCP 服务（不计入占用）</span>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-1.5">
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                      {disabledServers.map((server) => (
                        <McpServerRow
                          key={server.key}
                          server={server}
                          expanded={expandedServerKeys.has(server.key)}
                          probing={probingIds.has(server.key)}
                          busy={
                            server.source === "builtin" && server.builtinId
                              ? busyBuiltinIds.has(server.builtinId)
                              : busyExternalIds.has(server.id)
                          }
                          onToggleExpand={() => toggleServerTools(server.key)}
                          onToggleEnabled={(checked) => {
                            if (server.source === "builtin" && server.builtinId) {
                              onToggleBuiltin?.(server.builtinId, checked);
                            } else if (server.source === "external") {
                              onToggleExternal?.(server.id, checked);
                            }
                          }}
                        />
                      ))}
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
  const rulePath = rule.path;
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/25 px-3 py-2">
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
              已暂停
            </Badge>
          )}
          {rule.truncated && (
            <Badge
              variant="outline"
              className="border-amber-600/50 px-1.5 py-0 text-[10px] text-amber-600 dark:border-amber-400/50 dark:text-amber-400"
            >
              超 {formatNumber(rule.maxTokens ?? 10_000)} tokens 已截断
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
            title="前往设置管理个人记忆"
          >
            <ExternalLink aria-hidden="true" className="size-3" /> 管理记忆
          </Button>
        )}
        {rulePath && onRevealPath && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={`在 Finder 中显示 ${rule.name}`}
            title={`在 Finder 中显示 ${rulePath}`}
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
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-muted/50">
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
            className="shrink-0 border-amber-600/50 px-1.5 py-0 text-[10px] text-amber-600 dark:border-amber-400/50 dark:text-amber-400"
          >
            超限已略过
          </Badge>
        )}
        {skill.deduplicated && (
          <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px] font-normal">
            同名已去重
          </Badge>
        )}
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {skill.description || skill.dirName}
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-2.5">
        <div
          className="flex items-center gap-1.5 font-mono text-xs tabular-nums"
          title={`索引占用约 ${skill.indexTokens} tokens · 触发后读取 SKILL.md 全文约 ${skill.fullTokens} tokens`}
        >
          <span className="text-foreground">索引 {formatApproxTokens(skill.indexTokens)}</span>
          <span className="text-muted-foreground">
            / 全文 {formatApproxTokens(skill.fullTokens)}
          </span>
        </div>
        {onToggleSkill && (
          <Switch
            aria-label={`启用 Skill ${skill.name}`}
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
}: {
  server: ContextMcpServerItem;
  expanded: boolean;
  probing: boolean;
  busy: boolean;
  onToggleExpand: () => void;
  onProbe?: () => void;
  onToggleEnabled?: (enabled: boolean) => void;
}) {
  const canExpand = server.probed && server.tools.length > 0;
  return (
    <li
      className={`rounded-lg border border-border/70 bg-muted/25 transition-colors ${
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
          ) : (
            <Plug aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate text-sm font-medium text-foreground">{server.name}</span>
          <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px] font-normal">
            {server.source === "builtin" ? "内置" : "外部"}
          </Badge>
          <span className="truncate text-xs text-muted-foreground">
            {server.probed ? `${server.toolCount} 个工具` : server.enabled ? "待检测" : "未检测"}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          {!server.probed && server.enabled && onProbe && (
            <Button type="button" size="xs" variant="outline" disabled={probing} onClick={onProbe}>
              {probing ? <Spinner aria-hidden="true" className="size-3" /> : "检测"}
            </Button>
          )}
          {server.probed && onProbe && (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={`重新检测 ${server.name}`}
              title="重新检测工具与 Token"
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
          {onToggleEnabled && (
            <Switch
              aria-label={`启用 MCP ${server.name}`}
              checked={server.enabled}
              disabled={busy}
              onCheckedChange={onToggleEnabled}
            />
          )}
        </div>
      </div>

      {expanded && canExpand && (
        <div className="border-t border-border/60 bg-background/50 px-3 py-2">
          <ul className="m-0 flex max-h-56 list-none flex-col gap-1 overflow-y-auto p-0">
            {server.tools.map((tool) => (
              <li
                key={tool.name}
                className="flex items-center justify-between gap-2 rounded px-1.5 py-0.5 text-xs hover:bg-muted/50"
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
