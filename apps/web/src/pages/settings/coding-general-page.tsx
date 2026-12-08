import { useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { openDesktopNotificationSettings, showDesktopNotification } from "../../lib/desktop.ts";
import { useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";
import { type Preferences, setPreferences, usePreferences } from "../../lib/preferences.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

export function CodingGeneralPage() {
  const { t } = useT();
  const preferences = usePreferences();
  const [testingNotification, setTestingNotification] = useState(false);
  const [testSent, setTestSent] = useState(false);

  function change(value: Partial<Preferences>) {
    try {
      setPreferences(value);
    } catch {
      toast.error(t("common.error.savePreferences"));
    }
  }

  async function handleTestNotification() {
    setTestingNotification(true);
    try {
      const result = await showDesktopNotification({
        kind: "test",
        tag: "test-notification",
        title: t("settings.codingGeneral.test.notificationTitle"),
        body: t("settings.codingGeneral.test.notificationBody"),
        silent: !preferences.codingDesktopNotificationSound,
        force: true,
      });
      if (!result.shown && result.reason === "unsupported") {
        toast.error(t("settings.codingGeneral.test.unsupported"));
        return;
      }
      setTestSent(true);
      toast.success(t("settings.codingGeneral.test.sentToast"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("settings.codingGeneral.test.sendFailed"));
    } finally {
      setTestingNotification(false);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">{t("settings.codingGeneral.title")}</h1>
        <p className="m-0 text-sm text-muted-foreground">{t("settings.codingGeneral.subtitle")}</p>
      </header>

      <SettingsGroup title={t("settings.codingGeneral.group.sessionInput")}>
        <SettingRow
          title={t("settings.codingGeneral.restore.title")}
          description={t("settings.codingGeneral.restore.description")}
        >
          <Switch
            aria-label={t("settings.codingGeneral.restore.title")}
            checked={preferences.codingRestoreLastSession}
            onCheckedChange={(checked) => change({ codingRestoreLastSession: checked })}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.codingGeneral.permission.title")}
          description={t("settings.codingGeneral.permission.description")}
        >
          <NativeSelect
            aria-label={t("settings.codingGeneral.permission.title")}
            className="w-52"
            value={preferences.codingDefaultPermission}
            onChange={(event) =>
              change({
                codingDefaultPermission: event.target
                  .value as Preferences["codingDefaultPermission"],
              })
            }
          >
            <NativeSelectOption value="agent">
              {t("settings.codingGeneral.permission.agent")}
            </NativeSelectOption>
            <NativeSelectOption value="default">
              {t("settings.codingGeneral.permission.default")}
            </NativeSelectOption>
            <NativeSelectOption value="accept-edits">
              {t("settings.codingGeneral.permission.acceptEdits")}
            </NativeSelectOption>
            <NativeSelectOption value="auto">
              {t("settings.codingGeneral.permission.auto")}
            </NativeSelectOption>
            <NativeSelectOption value="plan">
              {t("settings.codingGeneral.permission.plan")}
            </NativeSelectOption>
          </NativeSelect>
        </SettingRow>

        <SettingRow
          title={t("settings.codingGeneral.followUp.title")}
          description={
            preferences.codingFollowUp === "queue"
              ? t("settings.codingGeneral.followUp.descQueue")
              : t("settings.codingGeneral.followUp.descSteer")
          }
        >
          <NativeSelect
            aria-label={t("settings.codingGeneral.followUp.title")}
            className="w-52"
            value={preferences.codingFollowUp}
            onChange={(event) =>
              change({
                codingFollowUp: event.target.value as Preferences["codingFollowUp"],
              })
            }
          >
            <NativeSelectOption value="queue">
              {t("settings.codingGeneral.followUp.queue")}
            </NativeSelectOption>
            <NativeSelectOption value="steer">
              {t("settings.codingGeneral.followUp.steer")}
            </NativeSelectOption>
          </NativeSelect>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("settings.codingGeneral.group.notifications")}>
        <SettingRow
          title={t("settings.codingGeneral.notify.title")}
          description={t("settings.codingGeneral.notify.description")}
        >
          <Switch
            aria-label={t("settings.codingGeneral.notify.title")}
            checked={preferences.codingDesktopNotifications}
            onCheckedChange={(checked) => {
              setTestSent(false);
              change({ codingDesktopNotifications: checked });
            }}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.codingGeneral.sound.title")}
          description={t("settings.codingGeneral.sound.description")}
        >
          <Switch
            aria-label={t("settings.codingGeneral.sound.title")}
            disabled={!preferences.codingDesktopNotifications}
            checked={preferences.codingDesktopNotificationSound}
            onCheckedChange={(checked) => change({ codingDesktopNotificationSound: checked })}
          />
        </SettingRow>

        {isDesktop && (
          <SettingRow
            title={t("settings.codingGeneral.test.title")}
            description={
              <span className="flex flex-col gap-1">
                <span>{t("settings.codingGeneral.test.description")}</span>
                {testSent && (
                  <span className="text-xs text-green-600 dark:text-green-400">
                    {t("settings.codingGeneral.test.sentHint")}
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
                {testingNotification
                  ? t("settings.codingGeneral.test.sending")
                  : t("settings.codingGeneral.test.send")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void openDesktopNotificationSettings().catch((err) =>
                    toast.error(
                      err instanceof Error
                        ? err.message
                        : t("settings.codingGeneral.test.openSettingsFailed"),
                    ),
                  )
                }
              >
                {t("settings.codingGeneral.test.openSystemSettings")}
              </Button>
            </div>
          </SettingRow>
        )}
      </SettingsGroup>
    </div>
  );
}
