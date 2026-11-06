/**
 * Provider 表单：设置页的弹窗和引导页「接一个模型」共用。
 *
 * useProviderForm 管状态和动作（测试连接、保存），ProviderFields 只管画输入框。
 * 底部按钮各自不同（弹窗是「测试连接 / 保存」，引导页是「测试连接 / 下一步」），由用的地方自己放。
 */
import type { ProviderKind, ProviderView, TestProviderResponse } from "@sololab/protocol";
import { useEffect, useState } from "react";
import { ProviderOption } from "../../components/provider-option.tsx";
import { Select } from "../../components/select.tsx";
import { TextField } from "../../components/text-field.tsx";
import { RadioGroup } from "../../components/ui/radio-group.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { ApiError, providersApi } from "../../lib/api.ts";
import { KIND_OPTIONS, kindLabel } from "../../lib/provider-labels.ts";
import { useProviderActions } from "../../lib/use-providers.ts";

export interface ProviderFormOptions {
  /** 传了就是编辑，没传就是新加。 */
  provider?: ProviderView;
  initialKind?: ProviderKind;
  preserveDraft?: boolean;
  /** 变成 true 时把表单重置成当前数据（弹窗每次打开用）。 */
  resetKey?: unknown;
}

export function useProviderForm({
  provider,
  resetKey,
  initialKind,
  preserveDraft,
}: ProviderFormOptions = {}) {
  const editing = !!provider;
  const { create, update } = useProviderActions();
  const [kind, setKind] = useState<ProviderKind>(provider?.kind ?? initialKind ?? "deepseek");
  const [name, setName] = useState(provider?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [defaultModel, setDefaultModel] = useState(provider?.defaultModel ?? "");
  const [makeDefault, setMakeDefault] = useState(provider?.isDefault ?? false);
  const [test, setTest] = useState<TestProviderResponse | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string>();

  const resetProvider = preserveDraft ? provider?.id : provider;

  // 重置成当前数据，不留上次没保存的输入。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在 resetKey 或 provider 变化时重置
  useEffect(() => {
    setKind(provider?.kind ?? initialKind ?? "deepseek");
    setName(provider?.name ?? "");
    setBaseUrl(provider?.baseUrl ?? "");
    setApiKey("");
    setDefaultModel(provider?.defaultModel ?? "");
    setMakeDefault(provider?.isDefault ?? false);
    setTest(null);
    setError(undefined);
  }, [resetKey, resetProvider, initialKind]);

  const relay = kind === "openai_compatible";
  const baseUrlChanged = editing && baseUrl.trim() !== (provider.baseUrl ?? "");
  const models = test?.ok ? test.models : (provider?.models ?? []);
  const canSave = (editing || apiKey.trim().length > 0) && (!relay || baseUrl.trim().length > 0);
  // 编辑时只改了地址、没填新 Key：浏览器手里没有明文 Key，测不了，先保存（保存后服务端会自动测）。
  const canTest = apiKey.trim().length > 0 || (editing && !baseUrlChanged);
  const testHint = canTest
    ? undefined
    : editing
      ? "改了地址要先保存，保存后会自动测试"
      : "先填 API Key";

  async function runTest(): Promise<TestProviderResponse | null> {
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
      if (result.ok && !result.models.includes(defaultModel)) {
        setDefaultModel(result.models[0] ?? "");
      }
      return result;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "测试请求没发出去，稍后再试");
      return null;
    } finally {
      setTesting(false);
    }
  }

  /** 保存。成功返回保存后的 Provider，失败返回 null（错误显示在表单里）。 */
  async function save(): Promise<ProviderView | null> {
    setError(undefined);
    try {
      if (editing) {
        return await update.mutateAsync({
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
      }
      const created = await create.mutateAsync({
        kind,
        name: name.trim() || undefined,
        baseUrl: relay ? baseUrl.trim() : undefined,
        apiKey: apiKey.trim(),
        defaultModel: defaultModel || undefined,
      });
      if (makeDefault && !created.isDefault) {
        return await update.mutateAsync({ id: created.id, body: { isDefault: true } });
      }
      return created;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "没保存成功，稍后再试");
      return null;
    }
  }

  return {
    provider,
    editing,
    kind,
    setKind: (k: ProviderKind) => {
      setKind(k);
      setTest(null);
    },
    name,
    setName,
    baseUrl,
    setBaseUrl: (v: string) => {
      setBaseUrl(v);
      setTest(null);
    },
    apiKey,
    setApiKey: (v: string) => {
      setApiKey(v);
      setTest(null);
    },
    defaultModel,
    setDefaultModel,
    makeDefault,
    setMakeDefault,
    relay,
    models,
    test,
    testing,
    error,
    saving: create.isPending || update.isPending,
    canSave,
    canTest,
    testHint,
    runTest,
    save,
  };
}

