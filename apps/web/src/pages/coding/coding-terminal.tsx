import { Channel, invoke } from "@tauri-apps/api/core";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import { DropdownMenuItem } from "../../components/ui/dropdown-menu.tsx";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

type TerminalEvent = { type: "output"; bytes: number[] } | { type: "closed"; code: number | null };

export default function CodingTerminal({
  project,
  ...controls
}: { project: string } & CodingPanelControls) {
  const host = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("正在启动终端…");
  const [canRestart, setCanRestart] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const id = `${attempt}:${crypto.randomUUID()}`;
    const terminal = new Terminal({ scrollback: 5000, cursorBlink: true });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(element);
    const theme = () => {
      const styles = getComputedStyle(element);
      const foreground = styles.getPropertyValue("--sl-color-foreground").trim();
      terminal.options.theme = {
        foreground,
        cursor: foreground,
        background: styles.getPropertyValue("--sl-color-background").trim(),
      };
    };
    theme();
    const themeObserver = new MutationObserver(theme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    const colorScheme = matchMedia("(prefers-color-scheme: dark)");
    colorScheme.addEventListener("change", theme);

    let disposed = false;
    let ready = false;
    let exited = false;
    const events = new Channel<TerminalEvent>();
    events.onmessage = (event) => {
      if (disposed) return;
      if (event.type === "output") {
        terminal.write(Uint8Array.from(event.bytes));
      } else {
        exited = true;
        ready = false;
        setStatus(event.code == null ? "终端已退出" : `终端已退出 · ${event.code}`);
        setCanRestart(true);
      }
    };

    let writes = Promise.resolve();
    const send = (bytes: Uint8Array) => {
      writes = writes
        .then(async () => {
          if (ready && !disposed) await invoke("terminal_write", { id, bytes: Array.from(bytes) });
        })
        .catch(() => {
          if (disposed || exited) return;
          ready = false;
          setStatus("无法写入终端");
          setCanRestart(true);
        });
    };
    const encoder = new TextEncoder();
    terminal.onData((data) => send(encoder.encode(data)));
    terminal.onBinary((data) =>
      send(Uint8Array.from(data, (character) => character.charCodeAt(0))),
    );
    terminal.onResize(({ cols, rows }) => {
      if (ready && !disposed) void invoke("terminal_resize", { id, cols, rows }).catch(() => {});
    });

    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(element);
    fit.fit();
    void invoke("terminal_start", {
      id,
      cwd: project,
      cols: terminal.cols,
      rows: terminal.rows,
      events,
    })
      .then(() => {
        if (disposed) {
          void invoke("terminal_stop", { id }).catch(() => {});
          return;
        }
        if (exited) return;
        ready = true;
        setStatus("");
        terminal.focus();
        void invoke("terminal_resize", { id, cols: terminal.cols, rows: terminal.rows }).catch(
          () => {},
        );
      })
      .catch(() => {
        if (disposed) return;
        setStatus("无法启动终端，请确认项目目录可用。");
        setCanRestart(true);
      });
    return () => {
      disposed = true;
      events.onmessage = () => {};
      observer.disconnect();
      themeObserver.disconnect();
      colorScheme.removeEventListener("change", theme);
      terminal.dispose();
      void invoke("terminal_stop", { id }).catch(() => {});
    };
  }, [project, attempt]);

  return (
    <section
      id="coding-terminal"
      aria-label="内置终端"
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <CodingPanelHeader
        title="终端"
        {...controls}
        menu={
          <DropdownMenuItem
            disabled={!canRestart && status !== ""}
            onSelect={() => {
              setCanRestart(false);
              setStatus("正在启动终端…");
              setAttempt((value) => value + 1);
            }}
          >
            重新启动终端
          </DropdownMenuItem>
        }
      />
      {status && (
        <p role="status" className="px-3 pt-2 text-xs text-muted-foreground">
          {status}
        </p>
      )}
      <div ref={host} className="min-h-0 min-w-0 flex-1 overflow-hidden p-2" />
    </section>
  );
}
