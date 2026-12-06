import {
  DEFAULT_SCREENSHOT_SHORTCUT,
  formatShortcutForDisplay,
  isValidScreenshotAccelerator,
  type ScreenshotPermissionStatus,
  type ScreenshotSettings,
} from "@sololab/desktop/api";
import { Link } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Kbd, KbdGroup } from "../../components/ui/kbd.tsx";
import { Switch } from "../../components/ui/switch.tsx";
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

function permissionBadge(status: ScreenshotPermissionStatus) {
  switch (status) {
    case "granted":
      return (
        <Badge variant="secondary" className="text-green-600 dark:text-green-400">
          已授权
        </Badge>
      );
    case "denied":
    case "restricted":
      return (
        <Badge variant="secondary" className="text-red-600 dark:text-red-400">
          未授权
        </Badge>
      );
    case "not-determined":
      return <Badge variant="secondary">待系统授权</Badge>;
    default:
      return <Badge variant="secondary">未知</Badge>;
  }
}

export function ScreenshotPage() {
  const [settings, setSettings] = useState<ScreenshotSettings>();
  const [permission, setPermission] = useState<ScreenshotPermissionStatus>("unknown");
  const [recording, setRecording] = useState(false);
  const [recordingHint, setRecordingHint] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const recordButtonRef = useRef<HTMLButtonElement>(null);

  const refreshState = useCallback(async (notify = false) => {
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
      if (notify) toast.success("已刷新屏幕录制权限状态");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "读取截屏设置失败";
      if (notify) toast.error(message);
      else setLoadError(message);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refreshState(false);
    if (!isDesktop) return;
    return desktop().screenshot.onSettingsChanged((next) => setSettings(next));
  }, [refreshState]);

  const updateSettings = useCallback(async (next: { enabled: boolean; shortcut: string }) => {
    if (!isDesktop) return;
    setSaving(true);
    try {
      const saved = await desktop().screenshot.saveSettings(next);
      setSettings(saved);
      if (!saved.shortcutConflict) {
        toast.success("截屏设置已更新");
      }
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "保存截屏设置失败");
    } finally {
      setSaving(false);
    }
  }, []);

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
        setRecordingHint("组合键需包含 ⌘ / ⌥ / ⌃ 修饰键（例如 ⌘⇧A），按 Esc 取消。");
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
  }, [recording, settings, updateSettings]);

  if (!isDesktop) {
    return (
      <div className="flex flex-col gap-4">
        <header className="flex flex-col gap-1">
          <h1 className="m-0 text-2xl font-semibold">截屏</h1>
          <p className="m-0 text-sm text-muted-foreground">
            设置全局截屏快捷键、系统录屏权限与图内文字翻译模型。
          </p>
        </header>
        <p className="text-sm text-muted-foreground">请在 Mac App 中使用截屏与快捷键设置。</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">截屏</h1>
        <p className="m-0 text-sm text-muted-foreground">
          支持在任意界面通过快捷键截屏，添加形状与标注、原位翻译图中文字、下载保存或确认直接写入剪贴板。
        </p>
      </header>

      {!settings ? (
        <p role="status" className="text-sm text-muted-foreground">
          {loadError || "正在读取设置…"}
        </p>
      ) : (
        <>
          <SettingsGroup title="全局快捷键">
            <SettingRow
              title="启用全局截屏快捷键"
              description="开启后，即使 SoloLab 在后台或隐藏状态，也能直接唤起截屏。"
            >
              <Switch
                aria-label="启用全局截屏快捷键"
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
              title="截屏快捷键"
              description={
                recording ? (
                  <span className="flex flex-col gap-1">
                    <span>请直接按下含 ⌘ / ⌥ / ⌃ 的组合键，点击空白处或按 Esc 取消。</span>
                    {recordingHint && (
                      <span className="text-xs text-amber-600 dark:text-amber-400">
                        {recordingHint}
                      </span>
                    )}
                  </span>
                ) : (
                  "点击按钮后按下含 ⌘ / ⌥ / ⌃ 的组合键，点击空白处或按 Esc 取消。"
                )
              }
            >
              <div className="flex items-center gap-2">
                <Button
                  ref={recordButtonRef}
                  type="button"
                  size="sm"
                  variant={recording ? "default" : "outline"}
                  disabled={saving || !settings.enabled}
                  onClick={() => {
                    setRecordingHint("");
                    setRecording((prev) => !prev);
                  }}
                >
                  {recording ? (
                    "请按下组合键…"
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
                    恢复默认
                  </Button>
                )}
              </div>
            </SettingRow>

            {settings.shortcutConflict && (
              <div className="py-2.5 text-xs text-amber-600 dark:text-amber-400">
                {settings.shortcutConflict}
              </div>
            )}
          </SettingsGroup>

          <SettingsGroup title="权限与测试">
            <SettingRow
              title={
                <span className="inline-flex items-center gap-2">
                  屏幕录制权限
                  {permissionBadge(permission)}
                </span>
              }
              description="macOS 需要授权「录屏与系统录音」才能采集其他应用窗口画面；授权后若仍无法采集，重开一次 SoloLab 即可生效。"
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
                  刷新状态
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void desktop().screenshot.openPermissionSettings()}
                >
                  打开系统设置
                </Button>
              </div>
            </SettingRow>

            <SettingRow
              title="立即截屏"
              description="马上发起一次全屏框选截图，测试当前环境与标注工具。"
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
                开始截屏
              </Button>
            </SettingRow>

            <SettingRow
              title="图内文字翻译模型"
              description="截屏翻译的 API 密钥、模型与默认目标语言已统一并入「AI 模型」设置。"
            >
              <Button type="button" size="sm" variant="outline" asChild>
                <Link to="/settings/ai" hash="screenshot-translate" replace>
                  前往截屏翻译设置 ↗
                </Link>
              </Button>
            </SettingRow>
          </SettingsGroup>
        </>
      )}
    </div>
  );
}
