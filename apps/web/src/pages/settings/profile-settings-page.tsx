import { EMPTY_PROFILE, type UserProfile } from "@sololab/protocol";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { TextArea } from "../../components/text-area.tsx";
import { TextField } from "../../components/text-field.tsx";
import { accountApi } from "../../lib/api.ts";
import { profileKey } from "../onboarding/profile-page.tsx";

/** 停手多久后自动保存。 */
const SAVE_DELAY_MS = 800;

type SaveState = "idle" | "saving" | "saved" | "failed";

/** 设置 → 关于你。改完自动保存（停手 0.8 秒后），按 Figma「设置 · 关于你」。 */
export function ProfileSettingsPage() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: profileKey, queryFn: accountApi.profile });
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // 只在第一次拿到数据时填进来；之后以输入框为准。
  useEffect(() => {
    if (data && !profile) setProfile(data);
  }, [data, profile]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function change(key: keyof UserProfile, value: string) {
    if (!profile) return;
    const next = { ...profile, [key]: value };
    setProfile(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setState("saving");
      try {
        const saved = await accountApi.saveProfile(next);
        queryClient.setQueryData(profileKey, saved);
        setState("saved");
      } catch {
        setState("failed");
      }
    }, SAVE_DELAY_MS);
  }

  const p = profile ?? EMPTY_PROFILE;
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">关于你</h1>
        <p className="m-0 text-muted-foreground">所有 agent 都会参考这些信息。改完自动保存。</p>
      </header>
      <TextField
        label="怎么称呼你"
        value={p.name}
        disabled={!profile}
        onChange={(e) => change("name", e.target.value)}
        maxLength={40}
        autoComplete="nickname"
      />
      <TextArea
        label="背景"
        placeholder="比如：独立开发者，平时写 TypeScript"
        helper="写得越具体，agent 回答越贴合你"
        value={p.background}
        disabled={!profile}
        onChange={(e) => change("background", e.target.value)}
        maxLength={2000}
      />
      <TextArea
        label="偏好"
        placeholder="比如：回答简短直接，先给结论"
        helper="比如回答长短、语气、常用的语言和工具"
        value={p.preferences}
        disabled={!profile}
        onChange={(e) => change("preferences", e.target.value)}
        maxLength={2000}
      />
      <p
        className="m-0 flex h-4 items-center gap-1.5 text-xs text-muted-foreground"
        aria-live="polite"
      >
        {state === "saving" && "正在保存…"}
        {state === "saved" && (
          <>
            <CheckIcon
              size={20}
              aria-hidden="true"
              width={16}
              height={16}
              className="text-status-done"
            />
            已保存
          </>
        )}
        {state === "failed" && <span className="text-status-failed">没保存上，再改一下会重试</span>}
      </p>
    </div>
  );
}
