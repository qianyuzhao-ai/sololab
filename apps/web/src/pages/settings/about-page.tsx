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
  const { t } = useT();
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
        toast.success(t("settings.about.version.copied"));
        window.setTimeout(() => setCopiedVersion(false), 1600);
      })
      .catch(() => {});
  };

  let statusDescription: string;
  if (installing) {
    statusDescription = t("settings.about.update.restarting");
  } else if (ready) {
    statusDescription = t("settings.about.update.ready", {
      version: updater.availableVersion ?? "",
    });
  } else if (updater.phase === "checking" || updater.phase === "available") {
    statusDescription = t("settings.about.update.checking");
  } else if (updater.phase === "downloading") {
    statusDescription = t("settings.about.update.downloading", {
      version: updater.availableVersion ?? "",
      progress: Math.round(updater.progress ?? 0),
    });
  } else if (updater.phase === "not-available") {
    statusDescription = t("settings.about.update.upToDate");
  } else if (updater.phase === "error") {
    statusDescription = updater.message
      ? t("settings.about.update.error", { message: updater.message })
      : t("settings.about.update.errorFallback");
  } else if (disabled) {
    statusDescription = t("updater.desktopOnly");
  } else {
    statusDescription = t("settings.about.update.idle");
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
        <h1 className="m-0 text-xl font-semibold tracking-tight">{t("settings.about.title")}</h1>
        <p className="m-0 text-[13px] text-muted-foreground">{t("settings.about.subtitle")}</p>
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
              {t("settings.about.tagline")}
            </p>
          </div>
        </CardContent>
      </Card>

      <SettingsGroup title={t("settings.about.group.update")}>
        <SettingRow
          title={t("settings.about.update.title")}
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

      <SettingsGroup title={t("settings.about.group.info")}>
        <SettingRow
          title={t("settings.about.version.title")}
          description={t("settings.about.version.description")}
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
          title={t("settings.about.runtime.title")}
          description={t("settings.about.runtime.description")}
        >
          <span className="text-xs font-medium text-muted-foreground">
            {isDesktop ? t("settings.about.runtime.desktop") : t("settings.about.runtime.browser")}
          </span>
        </SettingRow>

        <SettingRow
          title={t("settings.about.license.title")}
          description={t("settings.about.license.description")}
        >
          <span className="font-mono text-xs text-muted-foreground">MIT</span>
        </SettingRow>
      </SettingsGroup>
    </div>
  );
}
