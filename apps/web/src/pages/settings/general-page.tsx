import { useEffect, useState } from "react";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { allowNotifications, changeAutostart, readAutostart } from "../../lib/app-settings.ts";
import { isDesktop } from "../../lib/platform.ts";
import { type Preferences, setPreferences, usePreferences } from "../../lib/preferences.ts";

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
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">常规</h1>
        <p className="m-0 text-sm text-muted-foreground">调整 SoloLab 的外观与日常使用习惯。</p>
      </header>
      <section
        className="flex items-center justify-between gap-3 rounded-lg bg-muted p-5"
        aria-label="外观"
      >
        <h2 className="m-0 text-lg font-medium">外观</h2>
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
      </section>
      <section className="divide-y divide-border rounded-lg bg-muted px-5" aria-label="显示与输入">
        <SettingRow title="语言" description="应用界面的显示语言">
          <NativeSelect aria-label="语言" disabled className="w-46">
            <NativeSelectOption>简体中文</NativeSelectOption>
          </NativeSelect>
        </SettingRow>
        <SettingRow
          title="发送消息"
          description={
            preferences.sendMode === "enter" ? "使用 Shift + Enter 换行" : "使用 Enter 换行"
          }
        >
          <NativeSelect
            aria-label="发送消息"
            className="w-46"
            value={preferences.sendMode}
            onChange={(e) =>
              change({ sendMode: e.target.value === "modifier-enter" ? "modifier-enter" : "enter" })
            }
          >
            <NativeSelectOption value="enter">Enter 发送</NativeSelectOption>
            <NativeSelectOption value="modifier-enter">⌘ / Ctrl + Enter 发送</NativeSelectOption>
          </NativeSelect>
        </SettingRow>
      </section>
      <section className="divide-y divide-border rounded-lg bg-muted px-5" aria-label="启动与通知">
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
      </section>
      {error && (
        <p role="alert" className="m-0 text-sm text-status-failed">
          {error}
        </p>
      )}
    </div>
  );
}

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 py-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span>{title}</span>
        <span className="text-sm text-muted-foreground">{description}</span>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
