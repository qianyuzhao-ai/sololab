import type {
  BuiltinMcpId,
  BuiltinMcpInfo,
  ExternalMcpServer,
  ExternalMcpServerInput,
  ExternalMcpTransport,
  McpKeyValue,
  McpProbeResult,
} from "@sololab/desktop/api";
import { Check, Copy, ExternalLink, Eye, EyeOff, Plug, Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { TextField } from "../../components/text-field.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { findLocalMcp } from "../../lib/coding/local-mcps.ts";
import {
  buildExternalAppConfig,
  draftToExternalMcpInput,
  EXTERNAL_APP_TARGETS,
  type ExternalAppTargetId,
  type ExternalMcpFormDraft,
  emptyExternalMcpDraft,
  externalMcpToDraft,
  parseMcpJsonImport,
  validateExternalMcpDraft,
} from "../../lib/coding/mcp-plugins.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { McpMentionIcon } from "./coding-mention-menu.tsx";

const JSON_IMPORT_PLACEHOLDER = `{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": {
        "GITHUB_PERSONAL_ACCESS_TOKEN": "ghp_xxx"
      }
    },
    "remote-docs": {
      "type": "http",
      "url": "https://example.com/mcp",
      "headers": {
        "Authorization": "Bearer xxx"
      }
    }
  }
}`;

function useCopyState() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copy = (key: string, text: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedKey(key);
        setTimeout(() => {
          setCopiedKey((current) => (current === key ? null : current));
        }, 1500);
      })
      .catch(() => {});
  };
  return { copiedKey, copy };
}

