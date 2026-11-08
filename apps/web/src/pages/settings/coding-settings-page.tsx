import { useState } from "react";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import {
  readDefaultCodingSafetyMode,
  type SavedSafetyMode,
  saveDefaultCodingSafetyMode,
} from "../../lib/coding/project-safety.ts";

import { setPreferences, usePreferences } from "../../lib/preferences.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

export function CodingEditorSettingsPage() {
  const [mode, setMode] = useState(readDefaultCodingSafetyMode);
  const { codingFollowUp } = usePreferences();
  const [error, setError] = useState("");
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">编辑器</h1>
        <p className="text-sm text-muted-foreground">管理 Coding 工作台的审批和消息发送方式。</p>
      </header>
      <SettingsGroup title="审批">
        <SettingRow title="默认安全模式" description="适用于尚未单独设置安全模式的项目。">
          <NativeSelect
            aria-label="默认安全模式"
            value={mode}
            onChange={(event) => {
              const value = event.target.value;
              const next: SavedSafetyMode =
                value === "readOnly" || value === "ask" ? value : "automatic";
              try {
                saveDefaultCodingSafetyMode(next);
                setMode(next);
                setError("");
              } catch {
                setError("默认安全模式保存失败。");
              }
            }}
          >
            <NativeSelectOption value="automatic">自动</NativeSelectOption>
            <NativeSelectOption value="ask">请求批准</NativeSelectOption>
            <NativeSelectOption value="readOnly">只读</NativeSelectOption>
          </NativeSelect>
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup title="消息">
        <SettingRow
          title="后续消息处理方式"
          description={
            codingFollowUp === "queue"
              ? "模型回复中，Enter 排队，⌘ + Enter 引导对话。"
              : "模型回复中，Enter 引导对话，⌘ + Enter 排队。"
          }
        >
          <NativeSelect
            aria-label="后续消息处理方式"
            value={codingFollowUp}
            onChange={(event) => {
              try {
                setPreferences({
                  codingFollowUp: event.target.value === "queue" ? "queue" : "steer",
                });
                setError("");
              } catch {
                setError("后续消息处理方式保存失败。");
              }
            }}
          >
            <NativeSelectOption value="queue">排队</NativeSelectOption>
            <NativeSelectOption value="steer">引导对话</NativeSelectOption>
          </NativeSelect>
        </SettingRow>
      </SettingsGroup>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
