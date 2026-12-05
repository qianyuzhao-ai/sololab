import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { showDesktopNotification } from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";
import { type Preferences, setPreferences, usePreferences } from "../../lib/preferences.ts";
import { useAppUpdater } from "../../lib/use-app-updater.ts";

import { SettingRow, SettingsGroup } from "./settings-group.tsx";

function updateDescription(state: ReturnType<typeof useAppUpdater>["state"]): string {
  switch (state.phase) {
    case "disabled":
      return state.message ?? "当前版本未启用自动更新。";
    case "checking":
      return "正在检查 GitHub Releases 上的新版本…";
    case "available":
      return `发现新版本 v${state.availableVersion ?? "未知"}，准备下载…`;
    case "downloading":
      return `正在后台下载 v${state.availableVersion ?? "新版本"}（${state.progress ?? 0}%）…`;
    case "downloaded":
      return `新版本 v${state.availableVersion ?? "未知"} 已下载就绪，重启后完成安装。`;
    case "not-available":
      return "当前已是最新版本。";
    case "error":
      return state.message ? `检查更新出错：${state.message}` : "检查更新失败，请稍后重试。";
    default:
      return "启动后与每 4 小时自动检查 GitHub Releases 更新。";
  }
}

export function GeneralPage() {
  const preferences = usePreferences();
  const { state: updater, checkForUpdates, quitAndInstall } = useAppUpdater();
  const [error, setError] = useState("");
  const [installing, setInstalling] = useState(false);
  const [testingNotification, setTestingNotification] = useState(false);

  function change(value: Partial<Preferences>) {
    try {
      setPreferences(value);
      setError("");
    } catch {
      setError("偏好设置没有保存成功，请检查浏览器存储权限。");
    }
  }

  async function handleTestNotification() {
    setError("");
    setTestingNotification(true);
    try {
      const result = await showDesktopNotification({
        kind: "test",
        tag: "test-notification",
        title: "SoloLab 通知测试",
        body: "桌面通知已就绪，Agent 完成任务或需要确认时会提醒你。",
        silent: !preferences.codingDesktopNotificationSound,
        force: true,
      });
      if (!result.shown && result.reason === "unsupported") {
        setError("当前系统环境不支持桌面通知。");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送测试通知失败，请检查系统通知权限。");
    } finally {
      setTestingNotification(false);
    }
  }

  async function handleUpdateAction() {
    setError("");
    try {
      if (updater.phase === "downloaded") {
        setInstalling(true);
        await quitAndInstall();
      } else {
        await checkForUpdates();
      }
    } catch (err) {
      setInstalling(false);
      setError(err instanceof Error ? err.message : "操作失败，请稍后重试。");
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
      <SettingsGroup title="通知">
        <SettingRow
          title="桌面通知"
          description="当 Agent 完成任务、需要权限审批或等待决策，且窗口不在当前对话时推送系统通知。"
        >
          <Switch
            aria-label="桌面通知"
            checked={preferences.codingDesktopNotifications}
            onCheckedChange={(checked) => change({ codingDesktopNotifications: checked })}
          />
        </SettingRow>
        <SettingRow title="通知提示音" description="发送桌面通知时播放系统默认提示音。">
          <Switch
            aria-label="通知提示音"
            disabled={!preferences.codingDesktopNotifications}
            checked={preferences.codingDesktopNotificationSound}
            onCheckedChange={(checked) => change({ codingDesktopNotificationSound: checked })}
          />
        </SettingRow>
        {isDesktop && (
          <SettingRow
            title="测试系统通知"
            description="立即发送一条测试通知，确认 macOS 已允许 SoloLab 显示通知横幅。"
          >
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!preferences.codingDesktopNotifications || testingNotification}
              onClick={() => void handleTestNotification()}
            >
              {testingNotification ? "发送中…" : "发送测试"}
            </Button>
          </SettingRow>
        )}
      </SettingsGroup>
      <SettingsGroup title="关于与更新">
        <SettingRow
          title={`SoloLab v${updater.currentVersion}`}
          description={updateDescription(updater)}
        >
          {updater.phase === "downloaded" ? (
            <Button
              type="button"
              size="sm"
              disabled={installing}
              onClick={() => void handleUpdateAction()}
            >
              {installing ? "正在重启…" : "重启更新"}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={
                updater.phase === "disabled" ||
                updater.phase === "checking" ||
                updater.phase === "downloading"
              }
              onClick={() => void handleUpdateAction()}
            >
              {updater.phase === "checking"
                ? "检查中…"
                : updater.phase === "downloading"
                  ? `下载中 ${updater.progress ?? 0}%`
                  : updater.phase === "disabled"
                    ? "暂不可用"
                    : "检查更新"}
            </Button>
          )}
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
