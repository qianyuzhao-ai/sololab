import type { AgentColor } from "@sololab/protocol";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { AgentAvatar } from "../../components/agent-avatar.tsx";
import { ColorPicker } from "../../components/color-picker.tsx";
import { Select } from "../../components/select.tsx";
import { TextArea } from "../../components/text-area.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { ApiError, accountApi } from "../../lib/api.ts";
import { defaultModelChoice, modelChoices, parseModelChoice } from "../../lib/onboarding.ts";
import { useProviders } from "../../lib/use-providers.ts";
import { OnboardingFrame, OnboardingHeading } from "./frame.tsx";

/** 引导第 4 步：创建主 agent。顶上实时预览头像、名字、模型。 */
export function AgentStepPage() {
  const navigate = useNavigate();
  const { data: providers } = useProviders();
  const choices = useMemo(() => modelChoices(providers ?? []), [providers]);
  const [name, setName] = useState("管家");
  const [color, setColor] = useState<AgentColor>("purple");
  const [persona, setPersona] = useState("");
  const [model, setModel] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  // Provider 列表加载完，默认选默认 Provider 的默认模型。
  useEffect(() => {
    if (providers && !model) setModel(defaultModelChoice(providers));
  }, [providers, model]);

  const picked = parseModelChoice(model);
  const canCreate = name.trim().length > 0 && !!picked;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!picked) return;
    setSaving(true);
    setError(undefined);
    try {
      await accountApi.createAgent({
        name: name.trim(),
        color,
        persona: persona.trim(),
        model: picked,
      });
      await navigate({ to: "/onboarding/done" });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "没创建成功，稍后再试");
    } finally {
      setSaving(false);
    }
  }

  return (
    <OnboardingFrame step={4} back="/onboarding/profile">
      <div className="flex items-center gap-3.5 rounded-lg bg-muted px-4 py-3.5" aria-live="polite">
        <AgentAvatar color={color} size="l" primary />
        <span className="flex flex-col">
          <span className="text-base">{name.trim() || "还没起名字"}</span>
          <span className="text-sm text-muted-foreground">
            主 agent{picked ? ` · ${picked.model}` : ""}
          </span>
        </span>
      </div>

      <OnboardingHeading
        title="创建你的主 agent"
        subtitle="它负责跟你聊天，以后也由它把活分给其他 agent。"
      />

      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="名字"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={24}
        />
        <ColorPicker value={color} onChange={setColor} />
        <TextArea
          label="性格"
          placeholder="比如：温和、靠谱，说话简洁。拿不准的事先问我，别自己猜。"
          helper="会写进它的系统提示词里"
          value={persona}
          onChange={(e) => setPersona(e.target.value)}
          maxLength={2000}
        />
        <Select
          label="模型"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          options={choices.map((c) => ({ value: c.value, label: `${c.label}（${c.provider}）` }))}
          emptyText="还没有测试通过的 Provider"
        />
        {providers && choices.length === 0 && (
          <p className="m-0 text-sm text-muted-foreground">
            先回上一步
            <Link to="/onboarding/provider" className="mx-1 text-primary">
              接一个模型
            </Link>
            并测试通过。
          </p>
        )}
        {error && (
          <p role="alert" className="m-0 text-sm text-status-failed">
            {error}
          </p>
        )}
        <div className="flex justify-end pt-2">
          <Button type="submit" disabled={saving || !canCreate}>
            {saving && <Spinner data-icon="inline-start" />}
            创建
          </Button>
        </div>
      </form>
    </OnboardingFrame>
  );
}
