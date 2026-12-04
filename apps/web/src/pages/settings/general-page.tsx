import { useState } from "react";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { type Preferences, setPreferences, usePreferences } from "../../lib/preferences.ts";

import { SettingRow, SettingsGroup } from "./settings-group.tsx";

export function GeneralPage() {
  const preferences = usePreferences();
  const [error, setError] = useState("");
  function change(value: Partial<Preferences>) {
    try {
      setPreferences(value);
      setError("");
    } catch {
      setError("偏好设置没有保存成功，请检查浏览器存储权限。");
    }
  }
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">外观与使用</h1>
        <p className="m-0 text-sm text-muted-foreground">调整 SoloLab 的外观与日常使用习惯。</p>
      </header>
      <SettingsGroup title="外观">
        <SettingRow title="界面配色" description="选择 SoloLab 的显示主题。">
          {/* 三选一，用 ToggleGroup：方向键能在三个之间移动，读屏念「已按下」 */}
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label="界面配色"
            value={preferences.theme}
            onValueChange={(theme) => theme && change({ theme: theme as Preferences["theme"] })}
          >
            {(
              [
                ["system", "跟随系统"],
                ["light", "浅色"],
                ["dark", "深色"],
              ] as const
            ).map(([theme, label]) => (
              <ToggleGroupItem key={theme} value={theme} aria-label={label} title={label}>
                <span
                  aria-hidden="true"
                  className={`size-4 bg-current [mask-size:contain] [mask-position:center] [mask-repeat:no-repeat] ${theme === "system" ? "[mask-image:url(/icons/theme-system.svg)]" : theme === "light" ? "[mask-image:url(/icons/theme-light.svg)]" : "[mask-image:url(/icons/theme-dark.svg)]"}`}
                />
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup title="显示与输入">
        <SettingRow title="语言" description="应用界面的显示语言">
          <NativeSelect aria-label="语言" disabled className="w-46">
            <NativeSelectOption>简体中文</NativeSelectOption>
          </NativeSelect>
        </SettingRow>
        <SettingRow
          title="启动时恢复上次会话"
          description="开启后会用本地缓存秒开上次对话并在后台同步；关闭后每次启动直接进入新聊天。"
        >
          <Switch
            aria-label="启动时恢复上次会话"
            checked={preferences.codingRestoreLastSession}
            onCheckedChange={(checked) => change({ codingRestoreLastSession: checked })}
          />
        </SettingRow>
        <SettingRow
          title="默认权限"
          description="新建 Coding 对话时默认使用的执行与审批模式，会自动匹配各 Agent 对应的模式。"
        >
          <NativeSelect
            aria-label="默认权限"
            className="w-46"
            value={preferences.codingDefaultPermission}
            onChange={(event) =>
              change({
                codingDefaultPermission: event.target
                  .value as Preferences["codingDefaultPermission"],
              })
            }
          >
            <NativeSelectOption value="agent">跟随 Agent 默认</NativeSelectOption>
            <NativeSelectOption value="default">逐次确认（Default）</NativeSelectOption>
            <NativeSelectOption value="accept-edits">自动写文件（Accept Edits）</NativeSelectOption>
            <NativeSelectOption value="auto">完全自动（Auto）</NativeSelectOption>
            <NativeSelectOption value="plan">先做计划（Plan）</NativeSelectOption>
          </NativeSelect>
        </SettingRow>
        <SettingRow
          title="回复中按回车"
          description={
            preferences.codingFollowUp === "queue"
              ? "当前直接回车加入排队，⌘ + 回车打断并插话。"
              : "当前直接回车打断并插话，⌘ + 回车加入排队。"
          }
        >
          <NativeSelect
            aria-label="回复中按回车"
            className="w-46"
            value={preferences.codingFollowUp}
            onChange={(event) =>
              change({
                codingFollowUp: event.target.value as Preferences["codingFollowUp"],
              })
            }
          >
            <NativeSelectOption value="queue">排队等待（默认）</NativeSelectOption>
            <NativeSelectOption value="steer">立即插话</NativeSelectOption>
          </NativeSelect>
        </SettingRow>
      </SettingsGroup>
      {error && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
