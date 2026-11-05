export class McpInputError extends Error {}

export function normalizeMcpUrl(input: string, local = false): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new McpInputError("MCP 地址格式不正确");
  }
  if (url.username || url.password || url.hash)
    throw new McpInputError("MCP 地址不能包含账号、密码或片段");
  for (const key of url.searchParams.keys())
    if (/token|secret|key|authorization|signature/i.test(key))
      throw new McpInputError("凭证请放在 Token 或请求头中，不要写进地址");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  if (local && loopback && (url.protocol === "http:" || url.protocol === "https:"))
    return url.toString();
  if (url.protocol !== "https:") throw new McpInputError("远程 MCP 地址必须使用 HTTPS");
  if (
    loopback ||
    /^[\d.]+$/.test(host) ||
    host.includes(":") ||
    !host.includes(".") ||
    /\.(local|localhost|internal|lan|home|test|invalid)$/.test(host)
  )
    throw new McpInputError("请使用公开 HTTPS 域名，不支持 IP 或内网地址");
  url.hostname = host;
  return url.toString();
}
