/** agent id 只允许字母、数字、横线、下划线，最长 64 位。 */
export const AGENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * AgentDO 的名字：用户 id 加 agent id，由服务端根据登录用户拼。
 * 别人就算猜到 agent id，拼出来的也是他自己名下的 DO，碰不到你的。
 */
export function agentObjectName(userId: string, agentId: string): string {
  return `${userId}:${agentId}`;
}
