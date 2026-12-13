import { Check, Copy, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SoloLabMascot } from "../../components/sololab-mascot.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import { useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";
import { useAppUpdater } from "../../lib/use-app-updater.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

export function AboutPage() {
  const { t, locale } = useT();
  const isEn = locale === "en";
  const { state: updater, checkForUpdates, quitAndInstall } = useAppUpdater();
  const [installing, setInstalling] = useState(false);
  const [copiedVersion, setCopiedVersion] = useState(false);

  const version = updater.currentVersion || __APP_VERSION__;
  const busy =
    updater.phase === "checking" ||
    updater.phase === "available" ||
    updater.phase === "downloading" ||
    installing;
  const ready = updater.phase === "downloaded";
  const disabled = updater.phase === "disabled";

  const handleUpdateClick = async () => {
    if (busy || disabled) return;
    if (ready) {
      setInstalling(true);
      try {
        await quitAndInstall();
      } catch {
        setInstalling(false);
      }
      return;
    }
    await checkForUpdates().catch(() => {});
  };

  const handleCopyVersion = () => {
    void navigator.clipboard
      .writeText(`v${version}`)
      .then(() => {
        setCopiedVersion(true);
        toast.success(isEn ? "Version copied" : "已复制版本号");
        window.setTimeout(() => setCopiedVersion(false), 1600);
      })
      .catch(() => {});
  };

  let statusDescription: string;
  if (installing) {
    statusDescription = isEn ? "Restarting to install the update..." : "正在重启并安装新版本…";
  } else if (ready) {
    statusDescription = isEn
      ? `Version v${updater.availableVersion ?? ""} is ready to install.`
      : `新版本 v${updater.availableVersion ?? ""} 已下载完成，重启即可更新。`;
  } else if (updater.phase === "checking" || updater.phase === "available") {
    statusDescription = isEn ? "Checking for available updates..." : "正在检查是否有新版本…";
  } else if (updater.phase === "downloading") {
    statusDescription = isEn
      ? `Downloading v${updater.availableVersion ?? ""} (${Math.round(updater.progress ?? 0)}%)`
      : `正在下载 v${updater.availableVersion ?? ""}（${Math.round(updater.progress ?? 0)}%）`;
  } else if (updater.phase === "not-available") {
    statusDescription = isEn ? "You're already on the latest version." : "当前已是最新版本。";
  } else if (updater.phase === "error") {
    statusDescription = updater.message
      ? isEn
        ? `Update check failed: ${updater.message}`
        : `检查更新失败：${updater.message}`
      : isEn
        ? "Could not check for updates."
        : "检查更新失败，请稍后重试。";
  } else if (disabled) {
    statusDescription = t("updater.desktopOnly");
  } else {
    statusDescription = isEn
      ? "Check for new releases and install updates automatically."
      : "检查新版本并在桌面端自动下载更新。";
  }

  let buttonLabel: string;
  if (installing) {
    buttonLabel = t("settings.layout.updater.restarting");
  } else if (ready) {
    buttonLabel = t("settings.layout.updater.restart", {
      version: updater.availableVersion ?? "",
    });
  } else if (updater.phase === "checking" || updater.phase === "available") {
    buttonLabel = t("settings.layout.updater.checking");
  } else if (updater.phase === "downloading") {
    buttonLabel = t("settings.layout.updater.downloading", {
      progress: Math.round(updater.progress ?? 0),
    });
  } else if (updater.phase === "error") {
    buttonLabel = t("settings.layout.updater.retry");
  } else if (disabled) {
    buttonLabel = t("settings.general.update.btnUnavailable");
  } else {
    buttonLabel = t("settings.layout.updater.check");
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold tracking-tight">
          {isEn ? "About SoloLab" : "关于 SoloLab"}
        </h1>
        <p className="m-0 text-[13px] text-muted-foreground">
          {isEn
            ? "Version info, software updates, and local workbench details."
            : "版本信息、软件更新与本地工作台说明。"}
        </p>
      </header>

      <Card className="gap-0 overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
        <CardContent className="flex items-center gap-4 px-5 py-5">
          <div className="flex size-13 shrink-0 items-center justify-center rounded-2xl border border-border/70 bg-background/85">
            <SoloLabMascot animated={false} className="size-9" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold tracking-tight text-foreground">
                SoloLab
              </span>
              <span className="rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                v{version}
              </span>
            </div>
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              {isEn
                ? "Local-first personal workbench — Coding, Notes, Canvas & Memory, all stored on your own Mac."
                : "纯本地个人工作台：Coding、笔记、画布与跨项目记忆，数据完全归自己。"}
            </p>
          </div>
        </CardContent>
      </Card>

      <SettingsGroup title={isEn ? "Software Update" : "软件更新"}>
        <SettingRow
          title={isEn ? "Application Update" : "检查更新"}
          description={
            <span className="flex flex-col gap-2">
              <span className={updater.phase === "error" ? "text-destructive" : undefined}>
                {statusDescription}
              </span>
              {updater.phase === "downloading" && (
                <span className="block h-1.5 w-52 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-primary transition-[width] duration-200"
                    style={{ width: `${Math.min(100, Math.max(0, updater.progress ?? 0))}%` }}
                  />
                </span>
              )}
            </span>
          }
        >
          <Button
            type="button"
            size="sm"
            variant={ready ? "default" : "outline"}
            disabled={busy || disabled}
            onClick={() => void handleUpdateClick()}
            className="gap-1.5"
          >
            {busy && <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />}
            {buttonLabel}
          </Button>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={isEn ? "Application Info" : "应用信息"}>
        <SettingRow
          title={isEn ? "Current Version" : "当前版本"}
          description={
            isEn
              ? "Include this version number when reporting issues."
              : "反馈问题时可复制附带当前版本号。"
          }
        >
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={handleCopyVersion}
            className="gap-1.5 font-mono text-xs text-muted-foreground hover:text-foreground"
          >
            <span>v{version}</span>
            {copiedVersion ? (
              <Check aria-hidden="true" className="size-3.5 text-status-success" />
            ) : (
              <Copy aria-hidden="true" className="size-3.5" />
            )}
          </Button>
        </SettingRow>

        <SettingRow
          title={isEn ? "Runtime Environment" : "运行环境"}
          description={
            isEn
              ? "SoloLab runs locally on your machine with SQLite storage."
              : "所有会话、笔记、画布与记忆数据均保存在本机。"
          }
        >
          <span className="text-xs font-medium text-muted-foreground">
            {isDesktop
              ? isEn
                ? "macOS Desktop"
                : "macOS 桌面端"
              : isEn
                ? "Browser Preview"
                : "浏览器预览"}
          </span>
        </SettingRow>

        <SettingRow
          title={isEn ? "License" : "开源协议"}
          description={isEn ? "Open-source software licensed under MIT." : "遵循 MIT 协议开源。"}
        >
          <span className="font-mono text-xs text-muted-foreground">MIT</span>
        </SettingRow>
      </SettingsGroup>
    </div>
  );
}
