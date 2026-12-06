import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import {
  CONTENT_WIDTH_OPTIONS,
  type ContentWidth,
  type Preferences,
  setPreferences,
  usePreferences,
} from "../../lib/preferences.ts";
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

function ContentWidthToggle({
  ariaLabel,
  value,
  onChange,
}: {
  ariaLabel: string;
  value: ContentWidth;
  onChange: (width: ContentWidth) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      aria-label={ariaLabel}
      value={value}
      onValueChange={(width) => width && onChange(width as ContentWidth)}
    >
      {CONTENT_WIDTH_OPTIONS.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          aria-label={`${option.label}（${option.sizeLabel}）`}
          title={`${option.label} · ${option.description}`}
          className="px-2.5 text-xs tabular-nums"
        >
          {option.sizeLabel}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function GeneralPage() {
  const preferences = usePreferences();
  const { state: updater, checkForUpdates, quitAndInstall } = useAppUpdater();
  const [installing, setInstalling] = useState(false);

  function change(value: Partial<Preferences>) {
    try {
      setPreferences(value);
    } catch {
      toast.error("偏好设置没有保存成功，请检查本地存储权限。");
    }
  }

  async function handleUpdateAction() {
    try {
      if (updater.phase === "downloaded") {
        setInstalling(true);
        await quitAndInstall();
      } else {
        await checkForUpdates();
      }
    } catch (err) {
      setInstalling(false);
      toast.error(err instanceof Error ? err.message : "操作失败，请稍后重试。");
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">外观与使用</h1>
        <p className="m-0 text-sm text-muted-foreground">调整 SoloLab 的全局外观与版本更新。</p>
      </header>

      <SettingsGroup title="外观">
        <SettingRow title="界面配色" description="选择 SoloLab 的显示主题。">
          {/* 图标 + 文字三选一分段控件，一眼能看懂，同时保持方向键切换。 */}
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
              <ToggleGroupItem
                key={theme}
                value={theme}
                aria-label={label}
                className="gap-1.5 px-2.5 text-xs"
              >
                <span
                  aria-hidden="true"
                  className={`size-3.5 shrink-0 bg-current [mask-size:contain] [mask-position:center] [mask-repeat:no-repeat] ${theme === "system" ? "[mask-image:url(/icons/theme-system.svg)]" : theme === "light" ? "[mask-image:url(/icons/theme-light.svg)]" : "[mask-image:url(/icons/theme-dark.svg)]"}`}
                />
                <span>{label}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingRow>

        <SettingRow
          title="Coding 内容宽度"
          description="调整 Coding 对话消息与输入框的最大宽度，也可在 Coding 顶栏随时切换。"
        >
          <ContentWidthToggle
            ariaLabel="Coding 内容宽度"
            value={preferences.codingContentWidth}
            onChange={(codingContentWidth) => change({ codingContentWidth })}
          />
        </SettingRow>

        <SettingRow
          title="笔记正文宽度"
          description="调整笔记编辑区正文的最大宽度，也可在笔记顶栏随时切换。"
        >
          <ContentWidthToggle
            ariaLabel="笔记正文宽度"
            value={preferences.notesContentWidth}
            onChange={(notesContentWidth) => change({ notesContentWidth })}
          />
        </SettingRow>

        <SettingRow title="语言" description="应用界面的显示语言（暂仅支持简体中文）。">
          <span className="text-sm text-muted-foreground">简体中文</span>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title="Coding 偏好">
        <SettingRow
          title="Coding 会话与任务通知"
          description="启动恢复、默认权限、回复中按回车与桌面通知已归入 Coding 分组。"
        >
          <Button type="button" size="sm" variant="outline" asChild>
            <Link to="/settings/coding/general" replace>
              前往 Coding 通用偏好
            </Link>
          </Button>
        </SettingRow>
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
    </div>
  );
}
