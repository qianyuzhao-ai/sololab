import type { CodexClient, ServerNotification, ServerRequest } from "@sololab/codex-protocol";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Switch } from "../../components/ui/switch.tsx";

type Event = ServerNotification | ServerRequest;
const MAX_RECORDING_CHARS = 8 * 1024 * 1024;

export function CodexRecorder({ client }: { client: CodexClient }) {
  const switchId = useId();
  const [recording, setRecording] = useState(false);
  const [hasEvents, setHasEvents] = useState(false);
  const [capture, setCapture] = useState<{ count: number; truncated: boolean }>();
  const [saving, setSaving] = useState(false);
  const [savedFile, setSavedFile] = useState<string>();
  const [saveError, setSaveError] = useState(false);
  const lines = useRef<string[]>([]);
  const stop = useRef<(() => void) | undefined>(undefined);

  useEffect(() => () => stop.current?.(), []);

  function toggle(enabled: boolean) {
    stop.current?.();
    if (!enabled) return;

    lines.current = [];
    setHasEvents(false);
    setCapture(undefined);
    setSavedFile(undefined);
    setSaveError(false);
    setRecording(true);
    let characters = 0;
    let offNotification: () => void;
    let offRequest: () => void;
    const finish = (truncated: boolean) => {
      offNotification();
      offRequest();
      stop.current = undefined;
      setRecording(false);
      setCapture({ count: lines.current.length, truncated });
    };
    const append = (event: Event) => {
      const line = JSON.stringify(event);
      characters += line.length;
      if (characters > MAX_RECORDING_CHARS) {
        finish(true);
        return;
      }
      lines.current.push(line);
      if (lines.current.length === 1) setHasEvents(true);
    };
    offNotification = client.onAny((event) => {
      // 录制对话事件，避免把账号、登录和其他后台状态写进 fixture。
      if (/^(thread\/|turn\/|item\/|serverRequest\/|error$)/.test(event.method)) {
        append(event);
        if (event.method === "turn/completed") stop.current?.();
      }
    });
    offRequest = client.onServerRequest((event) => {
      if (/^item\/.*\/requestApproval$/.test(event.method)) append(event);
    });
    stop.current = () => finish(false);
  }

  async function download() {
    setSaving(true);
    setSaveError(false);
    try {
      const filename = await invoke<string>("codex_export_recording", {
        recording: `[\n${lines.current.join(",\n")}\n]\n`,
      });
      setSavedFile(filename);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="开发录制" className="flex w-full flex-col items-start gap-2 border-t pt-3">
      <label htmlFor={switchId} className="flex items-center gap-2 text-sm">
        <Switch id={switchId} disabled={saving} checked={recording} onCheckedChange={toggle} />
        录制这一轮
      </label>
      <p className="text-xs text-muted-foreground">
        录制可能包含提示词、命令输出和文件内容，请只用测试项目。
      </p>
      {recording && (
        <p role="status" className="text-sm">
          {hasEvents
            ? "已收到事件，正在录制。本轮结束后可下载 JSON。"
            : "录制已开启，等待测试对话。请在 Mac App 的 Web Inspector 控制台发起一轮。"}
        </p>
      )}
      {capture && (
        <div className="flex items-center gap-2 text-sm">
          <span role="status">
            {capture.truncated
              ? "达到录制上限，已停止。"
              : capture.count
                ? `已录制 ${capture.count} 条事件。`
                : "录制已关闭，没有收到对话事件。"}
          </span>
          <Button
            variant="outline"
            disabled={!capture.count || saving}
            onClick={() => void download()}
          >
            {saving ? "正在保存…" : "下载 JSON"}
          </Button>
        </div>
      )}
      {savedFile && (
        <p role="status" className="text-xs" data-selectable>
          已保存到下载文件夹：{savedFile}
        </p>
      )}
      {saveError && (
        <p role="alert" className="text-xs text-destructive">
          无法保存录制，请重试。
        </p>
      )}
    </section>
  );
}
