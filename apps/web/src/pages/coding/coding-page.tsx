import { useNavigate } from "@tanstack/react-router";
import { Check, Copy, Settings, Terminal } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import {
  readPersistedSplitLayout,
  type SplitWorkspaceState,
  writePersistedSplitLayout,
} from "../../lib/coding/split-layout.ts";
import { useAgent } from "../../lib/coding/use-agent.tsx";
import { useT } from "../../lib/i18n/index.ts";
import type { LaunchSplashStage } from "../../lib/launch-splash.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { getPreferences } from "../../lib/preferences.ts";
import { type CodingSessionSelection, CodingWorkspace } from "./coding-workspace.tsx";

// 最后打开的会话记在本机：切到别的页面（比如设置）再回来、甚至重开 App，都回到这个会话。
const SELECTION_KEY = "sololab.coding.lastAgentSelection";

function readSelection(): CodingSessionSelection | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(SELECTION_KEY) ?? "null");
    if (!value || typeof value.sessionId !== "string" || typeof value.cwd !== "string") {
      return undefined;
    }
    return {
      sessionId: value.sessionId,
      cwd: value.cwd,
      project: typeof value.project === "string" ? value.project : undefined,
      presetId: typeof value.presetId === "string" ? value.presetId : undefined,
    };
  } catch {
    return undefined;
  }
}

function writeSelection(selection: CodingSessionSelection | undefined) {
  try {
    if (selection) localStorage.setItem(SELECTION_KEY, JSON.stringify(selection));
    else localStorage.removeItem(SELECTION_KEY);
  } catch {
    // 存不了就只在这次打开里记着。
  }
}

function StatusFrame({ children }: { children: ReactNode }) {
  return (
    <div className="m-1.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-background text-foreground">
      <div data-drag-region className="h-10 shrink-0 select-none" />
      <div className="grid flex-1 place-items-center p-6 pt-0">
        <div className="flex w-full max-w-96 flex-col items-center gap-4">{children}</div>
      </div>
    </div>
  );
}

