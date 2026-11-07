import type { McpView } from "@sololab/protocol";
import { useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { Select } from "../../components/select.tsx";
import { TextArea } from "../../components/text-area.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { mcpApi } from "../../lib/api.ts";
import { type McpForm, mcpForm, mcpRequest } from "../../lib/mcp-form.ts";

export function McpDialog({
  existing,
  onClose,
  onSaved,
}: {
  existing?: McpView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(() => mcpForm(existing)),
    [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const set = <K extends keyof McpForm>(key: K, value: McpForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setError("");
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
      title={existing ? "编辑 MCP 连接" : "添加远程 MCP"}
      description="接给整个应用。要让哪个 agent 用，到它的编辑页里勾上。"
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const parsed = mcpRequest(form, existing);
          if (!parsed.ok) {
            setError(parsed.error);
            return;
          }
          setSaving(true);
          setError("");
          try {
            if (parsed.kind === "create") await mcpApi.create(parsed.body);
            else await mcpApi.update(parsed.id, parsed.body);
            onSaved();
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : "连接没有保存成功");
          } finally {
            setSaving(false);
          }
        }}
      >
        <fieldset disabled={saving} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          <TextField
            label="连接名称"
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            maxLength={40}
            required
            placeholder="比如：公司知识库"
          />
          <TextField
            label="MCP 地址"
            type="url"
            value={form.url}
            onChange={(e) => set("url", e.target.value)}
            required
            placeholder="https://mcp.example.com/mcp"
            helper="凭证请填在下面，不要放进地址。改地址时需要重新填写凭证。"
          />
          <Select
            label="传输方式"
            value={form.transport}
            onChange={(e) => set("transport", e.target.value === "sse" ? "sse" : "http")}
            options={[
              { value: "http", label: "Streamable HTTP（推荐）" },
              { value: "sse", label: "SSE（兼容旧服务）" },
            ]}
          />
          <Select
            label="认证方式"
            value={form.authType}
            onChange={(e) => set("authType", e.target.value as McpForm["authType"])}
            options={[
              { value: "oauth", label: "OAuth" },
              { value: "bearer", label: "Bearer Token" },
              { value: "headers", label: "自定义请求头" },
              { value: "none", label: "无需认证" },
            ]}
          />
          {form.authType === "oauth" && (
            <details>
              <summary className="cursor-pointer text-sm text-primary">
                手动配置 OAuth 客户端
              </summary>
              <div className="flex flex-col gap-3 pt-3">
                <TextField
                  label="Client ID"
                  value={form.clientId}
                  maxLength={512}
                  onChange={(event) => set("clientId", event.target.value)}
                  helper="服务无法自动注册时填写。编辑时留空保留原配置。"
                />
                <TextField
                  label="Client Secret"
                  type="password"
                  autoComplete="off"
                  value={form.clientSecret}
                  onChange={(event) => set("clientSecret", event.target.value)}
                />
                <TextField
                  label="授权服务器 Issuer"
                  type="url"
                  value={form.issuer}
                  onChange={(event) => set("issuer", event.target.value)}
                  helper="使用 Client Secret 时，填写服务方提供的 Issuer 地址。"
                />
              </div>
            </details>
          )}
          {form.authType === "bearer" && (
            <TextField
              label="Token"
              type="password"
              autoComplete="off"
              value={form.token}
              onChange={(e) => set("token", e.target.value)}
              placeholder={
                existing?.authType === "bearer" ? "留空保留原 Token" : "只填 Token，不包含 Bearer"
              }
              helper={
                existing?.authType === "bearer"
                  ? `已保存 ${existing.credentialHint}；不会回填明文。`
                  : "Token 加密保存，界面只显示末尾几位。"
              }
            />
          )}
          {form.authType === "headers" && (
            <TextArea
              label="请求头 JSON"
              autoComplete="off"
              rows={4}
              value={form.headers}
              onChange={(e) => set("headers", e.target.value)}
              placeholder={'{"X-API-Key":"你的 Token"}'}
              helper={
                existing?.authType === "headers"
                  ? `已保存 ${existing.credentialHint}。留空保留，填写则整份替换。`
                  : "填写 JSON 对象，值用字符串。所有请求头值都会加密保存。"
              }
            />
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">启用此连接</span>
            <Switch
              checked={form.enabled}
              onCheckedChange={(value) => set("enabled", value)}
              aria-label="启用此连接"
            />
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="m-0 text-sm text-status-failed">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={saving} type="button">
            取消
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner data-icon="inline-start" />}
            保存连接
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