/** 暴露 SoloLab 内置 MCP 给其他应用（Cursor / Claude Code / Codex / Antigravity / VS Code / Claude Desktop）。 */
export function ExposeMcpDialog({
  open,
  onOpenChange,
  builtins,
  initialSelectedIds,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  builtins: readonly BuiltinMcpInfo[];
  initialSelectedIds?: readonly BuiltinMcpId[];
}) {
  const [selectedIds, setSelectedIds] = useState<BuiltinMcpId[]>([]);
  const [target, setTarget] = useState<ExternalAppTargetId>("generic");
  const { copiedKey, copy } = useCopyState();
  const targetSelectId = useId();

  useEffect(() => {
    if (!open) return;
    if (initialSelectedIds && initialSelectedIds.length > 0) {
      setSelectedIds([...initialSelectedIds]);
      return;
    }
    const runningIds = builtins.filter((item) => item.running && item.url).map((item) => item.id);
    setSelectedIds(runningIds.length > 0 ? runningIds : builtins.map((item) => item.id));
  }, [builtins, initialSelectedIds, open]);

  const selectedSpecs = useMemo(() => {
    const byId = new Map(builtins.map((item) => [item.id, item]));
    return selectedIds
      .map((id) => {
        const entry = byId.get(id);
        return entry?.url ? { id, url: entry.url } : null;
      })
      .filter((item): item is { id: BuiltinMcpId; url: string } => item !== null);
  }, [builtins, selectedIds]);

  const targetInfo =
    EXTERNAL_APP_TARGETS.find((item) => item.id === target) ?? EXTERNAL_APP_TARGETS[0];
  const generatedConfig = useMemo(
    () => buildExternalAppConfig(target, selectedSpecs),
    [selectedSpecs, target],
  );

  const toggleId = (id: BuiltinMcpId, checked: boolean) => {
    setSelectedIds((prev) => {
      if (checked) return prev.includes(id) ? prev : [...prev, id];
      return prev.filter((item) => item !== id);
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="m"
      title="接入其他应用"
      description="SoloLab 运行期间会在本机 127.0.0.1 提供标准 Streamable HTTP MCP，可直接粘贴到其他 AI 应用使用。"
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
          <Button
            type="button"
            disabled={!generatedConfig}
            onClick={() => copy("config", generatedConfig)}
          >
            {copiedKey === "config" ? (
              <>
                <Check aria-hidden="true" /> 已复制配置
              </>
            ) : (
              <>
                <Copy aria-hidden="true" /> 复制配置
              </>
            )}
          </Button>
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-muted-foreground">选择要暴露的内置服务</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {builtins.map((item) => {
              const descriptor = findLocalMcp(item.id);
              const checked = selectedIds.includes(item.id);
              const disabled = !item.running || !item.url;
              return (
                <label
                  key={item.id}
                  htmlFor={`expose-${item.id}`}
                  className={`flex items-center gap-2.5 rounded-lg border border-border px-3 py-2 text-sm transition-colors ${
                    disabled
                      ? "cursor-not-allowed bg-muted/30 opacity-60"
                      : "cursor-pointer bg-muted/50 hover:bg-muted"
                  }`}
                >
                  <Checkbox
                    id={`expose-${item.id}`}
                    checked={checked && !disabled}
                    disabled={disabled}
                    onCheckedChange={(value) => toggleId(item.id, value === true)}
                  />
                  <McpMentionIcon server={item.id} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{descriptor?.label ?? item.id}</div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">
                      {item.url ?? "未启动"}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={targetSelectId} className="text-xs font-medium text-muted-foreground">
            接入配置
          </label>
          <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-muted/40">
            <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/60 px-2.5 py-1.5">
              <div className="flex min-w-0 items-center gap-2">
                <Select
                  value={target}
                  onValueChange={(value) => setTarget(value as ExternalAppTargetId)}
                >
                  <SelectTrigger
                    id={targetSelectId}
                    size="sm"
                    aria-label="目标应用"
                    className="h-7 bg-background text-xs font-medium shadow-none dark:bg-background/60 dark:hover:bg-background/80"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    {EXTERNAL_APP_TARGETS.map((entry) => (
                      <SelectItem key={entry.id} value={entry.id} className="text-xs">
                        {entry.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {targetInfo && (
                  <span className="font-mono text-[11px] text-muted-foreground uppercase">
                    {targetInfo.language}
                  </span>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={!generatedConfig}
                aria-label={copiedKey === "config" ? "已复制配置" : "复制配置"}
                title={copiedKey === "config" ? "已复制配置" : "复制配置"}
                onClick={() => copy("config", generatedConfig)}
              >
                {copiedKey === "config" ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Copy aria-hidden="true" />
                )}
              </Button>
            </div>
            {generatedConfig ? (
              <pre
                data-selectable
                className="m-0 max-h-64 overflow-auto p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap"
              >
                {generatedConfig}
              </pre>
            ) : (
              <p className="m-0 px-3 py-5 text-center text-xs text-muted-foreground">
                请先启用并勾选至少一个正在运行的内置 MCP 服务。
              </p>
            )}
          </div>
          {targetInfo && <p className="m-0 text-xs text-muted-foreground">{targetInfo.hint}</p>}
        </div>

        <p className="m-0 text-xs text-muted-foreground">
          提示：SoloLab
          仅监听本机回环地址（127.0.0.1），拒绝浏览器网页跨域访问，端口在正式版与开发版间已自动隔离。
        </p>
      </div>
    </Dialog>
  );
}

type KeyValueDraftItem = McpKeyValue & { key: string };

function KeyValueEditor({
  label,
  helper,
  namePlaceholder,
  valuePlaceholder,
  nameColumnLabel = "名称",
  valueColumnLabel = "值",
  pasteSeparator,
  items,
  onChange,
  secretValues = true,
}: {
  label: string;
  helper: string;
  namePlaceholder: string;
  valuePlaceholder: string;
  nameColumnLabel?: string;
  valueColumnLabel?: string;
  pasteSeparator?: "=" | ":";
  items: KeyValueDraftItem[];
  onChange: (next: KeyValueDraftItem[]) => void;
  secretValues?: boolean;
}) {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel>{label}</FieldLabel>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => onChange([...items, { key: crypto.randomUUID(), name: "", value: "" }])}
        >
          <Plus aria-hidden="true" className="size-3.5" /> 添加一项
        </Button>
      </div>
      {items.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2 text-xs text-muted-foreground">
            <span>{nameColumnLabel}</span>
            <span>{valueColumnLabel}</span>
            <span aria-hidden="true" className="w-6" />
          </div>
          {items.map((pair, index) => {
            const visible = !secretValues || Boolean(revealed[pair.key]);
            return (
              <div
                key={pair.key}
                className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2"
              >
                <Input
                  aria-label={`${label}名称 ${index + 1}`}
                  placeholder={namePlaceholder}
                  value={pair.name}
                  spellCheck={false}
                  autoComplete="off"
                  className="font-mono text-xs"
                  onPaste={(event) => {
                    if (!pasteSeparator || pair.value.length > 0) return;
                    const pasted = event.clipboardData.getData("text");
                    if (!pasted || /[\r\n]/.test(pasted)) return;
                    const sepIndex = pasted.indexOf(pasteSeparator);
                    if (sepIndex <= 0) return;
                    const parsedName = pasted.slice(0, sepIndex).trim();
                    if (!parsedName) return;
                    event.preventDefault();
                    const parsedValue = pasted.slice(sepIndex + 1).trim();
                    const next = [...items];
                    next[index] = { ...pair, name: parsedName, value: parsedValue };
                    onChange(next);
                  }}
                  onChange={(event) => {
                    const next = [...items];
                    next[index] = { ...pair, name: event.target.value };
                    onChange(next);
                  }}
                />
                <div className="relative flex min-w-0 items-center">
                  <Input
                    aria-label={`${label}值 ${index + 1}`}
                    type={visible ? "text" : "password"}
                    placeholder={valuePlaceholder}
                    value={pair.value}
                    spellCheck={false}
                    autoComplete="off"
                    className="pr-8 font-mono text-xs"
                    onChange={(event) => {
                      const next = [...items];
                      next[index] = { ...pair, value: event.target.value };
                      onChange(next);
                    }}
                  />
                  {secretValues && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="absolute right-1"
                      aria-label={visible ? "隐藏值" : "显示值"}
                      onClick={() =>
                        setRevealed((prev) => ({ ...prev, [pair.key]: !prev[pair.key] }))
                      }
                    >
                      {visible ? (
                        <EyeOff aria-hidden="true" className="size-3.5" />
                      ) : (
                        <Eye aria-hidden="true" className="size-3.5" />
                      )}
                    </Button>
                  )}
                </div>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`删除第 ${index + 1} 项`}
                  onClick={() => onChange(items.filter((_, i) => i !== index))}
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
      <FieldDescription>{helper}</FieldDescription>
    </Field>
  );
}

function attachPairKeys(pairs: readonly McpKeyValue[]): KeyValueDraftItem[] {
  return pairs.map((item) => ({ ...item, key: crypto.randomUUID() }));
}

function stripPairKeys(pairs: readonly KeyValueDraftItem[]): McpKeyValue[] {
  return pairs.map(({ name, value }) => ({ name, value }));
}

/** 添加 / 编辑外部 MCP 服务，或从标准 JSON 批量导入。 */
export function ExternalMcpFormDialog({
  open,
  onOpenChange,
  editing,
  initialMode = "form",
  existingNames,
  onSave,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing?: ExternalMcpServer;
  initialMode?: "form" | "import";
  existingNames: readonly string[];
  onSave: (input: ExternalMcpServerInput, editingId?: string) => Promise<void>;
  onImport: (
    inputs: ExternalMcpServerInput[],
  ) => Promise<{ addedCount: number; skippedCount: number }>;
}) {
  const formId = useId();
  const [mode, setMode] = useState<"form" | "import">(initialMode);
  const [draft, setDraft] = useState<ExternalMcpFormDraft>(emptyExternalMcpDraft);
  const [envRows, setEnvRows] = useState<KeyValueDraftItem[]>([]);
  const [headerRows, setHeaderRows] = useState<KeyValueDraftItem[]>([]);
  const [jsonText, setJsonText] = useState("");
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);
  const [revokingAuth, setRevokingAuth] = useState(false);
  const [oauthAuthorized, setOauthAuthorized] = useState(false);
  const [probeResult, setProbeResult] = useState<McpProbeResult | null>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!open) return;
    setError(undefined);
    setProbeResult(null);
    setSaving(false);
    setProbing(false);
    setAuthorizing(false);
    setRevokingAuth(false);
    if (editing) {
      const nextDraft = externalMcpToDraft(editing);
      setMode("form");
      setDraft(nextDraft);
      setEnvRows(attachPairKeys(nextDraft.env));
      setHeaderRows(attachPairKeys(nextDraft.headers));
      setOauthAuthorized(editing.transport !== "stdio" && Boolean(editing.oauth?.authorized));
    } else {
      const empty = emptyExternalMcpDraft();
      setMode(initialMode);
      setDraft(empty);
      setEnvRows([]);
      setHeaderRows([]);
      setJsonText("");
      setOauthAuthorized(false);
    }
  }, [editing, initialMode, open]);

  // 关闭弹窗时顺手取消正在等待中的浏览器 OAuth 回调，避免本地回调端口挂着
  useEffect(() => {
    if (open || !isDesktop) return;
    if (authorizing) {
      void desktop()
        .mcp.cancelAuthorize(draft.url.trim() || undefined)
        .catch(() => {});
      setAuthorizing(false);
    }
  }, [authorizing, draft.url, open]);

  const parsedImport = useMemo(
    () => parseMcpJsonImport(jsonText, existingNames),
    [existingNames, jsonText],
  );

  const handleTestConnection = async () => {
    const problem = validateExternalMcpDraft(draft, existingNames, editing?.name);
    if (problem) {
      setError(problem);
      return;
    }
    if (!isDesktop) {
      setError("测试外部 MCP 连接仅在 Mac App 中可用");
      return;
    }
    setError(undefined);
    setProbing(true);
    setProbeResult(null);
    try {
      const input = draftToExternalMcpInput(draft, editing?.enabled ?? true);
      const result = await desktop().mcp.probeInput(input);
      setProbeResult(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "测试连接失败");
    } finally {
      setProbing(false);
    }
  };

  const handleAuthorizeRemote = async () => {
    if (draft.transport === "stdio") return;
    const problem = validateExternalMcpDraft(draft, existingNames, editing?.name);
    if (problem) {
      setError(problem);
      return;
    }
    if (!isDesktop) {
      setError("浏览器 OAuth 授权仅在 Mac App 中可用");
      return;
    }
    setError(undefined);
    setAuthorizing(true);
    try {
      const input = draftToExternalMcpInput(draft, editing?.enabled ?? true);
      if (input.transport === "stdio") return;
      const result = await desktop().mcp.authorizeRemote({
        transport: input.transport,
        url: input.url,
        headers: input.headers,
      });
      setProbeResult(result);
      if (result.ok) {
        setOauthAuthorized(true);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "浏览器授权失败");
    } finally {
      setAuthorizing(false);
    }
  };

  const handleCancelAuthorize = () => {
    if (!isDesktop) return;
    void desktop()
      .mcp.cancelAuthorize(draft.url.trim() || undefined)
      .catch(() => {});
  };

  const handleRevokeRemoteAuth = async () => {
    if (!isDesktop || draft.transport === "stdio") return;
    const url = draft.url.trim();
    if (!url) return;
    setError(undefined);
    setRevokingAuth(true);
    try {
      await desktop().mcp.revokeRemoteAuth(url);
      setOauthAuthorized(false);
      setProbeResult(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "清除授权失败");
    } finally {
      setRevokingAuth(false);
    }
  };

  const handleSubmitForm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const problem = validateExternalMcpDraft(draft, existingNames, editing?.name);
    if (problem) {
      setError(problem);
      return;
    }
    setError(undefined);
    setSaving(true);
    try {
      const input = draftToExternalMcpInput(draft, editing?.enabled ?? true);
      await onSave(input, editing?.id);
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存失败，请重试");
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmImport = async () => {
    if (saving || parsedImport.items.length === 0) return;
    setError(undefined);
    setSaving(true);
    try {
      await onImport(parsedImport.items);
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "批量导入失败");
    } finally {
      setSaving(false);
    }
  };

  const formContent = (
    <form
      id={formId}
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(e) => void handleSubmitForm(e)}
    >
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">连接方式</span>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="MCP 连接方式"
          value={draft.transport}
          onValueChange={(value) => {
            if (!value) return;
            setProbeResult(null);
            setError(undefined);
            setDraft((prev) => ({ ...prev, transport: value as ExternalMcpTransport }));
          }}
        >
          <ToggleGroupItem value="stdio">本机命令 (stdio)</ToggleGroupItem>
          <ToggleGroupItem value="http">远程 HTTP</ToggleGroupItem>
          <ToggleGroupItem value="sse">远程 SSE</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <TextField
        label="名称"
        helper="用于标识该服务和 @ 调用，仅支持字母、数字、点、下划线和连字符。"
        placeholder="github"
        value={draft.name}
        autoFocus={mode === "form"}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
      />

      <TextField
        label="说明（可选）"
        helper="简要描述用途，会显示在插件卡片与 @ 菜单中。"
        placeholder="读写 GitHub Issues 与 Pull Requests"
        value={draft.description}
        onChange={(event) => setDraft((prev) => ({ ...prev, description: event.target.value }))}
      />

      {draft.transport === "stdio" ? (
        <>
          <TextField
            label="启动命令"
            helper="可执行文件及参数；含空格的参数请用引号包起来。"
            placeholder="npx -y @modelcontextprotocol/server-github"
            className="font-mono text-xs"
            value={draft.commandLine}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setDraft((prev) => ({ ...prev, commandLine: event.target.value }))}
          />
          <KeyValueEditor
            label="环境变量（可选）"
            helper="启动本机 MCP 子进程时注入的环境变量。"
            nameColumnLabel="变量名"
            valueColumnLabel="变量值"
            pasteSeparator="="
            namePlaceholder="GITHUB_PERSONAL_ACCESS_TOKEN"
            valuePlaceholder="ghp_..."
            items={envRows}
            onChange={(nextRows) => {
              setEnvRows(nextRows);
              setDraft((prev) => ({ ...prev, env: stripPairKeys(nextRows) }));
            }}
          />
        </>
      ) : (
        <>
          <TextField
            label="服务地址"
            helper={
              draft.transport === "sse"
                ? "传统 SSE MCP 端点（例如 https://example.com/sse）。"
                : "Streamable HTTP MCP 端点（例如 https://example.com/mcp）。"
            }
            placeholder={
              draft.transport === "sse" ? "https://example.com/sse" : "https://example.com/mcp"
            }
            className="font-mono text-xs"
            value={draft.url}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setDraft((prev) => ({ ...prev, url: event.target.value }))}
          />
          <KeyValueEditor
            label="HTTP 请求头（可选）"
            helper="例如 Authorization: Bearer <token>；支持 OAuth 2.1 的远程服务可留空，测试连接后会引导用系统浏览器授权。"
            nameColumnLabel="请求头名称"
            valueColumnLabel="请求头值"
            pasteSeparator=":"
            namePlaceholder="Authorization"
            valuePlaceholder="Bearer ..."
            items={headerRows}
            onChange={(nextRows) => {
              setHeaderRows(nextRows);
              setDraft((prev) => ({ ...prev, headers: stripPairKeys(nextRows) }));
            }}
          />
          {oauthAuthorized && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-600/35 bg-emerald-600/10 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-400/35 dark:text-emerald-300">
              <span>已通过浏览器完成 OAuth 授权，连接时会自动携带令牌。</span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={authorizing || revokingAuth || probing}
                  onClick={() => void handleAuthorizeRemote()}
                >
                  {authorizing ? <Spinner aria-hidden="true" className="size-3" /> : "重新授权"}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={authorizing || revokingAuth || probing}
                  onClick={() => void handleRevokeRemoteAuth()}
                >
                  {revokingAuth ? "清除中…" : "清除授权"}
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {probeResult && (
        <div
          className={`min-w-0 rounded-lg border px-3 py-2.5 text-xs ${
            probeResult.ok
              ? "border-emerald-600/40 bg-emerald-600/10 text-emerald-700 dark:border-emerald-400/40 dark:text-emerald-300"
              : probeResult.authRequired
                ? "border-amber-600/40 bg-amber-500/10 text-amber-700 dark:border-amber-400/40 dark:text-amber-300"
                : "border-destructive/40 bg-destructive/10 text-destructive"
          }`}
        >
          {probeResult.ok ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="font-medium">
                连接成功 · 发现 {probeResult.tools.length} 个工具 · {probeResult.latencyMs}ms
              </div>
              {probeResult.tools.length > 0 && (
                <ul className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                  {probeResult.tools.map((tool) => (
                    <li key={tool.name} className="max-w-full">
                      <Badge
                        variant="secondary"
                        data-selectable
                        title={tool.description || tool.name}
                        className="h-auto max-w-full rounded px-1.5 py-0.5 font-mono text-[11px] font-normal text-foreground"
                      >
                        <span className="truncate">{tool.name}</span>
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : probeResult.authRequired ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 flex-1">
                {authorizing
                  ? "已打开系统默认浏览器，请在页面中登录并点击允许访问…"
                  : probeResult.error || "该远程 MCP 需要通过系统默认浏览器完成 OAuth 授权登录"}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {authorizing ? (
                  <Button type="button" size="xs" variant="outline" onClick={handleCancelAuthorize}>
                    取消等待
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={probing || saving}
                    onClick={() => void handleAuthorizeRemote()}
                  >
                    <ExternalLink aria-hidden="true" className="size-3" />
                    前往浏览器授权
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <pre data-selectable className="m-0 font-mono text-xs whitespace-pre-wrap break-all">
              {probeResult.error || "连接失败"}
            </pre>
          )}
        </div>
      )}

      {error && <FieldError>{error}</FieldError>}
    </form>
  );

  const importContent = (
    <div className="flex min-w-0 flex-col gap-3">
      <Field>
        <FieldLabel>粘贴 MCP JSON 配置</FieldLabel>
        <Textarea
          rows={9}
          value={jsonText}
          placeholder={JSON_IMPORT_PLACEHOLDER}
          spellCheck={false}
          className="font-mono text-xs"
          onChange={(event) => {
            setError(undefined);
            setJsonText(event.target.value);
          }}
        />
        <FieldDescription>
          支持 Cursor、Claude Desktop、Antigravity（mcpServers）和 VS Code（servers）格式的 JSON。
        </FieldDescription>
      </Field>

      {parsedImport.error && <FieldError>{parsedImport.error}</FieldError>}

      {parsedImport.items.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
          <div className="text-xs font-medium">将导入 {parsedImport.items.length} 个外部 MCP：</div>
          <ul className="flex flex-col gap-1.5">
            {parsedImport.items.map((item) => (
              <li key={item.name} className="flex items-center gap-2 text-xs">
                <Plug aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="font-medium">{item.name}</span>
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] uppercase">
                  {item.transport}
                </Badge>
                <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
                  {item.transport === "stdio"
                    ? [item.command, ...(item.args ?? [])].join(" ")
                    : item.url}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {parsedImport.warnings.length > 0 && (
        <div className="rounded-lg border border-amber-600/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          {parsedImport.warnings.map((warning) => (
            <p key={warning} className="m-0">
              {warning}
            </p>
          ))}
        </div>
      )}

      {error && <FieldError>{error}</FieldError>}
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="m"
      title={editing ? `编辑外部 MCP · ${editing.name}` : "添加外部 MCP"}
      description="配置后可在启用的 ACP Agent 会话中自动挂载使用，并支持随时启停与测试连接。"
      footer={
        mode === "form" ? (
          <div className="flex w-full items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={probing || authorizing || saving}
              onClick={() => void handleTestConnection()}
            >
              {probing ? (
                <>
                  <Spinner aria-hidden="true" /> 测试中…
                </>
              ) : (
                "测试连接"
              )}
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                取消
              </Button>
              <Button type="submit" form={formId} disabled={saving}>
                {saving ? "保存中…" : editing ? "保存修改" : "添加"}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button
              type="button"
              disabled={saving || parsedImport.items.length === 0}
              onClick={() => void handleConfirmImport()}
            >
              {saving ? "导入中…" : `导入 ${parsedImport.items.length} 个`}
            </Button>
          </>
        )
      }
    >
      {editing ? (
        formContent
      ) : (
        <Tabs
          value={mode}
          onValueChange={(value) => setMode(value as "form" | "import")}
          className="min-w-0"
        >
          <TabsList className="mb-3 grid w-full grid-cols-2">
            <TabsTrigger value="form">表单配置</TabsTrigger>
            <TabsTrigger value="import">从 JSON 导入</TabsTrigger>
          </TabsList>
          <TabsContent value="form" className="min-w-0">
            {formContent}
          </TabsContent>
          <TabsContent value="import" className="min-w-0">
            {importContent}
          </TabsContent>
        </Tabs>
      )}
    </Dialog>
  );
}

/** 删除外部 MCP 确认弹窗。 */
export function RemoveExternalMcpDialog({
  target,
  onOpenChange,
  onConfirm,
}: {
  target?: ExternalMcpServer;
  onOpenChange: (open: boolean) => void;
  onConfirm: (server: ExternalMcpServer) => void;
}) {
  return (
    <AlertDialog open={Boolean(target)} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除外部 MCP 服务？</AlertDialogTitle>
          <AlertDialogDescription>
            「{target?.name}」会从 SoloLab 外部 MCP 列表中移除，新建或重新加载的 Coding
            会话将不再挂载它。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            onClick={() => target && onConfirm(target)}
          >
            删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
