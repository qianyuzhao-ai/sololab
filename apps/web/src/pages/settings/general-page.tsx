import { useEffect, useState } from "react";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { allowNotifications, changeAutostart, readAutostart } from "../../lib/app-settings.ts";
import { isDesktop } from "../../lib/platform.ts";
import { type Preferences, setPreferences, usePreferences } from "../../lib/preferences.ts";

import { SettingRow, SettingsGroup } from "./settings-group.tsx";

export function GeneralPage() {
  const preferences = usePreferences();
  const [error, setError] = useState("");
  const [startup, setStartup] = useState<boolean | null>(isDesktop ? null : false);
  const [startupBusy, setStartupBusy] = useState(false);
  const [notificationBusy, setNotificationBusy] = useState(false);
  useEffect(() => {
    if (isDesktop)
      void readAutostart()
        .then(setStartup)
        .catch(() => setError("读取登录启动设置失败，请重试。"));
  }, []);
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
      </SettingsGroup>
      <SettingsGroup title="启动与通知">
        <SettingRow title="登录时启动" description="登录电脑后自动打开 SoloLab（桌面端支持）">
          <Switch
            aria-label="登录时启动"
            checked={startup === true}
            disabled={!isDesktop || startup === null || startupBusy}
            onCheckedChange={async (enabled) => {
              setStartupBusy(true);
              try {
                setStartup(await changeAutostart(enabled));
                setError("");
              } catch {
                setError("登录启动设置没有修改成功，请检查系统权限。");
              } finally {
                setStartupBusy(false);
              }
            }}
          />
        </SettingRow>
        <SettingRow title="任务完成通知" description="任务完成或需要你回复时提醒">
          <Switch
            aria-label="任务完成通知"
            checked={preferences.notifications}
            disabled={notificationBusy}
            onCheckedChange={async (on) => {
              setNotificationBusy(true);
              try {
                if (on && !(await allowNotifications())) {
                  setError("请在系统或浏览器中允许 SoloLab 发送通知。");
                  return;
                }
              } catch {
                setError("通知权限申请失败，请检查系统设置。");
                return;
              } finally {
                setNotificationBusy(false);
              }
              change({ notifications: on });
            }}
          />
        </SettingRow>
      </SettingsGroup>
      {error && (
        <p role="alert" className="m-0 text-sm text-status-failed">
          {error}
        </p>
      )}
    </div>
  );
}
