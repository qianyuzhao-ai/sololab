import type { ProviderKind, ProviderView, TestProviderResponse } from "@sololab/protocol";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "../../components/button.tsx";
import { Dialog } from "../../components/dialog.tsx";
import { ProviderOption } from "../../components/provider-option.tsx";
import { Select } from "../../components/select.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Toggle } from "../../components/toggle.tsx";
import { ApiError, providersApi } from "../../lib/api.ts";
import { KIND_OPTIONS, kindLabel } from "../../lib/provider-labels.ts";
import { useProviderActions } from "../../lib/use-providers.ts";

export interface ProviderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 传了就是编辑，没传就是新加。 */
  provider?: ProviderView;
  /** 编辑时点「删除这个 Provider」。 */
  onDelete?: (provider: ProviderView) => void;
}

/** 添加 / 编辑 Provider 的弹窗。 */
export function ProviderDialog({ open, onOpenChange, provider, onDelete }: ProviderDialogProps) {
  const editing = !!provider;
  const { create, update } = useProviderActions();
  const [kind, setKind] = useState<ProviderKind>(provider?.kind ?? "deepseek");
  const [name, setName] = useState(provider?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [defaultModel, setDefaultModel] = useState(provider?.defaultModel ?? "");
  const [makeDefault, setMakeDefault] = useState(provider?.isDefault ?? false);
  const [test, setTest] = useState<TestProviderResponse | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string>();

  // 每次打开都从当前数据重新开始，不留上次没保存的输入。
  useEffect(() => {
    if (!open) return;
    setKind(provider?.kind ?? "deepseek");
    setName(provider?.name ?? "");
    setBaseUrl(provider?.baseUrl ?? "");
    setApiKey("");
    setDefaultModel(provider?.defaultModel ?? "");
    setMakeDefault(provider?.isDefault ?? false);
    setTest(null);
    setError(undefined);
  }, [open, provider]);

  const relay = kind === "openai_compatible";
  const baseUrlChanged = editing && baseUrl.trim() !== (provider.baseUrl ?? "");
  const models = test?.ok ? test.models : (provider?.models ?? []);
  const saving = create.isPending || update.isPending;
  const canSave = (editing || apiKey.trim().length > 0) && (!relay || baseUrl.trim().length > 0);
  // 编辑时只改了地址、没填新 Key：浏览器手里没有明文 Key，测不了，先保存（保存后服务端会自动测）。
  const canTest = apiKey.trim().length > 0 || (editing && !baseUrlChanged);

  async function runTest() {
    setTesting(true);
    setError(undefined);
    try {
      const result =
        editing && !apiKey.trim()
          ? (await providersApi.test(provider.id)).result
          : await providersApi.testDraft({
              kind,
              apiKey: apiKey.trim(),
              baseUrl: relay ? baseUrl.trim() : undefined,
            });
      setTest(result);
      if (result.ok && !result.models.includes(defaultModel))
        setDefaultModel(result.models[0] ?? "");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "测试请求没发出去，稍后再试");
    } finally {
      setTesting(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    try {
      if (editing) {
        await update.mutateAsync({
          id: provider.id,
          body: {
            name: name.trim() !== provider.name ? name.trim() : undefined,
            baseUrl: relay && baseUrlChanged ? baseUrl.trim() : undefined,
            apiKey: apiKey.trim() || undefined,
            defaultModel:
              defaultModel !== (provider.defaultModel ?? "") ? defaultModel || null : undefined,
            isDefault: makeDefault && !provider.isDefault ? true : undefined,
          },
        });
      } else {
        const created = await create.mutateAsync({
          kind,
          name: name.trim() || undefined,
          baseUrl: relay ? baseUrl.trim() : undefined,
          apiKey: apiKey.trim(),
          defaultModel: defaultModel || undefined,
        });
        if (makeDefault && !created.isDefault) {
          await update.mutateAsync({ id: created.id, body: { isDefault: true } });
        }
      }
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "没保存成功，稍后再试");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? `编辑 ${provider.name}` : "添加 Provider"}
      description={
        editing ? undefined : "用你自己的 API Key。Key 加密保存，界面上只显示末尾 4 位。"
      }
    >
      <form id="provider-form" onSubmit={save} className="flex flex-col gap-4">
        {!editing && (
          <div role="radiogroup" aria-label="厂商" className="flex gap-3">
            {KIND_OPTIONS.map((o) => (
              <ProviderOption
                key={o.kind}
                name={o.label}
                initial={o.initial}
                selected={kind === o.kind}
                onSelect={() => {
                  setKind(o.kind);
                  setTest(null);
                }}
              />
            ))}
          </div>
        )}

        <TextField
          label="名称"
          placeholder={kindLabel(kind)}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
        />
        {relay && (
          <TextField
            label="Base URL"
            placeholder="https://api.example-relay.com/v1"
            helper="中转站的接口地址，一般以 /v1 结尾"
            value={baseUrl}
            onChange={(e) => {
              setBaseUrl(e.target.value);
              setTest(null);
            }}
            inputMode="url"
            autoComplete="off"
          />
        )}
        <TextField
          label="API Key"
          type="password"
          autoComplete="off"
          placeholder={editing ? `不改就留空（现在是 ${provider.keyHint}）` : "粘贴你的 API Key"}
          helper="只保存在你的账号里，界面上只显示末尾 4 位"
          value={apiKey}
          onChange={(e) => {
            setApiKey(e.target.value);
            setTest(null);
          }}
        />

        {test && <TestResult result={test} />}

        <Select
          label="默认模型"
          value={defaultModel}
          onChange={(e) => setDefaultModel(e.target.value)}
          options={models.map((m) => ({ value: m, label: m }))}
          emptyText="测试连接成功后才能选"
        />

        <div className="flex items-center gap-3">
          <div className="flex flex-1 flex-col">
            <span id="make-default-label" className="text-body">
              设为默认 Provider
            </span>
            <span className="text-footnote text-fg-muted">新建 agent 时默认用它</span>
          </div>
          <Toggle
            label="设为默认 Provider"
            checked={makeDefault}
            onChange={setMakeDefault}
            disabled={provider?.isDefault}
          />
        </div>

        {error && (
          <p role="alert" className="m-0 text-footnote text-status-failed">
            {error}
          </p>
        )}
      </form>

      <div className="flex items-center gap-3 pt-2">
        {editing && onDelete ? (
          <button
            type="button"
            onClick={() => onDelete(provider)}
            className="mr-auto text-body text-status-failed hover:underline"
          >
            删除这个 Provider
          </button>
        ) : (
          <span className="mr-auto" />
        )}
        <Button
          variant="secondary"
          onClick={runTest}
          loading={testing}
          disabled={!canTest}
          title={
            canTest ? undefined : editing ? "改了地址要先保存，保存后会自动测试" : "先填 API Key"
          }
        >
          测试连接
        </Button>
        <Button type="submit" form="provider-form" loading={saving} disabled={!canSave}>
          保存
        </Button>
      </div>
    </Dialog>
  );
}

/** 测试结果框：成功绿框写模型数，失败红框写原因。 */
function TestResult({ result }: { result: TestProviderResponse }) {
  return (
    <div
      role="status"
      className={`flex items-center gap-2.5 rounded-md border bg-surface px-3.5 py-3 ${
        result.ok ? "border-status-done" : "border-status-failed"
      }`}
    >
      <span
        aria-hidden="true"
        className={`size-2 shrink-0 rounded-full ${result.ok ? "bg-status-done" : "bg-status-failed"}`}
      />
      <div className="flex flex-col">
        <span className="text-body">{result.ok ? "连接成功" : "连接失败"}</span>
        <span className="text-footnote text-fg-muted">
          {result.ok ? `找到 ${result.models.length} 个可用模型` : result.detail}
        </span>
      </div>
    </div>
  );
}
