import type { ProviderView } from "@sololab/protocol";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { statusLine } from "../../lib/provider-labels.ts";
import { useProviderActions } from "../../lib/use-providers.ts";
import { useProviderForm } from "./provider-form.tsx";
import { panelClass } from "./provider-ui.tsx";

export function ProviderConnection({ provider }: { provider: ProviderView }) {
  const form = useProviderForm({ provider, preserveDraft: true });
  const [changingKey, setChangingKey] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saved, setSaved] = useState(false);
  const { remove } = useProviderActions();
  const navigate = useNavigate();
  const baseUrl =
    provider.baseUrl ??
    (
      {
        deepseek: "https://api.deepseek.com",
        openai: "https://api.openai.com/v1",
        anthropic: "https://api.anthropic.com/v1",
      } as const
    )[provider.kind as "deepseek"];
  const status = statusLine(provider);
  return (
    <>
      <form
        className="flex flex-col gap-4"
        onChange={() => setSaved(false)}
        onSubmit={async (e) => {
          e.preventDefault();
          if (await form.save()) {
            setSaved(true);
            setChangingKey(false);
            form.setApiKey("");
          }
        }}
      >
        <fieldset disabled={form.saving} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          <section className={panelClass} aria-label="连接设置">
            <TextField
              label="配置名称"
              required
              value={form.name}
              maxLength={40}
              onChange={(e) => form.setName(e.target.value)}
            />
            <TextField
              label="接口地址"
              value={form.relay ? form.baseUrl : baseUrl}
              readOnly={!form.relay}
              onChange={(e) => form.setBaseUrl(e.target.value)}
              autoComplete="off"
              inputMode="url"
            />
            <div className="flex flex-wrap items-end gap-4">
              <div className="min-w-0 flex-1">
                {changingKey ? (
                  <TextField
                    label="API Key"
                    type="password"
                    autoComplete="off"
                    value={form.apiKey}
                    placeholder="输入新的 API Key"
                    onChange={(e) => form.setApiKey(e.target.value)}
                  />
                ) : (
                  <TextField label="API Key" value={provider.keyHint} readOnly />
                )}
              </div>
              <Button
                variant="outline"
                onClick={() => {
                  if (changingKey) form.setApiKey("");
                  setChangingKey(!changingKey);
                }}
                type="button"
              >
                {changingKey ? "取消更换" : "更换 Key"}
              </Button>
            </div>
            <p className="m-0 text-xs text-muted-foreground">
              Key 加密保存，不会在界面中显示完整内容。
            </p>
            <div className="flex items-center justify-between gap-3">
              <span
                role="status"
                className={`text-sm ${form.test?.ok === false ? "text-status-failed" : form.test?.ok ? "text-status-done" : "text-muted-foreground"}`}
              >
                {form.test
                  ? form.test.ok
                    ? `连接正常 · ${form.test.models.length} 个模型`
                    : form.test.detail
                  : status.text}
              </span>
              <Button
                variant="outline"
                onClick={form.runTest}
                title={form.testHint}
                disabled={form.testing || !form.canTest || form.saving}
                type="button"
              >
                {form.testing && <Spinner data-icon="inline-start" />}
                测试连接
              </Button>
            </div>
          </section>
          <section className={`${panelClass} flex-row items-center justify-between`}>
            <div className="flex flex-col gap-1">
              <span>设为默认配置</span>
              <span className="text-sm text-muted-foreground">
                新建 Agent 时优先使用，已有 Agent 不受影响。
              </span>
            </div>
            <Switch
              aria-label="设为默认配置"
              checked={form.makeDefault}
              onCheckedChange={form.setMakeDefault}
              disabled={provider.isDefault}
            />
          </section>
          {form.error && (
            <p role="alert" className="m-0 text-sm text-status-failed">
              {form.error}
            </p>
          )}
          <div className="sticky -bottom-6 z-10 flex flex-wrap items-center gap-3 border-t border-border bg-background py-4">
            <Button variant="ghost" onClick={() => setDeleting(true)} type="button">
              删除服务商
            </Button>
            <span className="mr-auto text-xs text-muted-foreground" role="status">
              {saved ? "配置已保存" : "更改仅在保存后生效"}
            </span>
            <Button
              variant="outline"
              onClick={() => navigate({ to: "/settings/providers" })}
              type="button"
            >
              取消
            </Button>
            <Button type="submit" disabled={form.saving || !form.canSave || form.testing}>
              {form.saving && <Spinner data-icon="inline-start" />}
              保存配置
            </Button>
          </div>
        </fieldset>
      </form>
      <Dialog
        open={deleting}
        onOpenChange={setDeleting}
        size="s"
        title={`删除「${provider.name}」？`}
        description="保存的 Key 和连接配置会删除，已有的对话记录会保留。"
        footer={
          <div className="ml-auto flex gap-3">
            <Button variant="outline" onClick={() => setDeleting(false)} type="button">
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                remove.mutate(provider.id, {
                  onSuccess: () => {
                    void navigate({ to: "/settings/providers" });
                  },
                })
              }
              disabled={remove.isPending}
              type="button"
            >
              {remove.isPending && <Spinner data-icon="inline-start" />}
              删除
            </Button>
          </div>
        }
      >
        {remove.error && (
          <p role="alert" className="m-0 text-status-failed">
            {remove.error.message}
          </p>
        )}
      </Dialog>
    </>
  );
}
