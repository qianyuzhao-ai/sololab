import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../../components/button.tsx";
import { detailLine, kindInitial, statusLine } from "../../lib/provider-labels.ts";
import { useProviders } from "../../lib/use-providers.ts";
import { ProviderFields, useProviderForm } from "../settings/provider-form.tsx";
import { OnboardingFrame, OnboardingHeading } from "./frame.tsx";

/**
 * 引导第 2 步：接一个模型。表单跟设置页共用。
 * 「下一步」要等测试连接成功才能点。已经在设置页加过、并且测试通过的，可以直接下一步。
 */
export function ProviderStepPage() {
  const navigate = useNavigate();
  const { data: providers } = useProviders();
  const form = useProviderForm();
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);

  const existing = providers ?? [];
  const usable = existing.some((p) => p.status === "ok");
  const showForm = existing.length === 0 || adding;
  const next = () => navigate({ to: "/onboarding/profile" });

  async function saveAndNext() {
    setSaving(true);
    const saved = await form.save();
    setSaving(false);
    if (saved) await next();
  }

  return (
    <OnboardingFrame step={2} back="/onboarding/welcome">
      <OnboardingHeading
        title="接一个模型"
        subtitle="SoloLab 不自带模型，用你自己的 API Key。Key 加密存在你的账号里，界面上只显示末尾几位。"
      />

      {existing.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {existing.map((p) => {
            const status = statusLine(p);
            return (
              <li key={p.id} className="flex items-center gap-3 rounded-lg bg-surface px-4 py-3">
                <span
                  aria-hidden="true"
                  className="flex size-9 items-center justify-center rounded-md bg-surface-2 text-title"
                >
                  {kindInitial(p.kind)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-body">{p.name}</span>
                  <span className="truncate text-footnote text-fg-muted">{detailLine(p)}</span>
                </span>
                <span
                  className={`text-caption ${status.tone === "failed" ? "text-status-failed" : "text-fg-muted"}`}
                >
                  {status.text}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {showForm ? (
        <>
          <ProviderFields form={form} compact />
          <div className="flex justify-end gap-3 pt-2">
            {adding && (
              <Button variant="ghost" onClick={() => setAdding(false)}>
                取消
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={form.runTest}
              loading={form.testing}
              disabled={!form.canTest}
              title={form.testHint}
            >
              测试连接
            </Button>
            <Button
              onClick={saveAndNext}
              loading={saving}
              disabled={!form.test?.ok}
              title={form.test?.ok ? undefined : "测试连接成功后才能继续"}
            >
              下一步
            </Button>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-3 pt-2">
          <Button variant="ghost" className="mr-auto" onClick={() => setAdding(true)}>
            再加一个
          </Button>
          <Button
            onClick={next}
            disabled={!usable}
            title={usable ? undefined : "至少要有一个测试通过的 Provider"}
          >
            下一步
          </Button>
        </div>
      )}
    </OnboardingFrame>
  );
}
