import { useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { openDesktopNotificationSettings, showDesktopNotification } from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";
import { type Preferences, setPreferences, usePreferences } from "../../lib/preferences.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

export function CodingGeneralPage() {
  const preferences = usePreferences();
  const [testingNotification, setTestingNotification] = useState(false);
  const [testSent, setTestSent] = useState(false);

  function change(value: Partial<Preferences>) {
    try {
      setPreferences(value);
    } catch {
      toast.error("偏好设置没有保存成功，请检查本地存储权限。");
    }
  }

  async function handleTestNotification() {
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
        toast.error("当前系统环境不支持桌面通知。");
        return;
      }
      setTestSent(true);
      toast.success("已发送测试通知");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "发送测试通知失败，请检查系统通知权限。");
    } finally {
      setTestingNotification(false);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">通用偏好</h1>
        <p className="m-0 text-sm text-muted-foreground">
          配置 Coding 工作台的会话恢复、默认权限、发送习惯与任务通知。
        </p>
      </header>

      <SettingsGroup title="会话与输入">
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

      <SettingsGroup title="任务通知">
        <SettingRow
          title="桌面通知"
          description="当 Agent 完成任务、需要权限审批或等待决策，且窗口不在当前对话时推送系统通知。"
        >
          <Switch
            aria-label="桌面通知"
            checked={preferences.codingDesktopNotifications}
            onCheckedChange={(checked) => {
              setTestSent(false);
              change({ codingDesktopNotifications: checked });
            }}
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
            description={
              <span className="flex flex-col gap-1">
                <span>立即发送一条测试通知，确认 macOS 已允许 SoloLab 显示通知横幅。</span>
                {testSent && (
                  <span className="text-xs text-green-600 dark:text-green-400">
                    已发送测试通知；若未看到横幅，请检查 macOS 通知权限与勿扰模式。
                  </span>
                )}
              </span>
            }
          >
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!preferences.codingDesktopNotifications || testingNotification}
                onClick={() => void handleTestNotification()}
              >
                {testingNotification ? "发送中…" : "发送测试"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void openDesktopNotificationSettings().catch((err) =>
                    toast.error(err instanceof Error ? err.message : "无法打开系统通知设置"),
                  )
                }
              >
                系统通知设置
              </Button>
            </div>
          </SettingRow>
        )}
      </SettingsGroup>
    </div>
  );
}
