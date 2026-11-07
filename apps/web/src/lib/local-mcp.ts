import type { DeviceHello, LocalCall, LocalServer } from "@sololab/protocol";
import { invoke } from "@tauri-apps/api/core";

export type LocalConfig = LocalServer & { confirmations: Record<string, boolean> };
export type LocalDraft = Pick<LocalServer, "name" | "command" | "args" | "enabled"> & {
  id?: string;
  env?: Record<string, string>;
  confirmations: Record<string, boolean>;
};

export const localMcp = {
  device: () => invoke<Omit<DeviceHello, "type">>("local_mcp_device"),
  list: (owner: string) => invoke<LocalConfig[]>("local_mcp_list", { owner }),
  save: (owner: string, draft: LocalDraft) =>
    invoke<LocalConfig>("local_mcp_save", { owner, draft }),
  remove: (owner: string, id: string) => invoke<void>("local_mcp_remove", { owner, id }),
  stop: (owner: string) => invoke<void>("local_mcp_stop_all", { owner }),
  call: (owner: string, { callId, serverId, revision, tool, args }: LocalCall, approved: boolean) =>
    invoke<unknown>("local_mcp_call", {
      owner,
      call: { callId, serverId, revision, tool, args, approved },
    }),
  cancel: (owner: string, callId: string) => invoke<void>("local_mcp_cancel", { owner, callId }),
};

export function mcpErrorText(error: unknown): string {
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  return message.slice(0, 2000) || "本机 MCP 操作失败";
}
