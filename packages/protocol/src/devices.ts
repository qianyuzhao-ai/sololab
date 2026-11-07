import { z } from "zod";

export const LocalTool = z.object({
  name: z.string().min(1).max(256),
  description: z.string().max(1000),
  inputSchema: z.record(z.string(), z.unknown()),
  destructive: z.boolean(),
  confirm: z.boolean(),
});
export type LocalTool = z.infer<typeof LocalTool>;

export const LocalServer = z.object({
  id: z.uuid(),
  revision: z.uuid(),
  name: z.string().trim().min(1).max(40),
  command: z.string().min(1).max(1024),
  args: z.array(z.string().max(2048)).max(64),
  envNames: z
    .array(
      z
        .string()
        .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/)
        .max(128),
    )
    .max(32),
  enabled: z.boolean(),
  tools: z.array(LocalTool).max(128),
});
export type LocalServer = z.infer<typeof LocalServer>;
export const LocalMcpView = LocalServer.pick({
  id: true,
  name: true,
  enabled: true,
  tools: true,
}).extend({
  deviceId: z.uuid(),
  deviceName: z.string(),
  online: z.boolean(),
});
export type LocalMcpView = z.infer<typeof LocalMcpView>;
export const LocalMcpListResponse = z.object({ servers: z.array(LocalMcpView) });

export const DeviceHello = z.object({
  type: z.literal("device.hello"),
  deviceId: z.uuid(),
  name: z.string().trim().min(1).max(80),
  platform: z.literal("macos"),
});
export type DeviceHello = z.infer<typeof DeviceHello>;
export const DeviceTools = z.object({
  type: z.literal("device.tools"),
  servers: z.array(LocalServer).max(20),
});
export const LocalCall = z.object({
  type: z.literal("local.call"),
  callId: z.uuid(),
  serverId: z.uuid(),
  revision: z.uuid(),
  agentName: z.string(),
  tool: z.string().min(1).max(256),
  args: z.record(z.string(), z.unknown()),
  confirm: z.boolean(),
});
export type LocalCall = z.infer<typeof LocalCall>;
export const LocalConfirm = z.object({
  type: z.literal("local.confirm"),
  callId: z.uuid(),
  accepted: z.boolean(),
});
export const LocalResult = z.object({
  type: z.literal("local.result"),
  callId: z.uuid(),
  result: z.unknown().optional(),
  error: z.string().max(2000).optional(),
});
export type LocalResult = z.infer<typeof LocalResult>;
export const LocalCancel = z.object({ type: z.literal("local.cancel"), callId: z.uuid() });