function CommandSnippet({ command }: { command: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex w-full items-center gap-2 rounded-xl border border-border/75 bg-surface-elevated/60 px-3 py-2">
      <Terminal aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <code data-selectable className="min-w-0 flex-1 truncate font-mono text-xs">
        {command}
      </code>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t("coding.page.copyCommand")}
        title={copied ? t("coding.page.copied") : t("coding.page.copyCommand")}
        onClick={() => {
          void navigator.clipboard
            .writeText(command)
            .then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
            .catch(() => {});
        }}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

function StderrDetails() {
  const { t } = useT();
  const [lines, setLines] = useState<string[]>();
  if (!isDesktop) return null;
  return (
    <details
      className="w-full rounded-xl border border-border/75 bg-surface-elevated/60 text-left text-xs"
      onToggle={(event) => {
        if (event.currentTarget.open && lines === undefined) {
          void desktop()
            .agent.stderr()
            .then(setLines, () => setLines([]));
        }
      }}
    >
      <summary className="cursor-pointer px-3 py-2 text-muted-foreground">
        {t("coding.page.stderrSummary")}
      </summary>
      <pre
        data-selectable
        className="max-h-40 overflow-auto border-t border-border/60 px-3 py-2 font-mono text-xs whitespace-pre-wrap break-all text-muted-foreground"
      >
        {lines === undefined
          ? t("coding.page.stderrLoading")
          : lines.length
            ? lines.slice(-30).join("\n")
            : t("coding.page.stderrEmpty")}
      </pre>
    </details>
  );
}

export function CodingPage({
  onLaunchStageChange,
  onInitialLoadReady,
}: {
  onLaunchStageChange?: (stage: LaunchSplashStage) => void;
  onInitialLoadReady?: (options?: { immediate?: boolean }) => void;
} = {}) {
  const { t } = useT();
  const navigate = useNavigate();
  const { state, connect, restart, markAuthRequired } = useAgent();
  const [selection, setSelection] = useState(readSelection);
  const [restoreOnStart] = useState(() => getPreferences().codingRestoreLastSession);
  const [initialRestoreLayout] = useState(() =>
    restoreOnStart ? readPersistedSplitLayout() : undefined,
  );
  const changeSelection = useCallback((next?: CodingSessionSelection) => {
    setSelection(next);
    writeSelection(next);
  }, []);
  const handleLayoutChange = useCallback((next: SplitWorkspaceState) => {
    writePersistedSplitLayout(next);
  }, []);

  useEffect(() => {
    if (state.status === "idle") void connect().catch(() => {});
  }, [connect, state.status]);

  // 把连接进度同步给启动动画页；如果缺 CLI、未登录或出错，立刻撤掉动画把引导页露出来。
  useEffect(() => {
    if (state.status === "idle" || state.status === "connecting") {
      onLaunchStageChange?.("connecting");
      return;
    }
    if (state.status === "ready") {
      onLaunchStageChange?.("loadingSessions");
      return;
    }
    onInitialLoadReady?.({ immediate: true });
  }, [onInitialLoadReady, onLaunchStageChange, state.status]);

  const openAgentSettings = () => {
    void navigate({
      to: "/settings/coding/editor",
      state: { settingsReturnTo: "/" },
    });
  };

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {state.status === "ready" ? (
        <CodingWorkspace
          api={state.api}
          connectResult={state.connectResult}
          agentStatus={state.agentStatus}
          restoreSession={
            restoreOnStart &&
            selection &&
            (!selection.presetId ||
              state.agentStatus.agents.some((agent) => agent.presetId === selection.presetId))
              ? selection
              : undefined
          }
          restoreLayout={restoreOnStart ? initialRestoreLayout : undefined}
          defaultDraftProject={selection?.project}
          onSessionChange={changeSelection}
          onLayoutChange={handleLayoutChange}
          onAuthRequired={markAuthRequired}
          onInitialLoadReady={onInitialLoadReady}
        />
      ) : (
        <StatusFrame>
          {state.status === "unavailable" && (
            <p className="text-center text-sm text-muted-foreground">
              {t("coding.mentions.macOnly")}
            </p>
          )}

          {(state.status === "idle" || state.status === "connecting") && (
            <p
              role="status"
              className="flex items-center justify-center gap-2 text-sm text-muted-foreground"
            >
              <Spinner aria-hidden="true" className="motion-reduce:animate-none" />
              {t("coding.page.connecting")}
            </p>
          )}

          {state.status === "cliMissing" && (
            <>
              <div className="flex flex-col items-center gap-1.5 text-center">
                <h1 className="m-0 text-xl font-semibold tracking-tight">
                  {t("coding.page.cliMissingTitle", { name: state.agentStatus.activePreset.name })}
                </h1>
                <p className="m-0 text-[13px] text-muted-foreground">
                  {t("coding.page.cliMissingDescPrefix")}
                  <code className="font-mono text-foreground">
                    {state.agentStatus.activePreset.command}
                  </code>
                  {t("coding.page.cliMissingDescSuffix")}
                </p>
              </div>
              <div className="flex w-full gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={openAgentSettings}
                >
                  <Settings aria-hidden="true" />
                  {t("coding.page.switchAgent")}
                </Button>
                <Button
                  type="button"
                  className="flex-1"
                  onClick={() => void connect().catch(() => {})}
                >
                  {t("coding.page.recheck")}
                </Button>
              </div>
            </>
          )}

          {state.status === "authRequired" && (
            <>
              <div className="flex flex-col items-center gap-1.5 text-center">
                <h1 className="m-0 text-xl font-semibold tracking-tight">
                  {t("coding.page.authRequiredTitle", {
                    name: state.agentStatus.activePreset.name,
                  })}
                </h1>
                <p className="m-0 text-[13px] text-muted-foreground">
                  {t("coding.page.authRequiredDesc")}
                </p>
              </div>
              {state.agentStatus.activePreset.loginCommand && (
                <CommandSnippet command={state.agentStatus.activePreset.loginCommand} />
              )}
              {state.message && (
                <p className="text-center text-xs text-muted-foreground wrap-break-word">
                  {state.message}
                </p>
              )}
              <div className="flex w-full gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={openAgentSettings}
                >
                  <Settings aria-hidden="true" />
                  {t("coding.page.switchAgent")}
                </Button>
                <Button
                  type="button"
                  className="flex-1"
                  onClick={() => void restart().catch(() => {})}
                >
                  {t("coding.page.signedInReconnect")}
                </Button>
              </div>
            </>
          )}

          {(state.status === "closed" || state.status === "error") && (
            <>
              <div className="flex flex-col items-center gap-1.5 text-center">
                <p role="alert" className="text-sm font-medium text-destructive">
                  {state.status === "closed"
                    ? t("coding.page.agentStopped")
                    : t("coding.page.agentConnectError")}
                </p>
                <p className="text-xs text-muted-foreground wrap-break-word">{state.message}</p>
              </div>
              <StderrDetails />
              <div className="flex w-full gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={openAgentSettings}
                >
                  <Settings aria-hidden="true" />
                  {t("coding.page.settings")}
                </Button>
                <Button
                  type="button"
                  className="flex-1"
                  onClick={() => void restart().catch(() => {})}
                >
                  {t("coding.page.reconnect")}
                </Button>
              </div>
            </>
          )}
        </StatusFrame>
      )}
    </main>
  );
}
