import { CreateMcpRequest, type McpAuth, type McpView, UpdateMcpRequest } from "@sololab/protocol";

export interface McpForm {
  name: string;
  url: string;
  transport: "http" | "sse";
  enabled: boolean;
  authType: McpAuth["type"];
  token: string;
  headers: string;
  clientId: string;
  clientSecret: string;
  issuer: string;
}
export function mcpForm(existing?: McpView): McpForm {
  return {
    name: existing?.name ?? "",
    url: existing?.url ?? "",
    transport: existing?.transport ?? "http",
    enabled: existing?.enabled ?? true,
    authType: existing?.authType ?? "bearer",
    token: "",
    headers: "",
    clientId: "",
    clientSecret: "",
    issuer: "",
  };
}
type Result =
  | { ok: false; error: string }
  | { ok: true; kind: "create"; body: CreateMcpRequest }
  | { ok: true; kind: "update"; id: string; body: UpdateMcpRequest };
export function mcpRequest(form: McpForm, existing?: McpView): Result {
  let auth: McpAuth | undefined;
  if (form.authType === "none") auth = { type: "none" };
  if (form.authType === "bearer" && form.token.trim())
    auth = { type: "bearer", token: form.token.trim() };
  if (form.authType === "headers" && form.headers.trim()) {
    try {
      const parsed: unknown = JSON.parse(form.headers);
      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        !Object.values(parsed).every((v) => typeof v === "string")
      )
        return { ok: false, error: "请求头应是 JSON 对象，值必须是字符串" };
      auth = {
        type: "headers",
        headers: Object.entries(parsed).map(([name, value]) => ({ name, value: String(value) })),
      };
    } catch {
      return { ok: false, error: "请求头 JSON 格式不正确" };
    }
  }
  if (
    form.authType === "oauth" &&
    (existing?.authType !== "oauth" ||
      form.clientId.trim() ||
      form.clientSecret ||
      form.issuer.trim() ||
      form.url.trim() !== existing.url)
  ) {
    auth = {
      type: "oauth",
      clientId: form.clientId.trim() || undefined,
      clientSecret: form.clientSecret || undefined,
      issuer: form.issuer.trim() || undefined,
    };
  }
  if (!auth && (!existing || existing.authType !== form.authType))
    return { ok: false, error: "请输入 Token 或请求头，或选择无需认证" };
  const fields = {
    name: form.name,
    url: form.url,
    transport: form.transport,
    enabled: form.enabled,
    auth,
  };
  if (existing) {
    const parsed = UpdateMcpRequest.safeParse(fields);
    if (!parsed.success)
      return { ok: false, error: parsed.error.issues[0]?.message ?? "配置格式不正确" };
    if (!auth && new URL(form.url).toString() !== existing.url)
      return { ok: false, error: "修改地址时需要重新填写凭证" };
    return { ok: true, kind: "update", id: existing.id, body: parsed.data };
  }
  const parsed = CreateMcpRequest.safeParse(fields);
  return parsed.success
    ? { ok: true, kind: "create", body: parsed.data }
    : { ok: false, error: parsed.error.issues[0]?.message ?? "配置格式不正确" };
}
