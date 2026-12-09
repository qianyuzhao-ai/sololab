import {
  DEFAULT_SCREENSHOT_SHORTCUT,
  formatShortcutForDisplay,
  isValidScreenshotAccelerator,
  type ScreenshotPermissionStatus,
  type ScreenshotSettings,
} from "@sololab/desktop/api";
import { Link } from "@tanstack/react-router";
import { RefreshCw, Scissors } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Kbd, KbdGroup } from "../../components/ui/kbd.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { isImeKey } from "../../lib/preferences.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

const CODE_TO_KEY: Record<string, string> = {
  Space: "Space",
  Tab: "Tab",
  Enter: "Return",
  Backspace: "Backspace",
  Delete: "Delete",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
};

function eventToAccelerator(event: KeyboardEvent): string | null {
  if (isImeKey(event)) return null;
  if (
    event.key === "Meta" ||
    event.key === "Control" ||
    event.key === "Alt" ||
    event.key === "Shift" ||
    event.key === "CapsLock"
  ) {
    return null;
  }

  // 要求至少包含 Command / Control / Option 之一，避免误把普通打字或 Shift+字母注册成全局快捷键。
  if (!event.metaKey && !event.ctrlKey && !event.altKey) {
    return null;
  }

  let mainKey: string | undefined;
  if (/^Key([A-Z])$/.test(event.code)) {
    mainKey = event.code.slice(3);
  } else if (/^Digit([0-9])$/.test(event.code)) {
    mainKey = event.code.slice(5);
  } else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) {
    mainKey = event.code;
  } else {
    mainKey = CODE_TO_KEY[event.code];
  }
  if (!mainKey) return null;

  const mods: string[] = [];
  if (event.ctrlKey) mods.push("Control");
  if (event.altKey) mods.push("Alt");
  if (event.shiftKey) mods.push("Shift");
  if (event.metaKey) mods.push("Command");

  const accelerator = `${mods.join("+")}+${mainKey}`;
  return isValidScreenshotAccelerator(accelerator) ? accelerator : null;
}

function isPureModifierKey(event: KeyboardEvent): boolean {
  return (
    event.key === "Meta" ||
    event.key === "Control" ||
    event.key === "Alt" ||
    event.key === "Shift" ||
    event.key === "CapsLock"
  );
}

function permissionBadge(status: ScreenshotPermissionStatus, t: (key: MessageKey) => string) {
  switch (status) {
    case "granted":
      return (
        <Badge variant="secondary" className="text-green-600 dark:text-green-400">
          {t("settings.screenshot.permission.granted")}
        </Badge>
      );
    case "denied":
    case "restricted":
      return (
        <Badge variant="secondary" className="text-red-600 dark:text-red-400">
          {t("settings.screenshot.permission.denied")}
        </Badge>
      );
    case "not-determined":
      return <Badge variant="secondary">{t("settings.screenshot.permission.notDetermined")}</Badge>;
    default:
      return <Badge variant="secondary">{t("common.unknown")}</Badge>;
  }
}

