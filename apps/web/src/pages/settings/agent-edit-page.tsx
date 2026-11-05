import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Button } from "../../components/button.tsx";
import { ColorPicker } from "../../components/color-picker.tsx";
import { Dialog } from "../../components/dialog.tsx";
import { Select } from "../../components/select.tsx";
import { TextArea } from "../../components/text-area.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Toggle } from "../../components/toggle.tsx";
import {
  type AgentForm,
  formFromDetail,
  formToRequest,
  modelOptions,
  NEW_AGENT_FORM,
  toggleMcpId,
} from "../../lib/agent-form.ts";
import { ApiError, accountApi, mcpApi } from "../../lib/api.ts";
import { defaultModelChoice } from "../../lib/onboarding.ts";
import { useProviders } from "../../lib/use-providers.ts";

/**
 * 新建 / 编辑 agent。按 Figma「设置 · 编辑 agent」。
 * agentId 不传就是新建：建完跳到跟它的对话。
 */
export function AgentEditPage({ agentId }: { agentId?: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isNew = !agentId;
  const { data: providers } = useProviders();
  const { data: detail, isError } = useQuery({
    queryKey: ["agent", agentId],
    queryFn: () => accountApi.agent(agentId as string),
    enabled: !isNew,
  });
  const [form, setForm] = useState<AgentForm>(NEW_AGENT_FORM);
  const [loaded, setLoaded] = useState(isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // 编辑：详情拿到后填进表单（只填一次，免得别的标签页一改就把正在输入的冲掉）。
  useEffect(() => {
    if (detail && !loaded) {
      setForm(formFromDetail(detail));
      setLoaded(true);
    }
  }, [detail, loaded]);
  // 新建：默认选默认 Provider 的默认模型。
  useEffect(() => {
    if (isNew && providers && !form.model) {
      setForm((f) => ({ ...f, model: defaultModelChoice(providers) }));
    }
  }, [isNew, providers, form.model]);

  const options = useMemo(() => modelOptions(providers ?? [], form.model), [providers, form.model]);
  const request = formToRequest(form);
  const set = <K extends keyof AgentForm>(key: K, value: AgentForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const setOverride = (key: keyof AgentForm["override"], value: string) =>
    setForm((f) => ({ ...f, override: { ...f.override, [key]: value } }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!request) return;
    setSaving(true);
    setError(undefined);
    try {
      if (isNew) {
        const created = await accountApi.createAgent(request);
        await queryClient.invalidateQueries({ queryKey: ["agents"] });
        await navigate({ to: "/agents/$agentId", params: { agentId: created.id } });
      } else {
        const saved = await accountApi.updateAgent(agentId, request);
        queryClient.setQueryData(["agent", agentId], saved);
        await queryClient.invalidateQueries({ queryKey: ["agents"] });
        await navigate({ to: "/settings/agents" });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "没保存成功，稍后再试");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!agentId) return;
    setDeleting(true);
    try {
      await accountApi.deleteAgent(agentId);
      queryClient.removeQueries({ queryKey: ["agent", agentId] });
      await queryClient.invalidateQueries({ queryKey: ["agents"] });
      await navigate({ to: "/settings/agents" });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "没删掉，稍后再试");
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  if (isError) {
    return (
      <div className="flex flex-col gap-3">
        <p className="m-0 text-title">找不到这个 agent</p>
        <Link to="/settings/agents" className="text-accent">
          回到 Agent 列表
        </Link>
      </div>
    );
  }
  if (!loaded) return <p className="text-fg-muted">正在加载…</p>;

  const role = detail?.isPrimary ? "主 agent" : "工作 agent";
  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-headline font-semibold">{isNew ? "新建 agent" : "编辑 agent"}</h1>
        <p className="m-0 text-fg-muted">
          {isNew
            ? "工作 agent 可以直接跟你聊，以后也会接主 agent 派的活。"
            : `${detail?.name} · ${role}。改完点保存，下一条消息开始生效。`}
        </p>
      </header>

      <TextField
        label="名字"
        value={form.name}
        onChange={(e) => set("name", e.target.value)}
        maxLength={24}
        placeholder="比如：研究员"
      />
      <ColorPicker value={form.color} onChange={(c) => set("color", c)} />
      <TextArea
        label="性格"
        placeholder="比如：严谨、耐心。查资料时给出处，拿不准就说拿不准。"
        helper="会写进它的系统提示词里"
        value={form.persona}
        onChange={(e) => set("persona", e.target.value)}
        maxLength={2000}
      />
      <Select
        label="模型"
        value={form.model}
        onChange={(e) => set("model", e.target.value)}
        options={options}
        emptyText="还没有测试通过的 Provider"
      />

      <hr className="m-0 border-0 border-border border-t" />
      <McpGrants
        selected={form.mcpIds}
        onChange={(id, on) => set("mcpIds", toggleMcpId(form.mcpIds, id, on))}
      />
      <hr className="m-0 border-0 border-border border-t" />
      <div className="flex items-center gap-4">
        <div className="flex flex-1 flex-col gap-0.5">
          <span id="override-label" className="text-body">
            单独写给它的「关于你」
          </span>
          <span className="text-footnote text-fg-muted">
            关掉时用偏好设置里的「关于你」。打开后只用这份，不跟默认的合并。
          </span>
        </div>
        <Toggle
          checked={form.overrideOn}
          onChange={(on) => set("overrideOn", on)}
          label="单独写给它的「关于你」"
        />
      </div>
      {form.overrideOn && (
        <>
          <TextField
            label="怎么称呼你"
            value={form.override.name}
            onChange={(e) => setOverride("name", e.target.value)}
            maxLength={40}
          />
          <TextArea
            label="背景"
            value={form.override.background}
            onChange={(e) => setOverride("background", e.target.value)}
            maxLength={2000}
          />
          <TextArea
            label="偏好"
            value={form.override.preferences}
            onChange={(e) => setOverride("preferences", e.target.value)}
            maxLength={2000}
          />
        </>
      )}

      {error && (
        <p role="alert" className="m-0 text-footnote text-status-failed">
          {error}
        </p>
      )}
      <div className="flex items-center gap-3 pt-2">
        {!isNew && !detail?.isPrimary && (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            删除这个 agent
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="ghost" onClick={() => navigate({ to: "/settings/agents" })}>
          取消
        </Button>
        <Button type="submit" loading={saving} disabled={!request}>
          {isNew ? "创建" : "保存"}
        </Button>
      </div>

      <Dialog
        size="s"
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`删除「${detail?.name ?? ""}」？`}
        description="它的对话记录和设置会一起删掉，没法恢复。"
        footer={
          <div className="ml-auto flex gap-3">
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              取消
            </Button>
            <Button variant="danger" loading={deleting} onClick={remove}>
              删除
            </Button>
          </div>
        }
      >
        {null}
      </Dialog>
    </form>
  );
}

/**
 * 这个 agent 能用哪些 MCP：列出应用里所有连接，勾上就是给它用。
 * 在「自定义」里停用的照样列出来，标「已停用」，勾了也暂时不生效。改完点页面底部的保存。
 */
function McpGrants({
  selected,
  onChange,
}: {
  selected: string[];
  onChange: (id: string, on: boolean) => void;
}) {
  const query = useQuery({ queryKey: ["mcp"], queryFn: () => mcpApi.list() });
  const connections = query.data?.connections ?? [];
  return (
    <section aria-labelledby="mcp-grants-title" className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="mcp-grants-title" className="m-0 text-body font-semibold">
            能用的 MCP
          </h2>
          <p className="mt-1 mb-0 text-footnote text-fg-muted">
            勾上的这个 agent 才能用。连接在「偏好设置 → 自定义」里统一添加。
          </p>
        </div>
        <Link
          to="/settings/customize"
          search={{ tab: "mcp" }}
          className="shrink-0 text-footnote text-accent hover:underline"
        >
          去自定义里添加 →
        </Link>
      </div>
      {query.isPending && <p className="m-0 text-footnote text-fg-muted">正在读取连接…</p>}
      {query.error && (
        <p role="alert" className="m-0 text-footnote text-status-failed">
          {query.error.message}
        </p>
      )}
      {query.data && connections.length === 0 && (
        <p className="m-0 rounded-md bg-surface px-4 py-3 text-footnote text-fg-muted">
          还没有 MCP 连接。先到「偏好设置 → 自定义」里添加一个，再回来勾上。
        </p>
      )}
      {connections.length > 0 && (
        <ul className="m-0 flex list-none flex-col overflow-hidden rounded-md bg-surface p-0">
          {connections.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-3 border-border border-t px-4 py-3 first:border-t-0"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body">{c.name}</span>
                <span className="truncate text-caption text-fg-muted">
                  {c.enabled ? `${c.tools.length} 个工具` : "已停用，勾了也暂时不生效"}
                </span>
              </span>
              <Toggle
                label={`让这个 agent 使用 ${c.name}`}
                checked={selected.includes(c.id)}
                onChange={(on) => onChange(c.id, on)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
