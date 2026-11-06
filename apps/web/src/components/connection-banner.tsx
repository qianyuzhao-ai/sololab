import type { ConnectionStatus } from "../lib/agent-connection.ts";
import { Alert } from "./ui/alert.tsx";
import { Button } from "./ui/button.tsx";

/**
 * 浮在对话区顶部的胶囊提示：断线重连中、版本太老。连上了就不显示。
 * 第一次连接（还没连上过）不提示，免得刚打开页面就闪一下。
 */
export function ConnectionBanner({ status }: { status: ConnectionStatus }) {
  if (status.kind === "disconnected" || (status.kind === "connecting" && status.attempt > 1)) {
    return (
      <Alert
        role="status"
        className="flex w-auto items-center gap-2.5 rounded-full border border-border bg-muted px-4 py-2 text-sm shadow-lg"
      >
        <span
          aria-hidden="true"
          className="size-2 motion-safe:animate-pulse rounded-full bg-status-waiting"
        />
        连接断开了，正在重连…
      </Alert>
    );
  }
  if (status.kind === "upgrade_required") {
    return (
      <Alert
        role="alert"
        className="flex w-auto items-center gap-2.5 rounded-full border border-border bg-muted py-1.5 pr-1.5 pl-4 text-sm shadow-lg"
      >
        <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
        有新版本，当前版本已经不能继续收消息了
        <Button onClick={() => window.location.reload()} type="button">
          刷新
        </Button>
      </Alert>
    );
  }
  return null;
}