export function ScreenshotPage() {
  const { t } = useT();
  const [settings, setSettings] = useState<ScreenshotSettings>();
  const [permission, setPermission] = useState<ScreenshotPermissionStatus>("unknown");
  const [recording, setRecording] = useState(false);
  const [recordingHint, setRecordingHint] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const recordButtonRef = useRef<HTMLButtonElement>(null);

  const refreshState = useCallback(
    async (notify = false) => {
      if (!isDesktop) return;
      setRefreshing(true);
      try {
        const [s, p] = await Promise.all([
          desktop().screenshot.settings(),
          desktop().screenshot.permissionStatus(),
        ]);
        setSettings(s);
        setPermission(p);
        setLoadError("");
        if (notify) toast.success(t("settings.screenshot.refreshedToast"));
      } catch (reason) {
        const message =
          reason instanceof Error ? reason.message : t("settings.screenshot.loadFailed");
        if (notify) toast.error(message);
        else setLoadError(message);
      } finally {
        setRefreshing(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void refreshState(false);
    if (!isDesktop) return;
    return desktop().screenshot.onSettingsChanged((next) => setSettings(next));
  }, [refreshState]);

  const updateSettings = useCallback(
    async (next: { enabled: boolean; shortcut: string }) => {
      if (!isDesktop) return;
      setSaving(true);
      try {
        const saved = await desktop().screenshot.saveSettings(next);
        setSettings(saved);
        if (!saved.shortcutConflict) {
          toast.success(t("settings.screenshot.savedToast"));
        }
      } catch (reason) {
        toast.error(reason instanceof Error ? reason.message : t("settings.screenshot.saveFailed"));
      } finally {
        setSaving(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (!recording || !settings) return;

    const cancelRecording = () => {
      setRecording(false);
      setRecordingHint("");
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeKey(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        cancelRecording();
        return;
      }
      if (isPureModifierKey(event)) return;
      const accelerator = eventToAccelerator(event);
      if (!accelerator) {
        setRecordingHint(t("settings.screenshot.shortcut.invalidHint"));
        return;
      }
      cancelRecording();
      void updateSettings({ enabled: settings.enabled, shortcut: accelerator });
    };

    // 点弹窗其他区域或切走焦点时自动结束录制，防止残留监听劫持按键。
    const onPointerDown = (event: PointerEvent) => {
      if (recordButtonRef.current?.contains(event.target as Node)) return;
      cancelRecording();
    };
    const onBlur = () => cancelRecording();

    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("pointerdown", onPointerDown, { capture: true });
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("pointerdown", onPointerDown, { capture: true });
      window.removeEventListener("blur", onBlur);
    };
  }, [recording, settings, t, updateSettings]);

  const appShortcuts = [
    { label: t("settings.screenshot.appShortcuts.settings"), keys: ["⌘", ","] },
    { label: t("settings.screenshot.appShortcuts.leftSidebar"), keys: ["⌘", "["] },
    { label: t("settings.screenshot.appShortcuts.rightPanel"), keys: ["⌘", "]"] },
    { label: t("settings.screenshot.appShortcuts.coding"), keys: ["⌘", "1"] },
    { label: t("settings.screenshot.appShortcuts.notes"), keys: ["⌘", "2"] },
    { label: t("settings.screenshot.appShortcuts.canvas"), keys: ["⌘", "3"] },
    { label: t("settings.screenshot.appShortcuts.backFromSettings"), keys: ["Esc"] },
  ];

  const shortcutsSection = (
    <SettingsGroup title={t("settings.screenshot.group.appShortcuts")}>
      {appShortcuts.map((shortcut) => (
        <SettingRow key={shortcut.label} title={shortcut.label}>
          <KbdGroup>
            {shortcut.keys.map((key) => (
              <Kbd key={key}>{key}</Kbd>
            ))}
          </KbdGroup>
        </SettingRow>
      ))}
    </SettingsGroup>
  );

  if (!isDesktop) {
    return (
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="m-0 text-xl font-semibold tracking-tight">
            {t("settings.screenshot.title")}
          </h1>
          <p className="m-0 text-[13px] text-muted-foreground">
            {t("settings.screenshot.desktopOnlySubtitle")}
          </p>
        </header>
        <p className="m-0 text-xs text-muted-foreground">
          {t("settings.screenshot.desktopOnlyHint")}
        </p>
        {shortcutsSection}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold tracking-tight">
          {t("settings.screenshot.title")}
        </h1>
        <p className="m-0 text-[13px] text-muted-foreground">{t("settings.screenshot.subtitle")}</p>
      </header>

      {!settings ? (
        <p role="status" className="text-sm text-muted-foreground">
          {loadError || t("settings.screenshot.loading")}
        </p>
      ) : (
        <>
          <SettingsGroup title={t("settings.screenshot.group.shortcut")}>
            <SettingRow
              title={t("settings.screenshot.enable.title")}
              description={t("settings.screenshot.enable.description")}
            >
              <Switch
                aria-label={t("settings.screenshot.enable.title")}
                disabled={saving}
                checked={settings.enabled}
                onCheckedChange={(checked) => {
                  if (!checked) {
                    setRecording(false);
                    setRecordingHint("");
                  }
                  void updateSettings({ enabled: checked, shortcut: settings.shortcut });
                }}
              />
            </SettingRow>

            <SettingRow
              title={t("settings.screenshot.shortcut.title")}
              description={
                recording ? (
                  <span className="flex flex-col gap-1">
                    <span>{t("settings.screenshot.shortcut.recordingDesc")}</span>
                    {recordingHint && (
                      <span className="text-xs text-amber-600 dark:text-amber-400">
                        {recordingHint}
                      </span>
                    )}
                  </span>
                ) : (
                  t("settings.screenshot.shortcut.idleDesc")
                )
              }
            >
              <div className="flex items-center gap-2">
                <Button
                  ref={recordButtonRef}
                  type="button"
                  size="sm"
                  data-recording-shortcut={recording ? "true" : undefined}
                  variant={recording ? "default" : "outline"}
                  disabled={saving || !settings.enabled}
                  onClick={() => {
                    setRecordingHint("");
                    setRecording((prev) => !prev);
                  }}
                >
                  {recording ? (
                    t("settings.screenshot.shortcut.recordingBtn")
                  ) : (
                    <KbdGroup>
                      {formatShortcutForDisplay(settings.shortcut).map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                      ))}
                    </KbdGroup>
                  )}
                </Button>
                {settings.shortcut !== DEFAULT_SCREENSHOT_SHORTCUT && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={saving || !settings.enabled}
                    onClick={() => {
                      setRecording(false);
                      setRecordingHint("");
                      void updateSettings({
                        enabled: settings.enabled,
                        shortcut: DEFAULT_SCREENSHOT_SHORTCUT,
                      });
                    }}
                  >
                    {t("settings.screenshot.shortcut.resetDefault")}
                  </Button>
                )}
              </div>
            </SettingRow>

            {settings.shortcutConflict && (
              <div className="px-4 py-2.5 text-xs text-amber-600 dark:text-amber-400">
                {settings.shortcutConflict}
              </div>
            )}
          </SettingsGroup>

          <SettingsGroup title={t("settings.screenshot.group.permissionTest")}>
            <SettingRow
              title={
                <span className="inline-flex items-center gap-2">
                  {t("settings.screenshot.permission.title")}
                  {permissionBadge(permission, t)}
                </span>
              }
              description={t("settings.screenshot.permission.description")}
            >
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={refreshing}
                  onClick={() => void refreshState(true)}
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={refreshing ? "animate-spin" : undefined}
                  />
                  {t("settings.screenshot.permission.refresh")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void desktop().screenshot.openPermissionSettings()}
                >
                  {t("settings.screenshot.permission.openSettings")}
                </Button>
              </div>
            </SettingRow>

            <SettingRow
              title={t("settings.screenshot.captureNow.title")}
              description={t("settings.screenshot.captureNow.description")}
            >
              <Button
                type="button"
                size="sm"
                onClick={async () => {
                  const res = await desktop().screenshot.start();
                  if (!res.ok && res.message) {
                    toast.error(res.message);
                  }
                }}
              >
                <Scissors aria-hidden="true" className="size-3.5" />
                {t("settings.screenshot.captureNow.action")}
              </Button>
            </SettingRow>

            <SettingRow
              title={t("settings.screenshot.translateModel.title")}
              description={t("settings.screenshot.translateModel.description")}
            >
              <Button type="button" size="sm" variant="outline" asChild>
                <Link to="/settings/ai" hash="screenshot-translate" replace>
                  {t("settings.screenshot.translateModel.action")}
                </Link>
              </Button>
            </SettingRow>
          </SettingsGroup>

          {shortcutsSection}
        </>
      )}
    </div>
  );
}