export type ProviderForm = ReturnType<typeof useProviderForm>;

export interface ProviderFieldsProps {
  form: ProviderForm;
  /** 引导页不显示名称、默认模型、设为默认（第一个自动默认，模型在下一步选）。 */
  compact?: boolean;
}

export function ProviderFields({ form, compact = false }: ProviderFieldsProps) {
  return (
    <div className="flex flex-col gap-4">
      {!form.editing && (
        <RadioGroup value={form.kind} aria-label="厂商" className="flex gap-3">
          {KIND_OPTIONS.map((o) => (
            <ProviderOption
              key={o.kind}
              name={o.label}
              kind={o.kind}
              selected={form.kind === o.kind}
              onSelect={() => form.setKind(o.kind)}
            />
          ))}
        </RadioGroup>
      )}

      {!compact && (
        <TextField
          label="名称"
          placeholder={kindLabel(form.kind)}
          value={form.name}
          onChange={(e) => form.setName(e.target.value)}
          maxLength={40}
        />
      )}
      {form.relay && (
        <TextField
          label="Base URL"
          placeholder="https://api.example-relay.com/v1"
          helper="中转站的接口地址，一般以 /v1 结尾"
          value={form.baseUrl}
          onChange={(e) => form.setBaseUrl(e.target.value)}
          inputMode="url"
          autoComplete="off"
        />
      )}
      <TextField
        label="API Key"
        type="password"
        autoComplete="off"
        placeholder={
          form.provider ? `不改就留空（现在是 ${form.provider.keyHint}）` : "粘贴你的 API Key"
        }
        helper="只保存在你的账号里，界面上只显示末尾 4 位"
        value={form.apiKey}
        onChange={(e) => form.setApiKey(e.target.value)}
      />

      {form.test && <TestResult result={form.test} />}

      {!compact && (
        <>
          <Select
            label="默认模型"
            value={form.defaultModel}
            onChange={(e) => form.setDefaultModel(e.target.value)}
            options={form.models.map((m) => ({ value: m, label: m }))}
            emptyText="测试连接成功后才能选"
          />
          <div className="flex items-center gap-3">
            <div className="flex flex-1 flex-col">
              <span className="text-base">设为默认 Provider</span>
              <span className="text-sm text-muted-foreground">新建 agent 时默认用它</span>
            </div>
            <Switch
              aria-label="设为默认 Provider"
              checked={form.makeDefault}
              onCheckedChange={form.setMakeDefault}
              disabled={form.provider?.isDefault}
            />
          </div>
        </>
      )}

      {form.error && (
        <p role="alert" className="m-0 text-sm text-status-failed">
          {form.error}
        </p>
      )}
    </div>
  );
}

/** 测试结果框：成功绿框写模型数，失败红框写原因。 */
function TestResult({ result }: { result: TestProviderResponse }) {
  return (
    <div
      role="status"
      className={`flex items-center gap-2.5 rounded-md border bg-muted px-3.5 py-3 ${
        result.ok ? "border-status-done" : "border-status-failed"
      }`}
    >
      <span
        aria-hidden="true"
        className={`size-2 shrink-0 rounded-full ${result.ok ? "bg-status-done" : "bg-status-failed"}`}
      />
      <div className="flex flex-col">
        <span className="text-base">{result.ok ? "连接成功" : "连接失败"}</span>
        <span className="text-sm text-muted-foreground">
          {result.ok ? `找到 ${result.models.length} 个可用模型` : result.detail}
        </span>
      </div>
    </div>
  );
}
