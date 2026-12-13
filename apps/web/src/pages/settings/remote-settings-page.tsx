import type {
  RemoteApnsEnvironment,
  RemoteApnsMode,
  RemoteControlSnapshot,
  RemotePairingTicketView,
  RemoteTunnelMode,
} from "@sololab/desktop/api";
import { Bell, Check, Copy, QrCode, RefreshCw, Smartphone, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

export function RemoteSettingsPage() {
  const { t } = useT();
  const [snapshot, setSnapshot] = useState<RemoteControlSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [probing, setProbing] = useState(false);
  const [testingPush, setTestingPush] = useState(false);

  const [portDraft, setPortDraft] = useState("17890");
  const [hostDraft, setHostDraft] = useState("");
  const [tokenDraft, setTokenDraft] = useState("");

  const [apnsModeDraft, setApnsModeDraft] = useState<RemoteApnsMode>("disabled");
  const [apnsEnvDraft, setApnsEnvDraft] = useState<RemoteApnsEnvironment>("sandbox");
  const [bundleIdDraft, setBundleIdDraft] = useState("com.sololab.mobile");
  const [teamIdDraft, setTeamIdDraft] = useState("");
  const [keyIdDraft, setKeyIdDraft] = useState("");
  const [p8KeyDraft, setP8KeyDraft] = useState("");
  const [relayUrlDraft, setRelayUrlDraft] = useState("");
  const [relayTokenDraft, setRelayTokenDraft] = useState("");

  const [ticket, setTicket] = useState<RemotePairingTicketView | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const prevDeviceCountRef = useRef<number | null>(null);

  const syncDraftsFromSnapshot = useCallback((next: RemoteControlSnapshot) => {
    setSnapshot(next);
    setPortDraft(String(next.settings.port));
    setHostDraft(next.settings.namedTunnelHostname);
    setApnsModeDraft(next.settings.apns.mode);
    setApnsEnvDraft(next.settings.apns.environment);
    setBundleIdDraft(next.settings.apns.bundleId);
    setTeamIdDraft(next.settings.apns.teamId);
    setKeyIdDraft(next.settings.apns.keyId);
    setRelayUrlDraft(next.settings.apns.relayUrl);

    if (prevDeviceCountRef.current !== null && next.devices.length > prevDeviceCountRef.current) {
      setTicket(null);
    }
    prevDeviceCountRef.current = next.devices.length;
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    let cancelled = false;
    void desktop()
      .remote.snapshot()
      .then((snap) => {
        if (!cancelled) syncDraftsFromSnapshot(snap);
      })
      .catch((err) => {
        if (!cancelled) toast.error(err instanceof Error ? err.message : String(err));
      });

    const off = desktop().remote.onEvent((event) => {
      if (event.kind === "changed") {
        syncDraftsFromSnapshot(event.snapshot);
      }
    });
    return () => {
      cancelled = true;
      off();
    };
  }, [syncDraftsFromSnapshot]);

  useEffect(() => {
    if (!ticket) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [ticket]);

  const remainingSeconds = useMemo(() => {
    if (!ticket) return 0;
    const exp = Date.parse(ticket.expiresAt);
    if (!Number.isFinite(exp)) return 0;
    return Math.max(0, Math.ceil((exp - nowMs) / 1_000));
  }, [ticket, nowMs]);

  const qrDataUrl = useMemo(() => {
    if (!ticket) return null;
    return `data:image/svg+xml;utf8,${encodeURIComponent(ticket.qrSvg)}`;
  }, [ticket]);

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(t("settings.remote.toast.copied"));
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }, 1_600);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function updateSettings(
    input: Parameters<ReturnType<typeof desktop>["remote"]["saveSettings"]>[0],
  ) {
    setBusy(true);
    try {
      const next = await desktop().remote.saveSettings(input);
      syncDraftsFromSnapshot(next);
      setTokenDraft("");
      setP8KeyDraft("");
      setRelayTokenDraft("");
      toast.success(t("settings.remote.toast.saved"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRecheckCloudflared() {
    setProbing(true);
    try {
      const next = await desktop().remote.probeCloudflared();
      syncDraftsFromSnapshot(next);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
    }
  }

  async function handleGenerateTicket() {
    setBusy(true);
    try {
      const created = await desktop().remote.createPairingTicket();
      setNowMs(Date.now());
      setTicket(created);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeDevice(deviceId: string) {
    setBusy(true);
    try {
      const next = await desktop().remote.revokeDevice(deviceId);
      syncDraftsFromSnapshot(next);
      toast.success(t("settings.remote.toast.revoked"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleTestPush() {
    setTestingPush(true);
    try {
      const res = await desktop().remote.testPush();
      if (res.failedCount > 0) {
        toast.error(res.errors.join("；"));
      } else {
        toast.success(t("settings.remote.apns.testSuccess", { count: res.sentCount }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingPush(false);
    }
  }

  if (!isDesktop) {
    return (
      <div className="rounded-xl border border-border/75 bg-surface-elevated/60 p-4 text-xs text-muted-foreground">
        {t("settings.remote.macOnly")}
      </div>
    );
  }

  if (!snapshot) {
    return null;
  }

  const {
    settings,
    cloudflared,
    tunnelState,
    tunnelPublicUrl,
    tunnelError,
    gatewayError,
    devices,
  } = snapshot;

  const statusBadge = (() => {
    switch (tunnelState) {
      case "running":
        return (
          <Badge variant="secondary" className="gap-1.5 text-green-600 dark:text-green-400">
            <span className="size-1.5 rounded-full bg-green-500" />
            {t("settings.remote.status.running")}
          </Badge>
        );
      case "starting":
        return (
          <Badge variant="secondary" className="gap-1.5 text-amber-600 dark:text-amber-400">
            <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
            {t("settings.remote.status.starting")}
          </Badge>
        );
      case "error":
        return (
          <Badge variant="secondary" className="gap-1.5 text-red-600 dark:text-red-400">
            <span className="size-1.5 rounded-full bg-red-500" />
            {t("settings.remote.status.error")}
          </Badge>
        );
      default:
        return <Badge variant="secondary">{t("settings.remote.status.stopped")}</Badge>;
    }
  })();

  const parsedPort = Number.parseInt(portDraft.trim(), 10);
  const portDirty = Number.isInteger(parsedPort) && parsedPort !== settings.port;

  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup title={t("settings.remote.group.service")}>
        <SettingRow
          title={t("settings.remote.enable.title")}
          description={t("settings.remote.enable.description")}
        >
          <Switch
            checked={settings.enabled}
            disabled={busy}
            onCheckedChange={(checked) => void updateSettings({ enabled: checked })}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.remote.preventSleep.title")}
          description={t("settings.remote.preventSleep.description")}
        >
          <Switch
            checked={settings.preventSleep}
            disabled={busy}
            onCheckedChange={(checked) => void updateSettings({ preventSleep: checked })}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.remote.port.title")}
          description={t("settings.remote.port.description")}
        >
          <div className="flex items-center gap-2">
            <Input
              value={portDraft}
              onChange={(e) => setPortDraft(e.target.value)}
              className="h-8 w-24 font-mono text-xs"
              inputMode="numeric"
            />
            {portDirty && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void updateSettings({ port: parsedPort })}
              >
                {t("settings.remote.port.save")}
              </Button>
            )}
          </div>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup
        title={t("settings.remote.group.tunnel")}
        action={
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={probing}
            onClick={() => void handleRecheckCloudflared()}
          >
            <RefreshCw className={`size-3.5 ${probing ? "animate-spin" : ""}`} />
            {t("settings.remote.cloudflared.recheck")}
          </Button>
        }
      >
        <SettingRow
          title={t("settings.remote.cloudflared.title")}
          description={
            cloudflared.installed
              ? t("settings.remote.cloudflared.installed", {
                  version: cloudflared.version ?? cloudflared.resolvedPath ?? "cloudflared",
                })
              : t("settings.remote.cloudflared.missing")
          }
        >
          {cloudflared.installed ? (
            <Badge variant="secondary" className="text-green-600 dark:text-green-400">
              OK
            </Badge>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void copyText("brew", "brew install cloudflared")}
            >
              {copiedKey === "brew" ? (
                <Check className="size-3.5" />
              ) : (
                <Copy className="size-3.5" />
              )}
              {t("settings.remote.cloudflared.copyInstall")}
            </Button>
          )}
        </SettingRow>

        <SettingRow
          title={t("settings.remote.mode.title")}
          description={t("settings.remote.mode.description")}
        >
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            value={settings.tunnelMode}
            onValueChange={(val) => {
              if (!val || val === settings.tunnelMode) return;
              const nextMode = val as RemoteTunnelMode;
              if (nextMode === "named" && (!hostDraft.trim() || !settings.hasNamedTunnelToken)) {
                void updateSettings({
                  tunnelMode: "named",
                  ...(settings.enabled ? { enabled: false } : {}),
                });
                return;
              }
              void updateSettings({ tunnelMode: nextMode });
            }}
          >
            <ToggleGroupItem value="quick" className="text-xs">
              {t("settings.remote.mode.quick")}
            </ToggleGroupItem>
            <ToggleGroupItem value="named" className="text-xs">
              {t("settings.remote.mode.named")}
            </ToggleGroupItem>
          </ToggleGroup>
        </SettingRow>

        {settings.tunnelMode === "named" && (
          <div className="flex flex-col gap-3 px-4 py-3">
            <div className="grid gap-1.5">
              <span className="text-xs font-medium text-foreground">
                {t("settings.remote.namedHost.title")}
              </span>
              <Input
                value={hostDraft}
                onChange={(e) => setHostDraft(e.target.value)}
                placeholder={t("settings.remote.namedHost.placeholder")}
                className="h-8 font-mono text-xs"
              />
            </div>
            <div className="grid gap-1.5">
              <span className="text-xs font-medium text-foreground">
                {t("settings.remote.namedToken.title")}
              </span>
              <Input
                type="password"
                value={tokenDraft}
                onChange={(e) => setTokenDraft(e.target.value)}
                placeholder={
                  settings.hasNamedTunnelToken
                    ? t("settings.remote.namedToken.savedPlaceholder")
                    : t("settings.remote.namedToken.emptyPlaceholder")
                }
                className="h-8 font-mono text-xs"
              />
            </div>
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void updateSettings({
                    tunnelMode: "named",
                    namedTunnelHostname: hostDraft,
                    ...(tokenDraft.trim() ? { namedTunnelToken: tokenDraft.trim() } : {}),
                  })
                }
              >
                {t("settings.remote.namedSave")}
              </Button>
            </div>
          </div>
        )}

        <SettingRow
          title={t("settings.remote.status.title")}
          description={
            gatewayError || tunnelError ? (
              <span className="text-red-600 dark:text-red-400">{gatewayError ?? tunnelError}</span>
            ) : tunnelPublicUrl ? (
              <span data-selectable className="font-mono text-xs">
                {tunnelPublicUrl}
              </span>
            ) : undefined
          }
        >
          <div className="flex items-center gap-2">
            {statusBadge}
            {tunnelPublicUrl && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void copyText("url", tunnelPublicUrl)}
              >
                {copiedKey === "url" ? <Check className="size-3" /> : <Copy className="size-3" />}
                {t("settings.remote.copyUrl")}
              </Button>
            )}
          </div>
        </SettingRow>

        {snapshot.tunnelLogs.length > 0 && (
          <details className="px-4 py-2.5 text-xs">
            <summary className="cursor-pointer text-muted-foreground select-none">
              {t("settings.remote.logsSummary", { count: snapshot.tunnelLogs.length })}
            </summary>
            <pre
              data-selectable
              className="mt-2 max-h-40 overflow-auto rounded-lg bg-muted/50 p-2.5 font-mono text-[11px] leading-relaxed break-all whitespace-pre-wrap text-muted-foreground"
            >
              {snapshot.tunnelLogs.join("\n")}
            </pre>
          </details>
        )}
      </SettingsGroup>

      <SettingsGroup title={t("settings.remote.group.pairing")}>
        <SettingRow
          title={t("settings.remote.group.pairing")}
          description={
            tunnelPublicUrl && tunnelState === "running"
              ? t("settings.remote.pair.description")
              : t("settings.remote.pair.waitTunnel")
          }
        >
          <div className="flex items-center gap-2">
            {snapshot.gatewayRunning && (!tunnelPublicUrl || tunnelState !== "running") && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const created = await desktop().remote.createPairingTicket();
                    await copyText("pair-local", created.localPairingUri);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : String(err));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {copiedKey === "pair-local" ? (
                  <Check className="size-3.5" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                {t("settings.remote.pair.copyLocalLink")}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={
                !snapshot.gatewayRunning || !tunnelPublicUrl || tunnelState !== "running" || busy
              }
              onClick={() => void handleGenerateTicket()}
            >
              <QrCode className="size-3.5" />
              {ticket ? t("settings.remote.pair.regenerate") : t("settings.remote.pair.generate")}
            </Button>
          </div>
        </SettingRow>

        {ticket && qrDataUrl && (
          <div className="flex flex-col items-center gap-3 px-4 py-4 sm:flex-row sm:items-start">
            <img
              src={qrDataUrl}
              alt="SoloLab Pairing QR"
              className="size-40 shrink-0 rounded-xl border border-border/60 bg-white p-2"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              <div className="text-xs font-medium">
                {remainingSeconds > 0 ? (
                  <span className="text-foreground">
                    {t("settings.remote.pair.expiresIn", { seconds: remainingSeconds })}
                  </span>
                ) : (
                  <span className="text-amber-600 dark:text-amber-400">
                    {t("settings.remote.pair.expired")}
                  </span>
                )}
              </div>
              <div
                data-selectable
                className="truncate rounded-md bg-muted/60 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground"
              >
                {ticket.baseUrl}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={remainingSeconds <= 0}
                  onClick={() => void copyText("pair", ticket.pairingUri)}
                >
                  {copiedKey === "pair" ? (
                    <Check className="size-3.5" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {t("settings.remote.pair.copyLink")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={remainingSeconds <= 0}
                  onClick={() => void copyText("pair-local", ticket.localPairingUri)}
                >
                  {copiedKey === "pair-local" ? (
                    <Check className="size-3.5" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {t("settings.remote.pair.copyLocalLink")}
                </Button>
              </div>
            </div>
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup
        title={t("settings.remote.group.apns")}
        action={
          settings.apns.mode !== "disabled" ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={testingPush}
              onClick={() => void handleTestPush()}
            >
              <Bell className="size-3.5" />
              {testingPush ? t("settings.remote.apns.testing") : t("settings.remote.apns.test")}
            </Button>
          ) : undefined
        }
      >
        <SettingRow
          title={t("settings.remote.apns.mode.title")}
          description={t("settings.remote.apns.mode.description")}
        >
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            value={apnsModeDraft}
            onValueChange={(val) => {
              if (!val) return;
              const nextMode = val as RemoteApnsMode;
              setApnsModeDraft(nextMode);
              if (nextMode === "disabled" && settings.apns.mode !== "disabled") {
                void updateSettings({ apns: { mode: "disabled" } });
              }
            }}
          >
            <ToggleGroupItem value="disabled" className="text-xs">
              {t("settings.remote.apns.mode.disabled")}
            </ToggleGroupItem>
            <ToggleGroupItem value="direct" className="text-xs">
              {t("settings.remote.apns.mode.direct")}
            </ToggleGroupItem>
            <ToggleGroupItem value="relay" className="text-xs">
              {t("settings.remote.apns.mode.relay")}
            </ToggleGroupItem>
          </ToggleGroup>
        </SettingRow>

        {apnsModeDraft !== "disabled" && (
          <>
            <SettingRow
              title={t("settings.remote.apns.env.title")}
              description={t("settings.remote.apns.env.description")}
            >
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                value={apnsEnvDraft}
                onValueChange={(val) => {
                  if (val === "sandbox" || val === "production") {
                    setApnsEnvDraft(val);
                  }
                }}
              >
                <ToggleGroupItem value="sandbox" className="text-xs">
                  {t("settings.remote.apns.env.sandbox")}
                </ToggleGroupItem>
                <ToggleGroupItem value="production" className="text-xs">
                  {t("settings.remote.apns.env.production")}
                </ToggleGroupItem>
              </ToggleGroup>
            </SettingRow>

            {apnsModeDraft === "direct" ? (
              <div className="flex flex-col gap-3 px-4 py-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="grid gap-1.5">
                    <span className="text-xs font-medium text-foreground">
                      {t("settings.remote.apns.teamId.title")}
                    </span>
                    <Input
                      value={teamIdDraft}
                      onChange={(e) => setTeamIdDraft(e.target.value.toUpperCase())}
                      placeholder="A1B2C3D4E5"
                      maxLength={10}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <span className="text-xs font-medium text-foreground">
                      {t("settings.remote.apns.keyId.title")}
                    </span>
                    <Input
                      value={keyIdDraft}
                      onChange={(e) => setKeyIdDraft(e.target.value.toUpperCase())}
                      placeholder="K9L8M7N6P5"
                      maxLength={10}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <span className="text-xs font-medium text-foreground">
                      {t("settings.remote.apns.bundleId.title")}
                    </span>
                    <Input
                      value={bundleIdDraft}
                      onChange={(e) => setBundleIdDraft(e.target.value)}
                      placeholder="com.sololab.mobile"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <span className="text-xs font-medium text-foreground">
                    {t("settings.remote.apns.p8.title")}
                  </span>
                  <Textarea
                    value={p8KeyDraft}
                    onChange={(e) => setP8KeyDraft(e.target.value)}
                    rows={3}
                    placeholder={
                      settings.apns.hasP8Key
                        ? t("settings.remote.apns.p8.savedPlaceholder")
                        : t("settings.remote.apns.p8.emptyPlaceholder")
                    }
                    className="font-mono text-xs"
                  />
                </div>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void updateSettings({
                        apns: {
                          mode: "direct",
                          environment: apnsEnvDraft,
                          bundleId: bundleIdDraft,
                          teamId: teamIdDraft,
                          keyId: keyIdDraft,
                          ...(p8KeyDraft.trim() ? { p8Key: p8KeyDraft.trim() } : {}),
                        },
                      })
                    }
                  >
                    {t("settings.remote.apns.save")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 px-4 py-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="grid gap-1.5">
                    <span className="text-xs font-medium text-foreground">
                      {t("settings.remote.apns.relayUrl.title")}
                    </span>
                    <Input
                      value={relayUrlDraft}
                      onChange={(e) => setRelayUrlDraft(e.target.value)}
                      placeholder="https://push-relay.yourdomain.workers.dev/push"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <span className="text-xs font-medium text-foreground">
                      {t("settings.remote.apns.bundleId.title")}
                    </span>
                    <Input
                      value={bundleIdDraft}
                      onChange={(e) => setBundleIdDraft(e.target.value)}
                      placeholder="com.sololab.mobile"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <span className="text-xs font-medium text-foreground">
                    {t("settings.remote.apns.relayToken.title")}
                  </span>
                  <Input
                    type="password"
                    value={relayTokenDraft}
                    onChange={(e) => setRelayTokenDraft(e.target.value)}
                    placeholder={
                      settings.apns.hasRelayToken
                        ? t("settings.remote.apns.relayToken.savedPlaceholder")
                        : t("settings.remote.apns.relayToken.emptyPlaceholder")
                    }
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void updateSettings({
                        apns: {
                          mode: "relay",
                          environment: apnsEnvDraft,
                          bundleId: bundleIdDraft,
                          relayUrl: relayUrlDraft,
                          ...(relayTokenDraft.trim() ? { relayToken: relayTokenDraft.trim() } : {}),
                        },
                      })
                    }
                  >
                    {t("settings.remote.apns.save")}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}

        <SettingRow
          title={t("settings.remote.apns.notifyPermission.title")}
          description={t("settings.remote.apns.notifyPermission.description")}
        >
          <Switch
            checked={settings.apns.notifyOnPermission}
            disabled={busy}
            onCheckedChange={(checked) =>
              void updateSettings({ apns: { notifyOnPermission: checked } })
            }
          />
        </SettingRow>

        <SettingRow
          title={t("settings.remote.apns.notifyFinish.title")}
          description={t("settings.remote.apns.notifyFinish.description")}
        >
          <Switch
            checked={settings.apns.notifyOnTurnFinish}
            disabled={busy}
            onCheckedChange={(checked) =>
              void updateSettings({ apns: { notifyOnTurnFinish: checked } })
            }
          />
        </SettingRow>

        <SettingRow
          title={t("settings.remote.apns.liveActivity.title")}
          description={t("settings.remote.apns.liveActivity.description")}
        >
          <Switch
            checked={settings.apns.liveActivitiesEnabled}
            disabled={busy}
            onCheckedChange={(checked) =>
              void updateSettings({ apns: { liveActivitiesEnabled: checked } })
            }
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("settings.remote.group.devices")}>
        {devices.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-muted-foreground">
            {t("settings.remote.devices.empty")}
          </div>
        ) : (
          devices.map((device) => (
            <SettingRow
              key={device.deviceId}
              title={
                <span className="flex flex-wrap items-center gap-1.5">
                  <Smartphone className="size-3.5 text-muted-foreground" />
                  <span>{device.name}</span>
                  {device.online ? (
                    <Badge
                      variant="secondary"
                      className="text-[11px] text-green-600 dark:text-green-400"
                    >
                      {t("settings.remote.devices.online")}
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="text-[11px]">
                      {t("settings.remote.devices.offline")}
                    </Badge>
                  )}
                  {device.pushRegistered && (
                    <Badge variant="outline" className="text-[11px]">
                      {t("settings.remote.devices.pushReady")}
                    </Badge>
                  )}
                  {device.liveActivityCapable && (
                    <Badge variant="outline" className="text-[11px]">
                      {t("settings.remote.devices.liveActivityReady")}
                    </Badge>
                  )}
                </span>
              }
              description={t("settings.remote.devices.lastSeen", {
                time: new Date(device.lastSeenAt).toLocaleString(),
              })}
            >
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={busy}
                onClick={() => void handleRevokeDevice(device.deviceId)}
              >
                <Trash2 className="size-3.5" />
                {t("settings.remote.devices.revoke")}
              </Button>
            </SettingRow>
          ))
        )}
      </SettingsGroup>
    </div>
  );
}
