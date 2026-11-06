import { EMPTY_PROFILE, type UserProfile } from "@sololab/protocol";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { TextArea } from "../../components/text-area.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { ApiError, accountApi } from "../../lib/api.ts";
import { OnboardingFrame, OnboardingHeading } from "./frame.tsx";

export const profileKey = ["profile"] as const;

/** 引导第 3 步：关于你。三项都能空着，也可以整页跳过。 */
export function ProfileStepPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: profileKey, queryFn: accountApi.profile });
  const [profile, setProfile] = useState<UserProfile>(EMPTY_PROFILE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  // 之前填过的（比如中途退出又回来），读出来接着改。
  useEffect(() => {
    if (data) setProfile(data);
  }, [data]);

  const next = () => navigate({ to: "/onboarding/agent" });
  const set = (key: keyof UserProfile) => (value: string) =>
    setProfile((p) => ({ ...p, [key]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(undefined);
    try {
      const saved = await accountApi.saveProfile(profile);
      queryClient.setQueryData(profileKey, saved);
      await next();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "没保存成功，稍后再试");
    } finally {
      setSaving(false);
    }
  }

  return (
    <OnboardingFrame step={3} back="/onboarding/provider">
      <OnboardingHeading
        title="说说你自己"
        subtitle="agent 会参考这些来回答你。都可以不填，以后在设置里改。"
      />
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="怎么称呼你"
          value={profile.name}
          onChange={(e) => set("name")(e.target.value)}
          maxLength={40}
          autoComplete="nickname"
        />
        <TextArea
          label="背景"
          placeholder="比如：独立开发者，平时写 TypeScript"
          helper="写得越具体，agent 回答越贴合你"
          value={profile.background}
          onChange={(e) => set("background")(e.target.value)}
          maxLength={2000}
        />
        <TextArea
          label="偏好"
          placeholder="比如：回答简短直接，先给结论"
          helper="回答长短、语气、常用的语言和工具"
          value={profile.preferences}
          onChange={(e) => set("preferences")(e.target.value)}
          maxLength={2000}
        />
        {error && (
          <p role="alert" className="m-0 text-sm text-status-failed">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="ghost" onClick={next} type="button">
            跳过
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner data-icon="inline-start" />}
            下一步
          </Button>
        </div>
      </form>
    </OnboardingFrame>
  );
}
