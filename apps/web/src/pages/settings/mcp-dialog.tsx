import type { McpView } from "@sololab/protocol";
import { useState } from "react";
import { Button } from "../../components/button.tsx";
import { Dialog } from "../../components/dialog.tsx";
import { Select } from "../../components/select.tsx";
import { TextArea } from "../../components/text-area.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Toggle } from "../../components/toggle.tsx";
import { mcpApi } from "../../lib/api.ts";
import { type McpForm, mcpForm, mcpRequest } from "../../lib/mcp-form.ts";

export function McpDialog({
  agentId,
  existing,
  onClose,
  onSaved,
}: {
  agentId: string;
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
      description="连接的工具可被这个 Agent 用于普通对话和委派任务。"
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
            if (parsed.kind === "create") await mcpApi.create(agentId, parsed.body);
            else await mcpApi.update(agentId, parsed.id, parsed.body);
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
              { value: "bearer", label: "Bearer Token" },
              { value: "headers", label: "自定义请求头" },
              { value: "none", label: "无需认证" },
            ]}
          />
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
            <span className="text-footnote">启用此连接</span>
            <Toggle
              checked={form.enabled}
              onChange={(value) => set("enabled", value)}
              label="启用此连接"
            />
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="m-0 text-footnote text-status-failed">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            取消
          </Button>
          <Button type="submit" loading={saving}>
            保存连接
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
