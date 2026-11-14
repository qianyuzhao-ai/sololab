import type { CodexConnection, v2 } from "@sololab/codex-protocol";

type JsonValue = v2.ConfigEdit["value"];

// 插件页的「添加」：都走 Codex app-server 的接口，不自己碰文件。
// MCP 写进用户的 config.toml 的 mcp_servers；Skill 放进 Codex 目录下的 skills/。

// ---- MCP ----

export type McpDraft =
  | { name: string; transport: "stdio"; commandLine: string; env: string }
  | { name: string; transport: "http"; url: string; bearerTokenEnvVar: string };

/** 跟 `codex mcp add` 一样：名字只能是字母、数字、- 和 _（它也是 config.toml 里的键名）。 */
const MCP_NAME = /^[A-Za-z0-9_-]+$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** 把一行命令拆成参数：按空格分，引号里的空格不拆。 */
export function splitCommandLine(line: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: '"' | "'" | undefined;
  let started = false;
  for (const char of line.trim()) {
    if (quote) {
      if (char === quote) quote = undefined;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) parts.push(current);
      current = "";
      started = false;
    } else {
      current += char;
      started = true;
    }
  }
  if (started) parts.push(current);
  return parts;
}

/** 环境变量一行一个 KEY=VALUE，空行跳过。格式不对时返回出错的那一行。 */
export function parseEnvLines(text: string): { env: Record<string, string> } | { badLine: string } {
  const env: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const index = line.indexOf("=");
    const key = index > 0 ? line.slice(0, index).trim() : "";
    if (!ENV_NAME.test(key)) return { badLine: line };
    env[key] = line.slice(index + 1).trim();
  }
  return { env };
}

/** 检查表单。没问题返回 undefined，有问题返回给人看的一句话。 */
export function validateMcpDraft(draft: McpDraft, existing: Iterable<string>): string | undefined {
  const name = draft.name.trim();
  if (!name) return "名字不能为空。";
  if (!MCP_NAME.test(name)) return "名字只能用英文字母、数字、- 和 _。";
  for (const taken of existing) if (taken === name) return `已经有一个叫 ${name} 的 MCP 服务了。`;
  if (draft.transport === "stdio") {
    if (!splitCommandLine(draft.commandLine).length) return "命令不能为空。";
    const env = parseEnvLines(draft.env);
    if ("badLine" in env) return `环境变量要写成 KEY=VALUE：${env.badLine}`;
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(draft.url.trim());
  } catch {
    return "URL 格式不对。";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "URL 要以 https:// 开头。";
  const token = draft.bearerTokenEnvVar.trim();
  if (token && !ENV_NAME.test(token)) return "token 环境变量名只能用英文字母、数字和 _。";
  return undefined;
}

/** 表单 → config.toml 里 [mcp_servers.<name>] 那一节。字段名跟 `codex mcp add` 写出来的一样。 */
export function mcpServerConfig(draft: McpDraft): Record<string, JsonValue> {
  if (draft.transport === "stdio") {
    const [command = "", ...args] = splitCommandLine(draft.commandLine);
    const parsed = parseEnvLines(draft.env);
    const env = "env" in parsed ? parsed.env : {};
    return {
      command,
      ...(args.length ? { args } : {}),
      ...(Object.keys(env).length ? { env } : {}),
    };
  }
  const token = draft.bearerTokenEnvVar.trim();
  return { url: draft.url.trim(), ...(token ? { bearer_token_env_var: token } : {}) };
}

type UserConfig = {
  /** 用户 config.toml 的路径。 */
  file: string;
  /** 写配置时带上，别处改过了 Codex 会拒绝写，免得覆盖。 */
  version: string;
  mcpServers: Record<string, JsonValue>;
};

function asRecord(value: unknown): Record<string, JsonValue> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, JsonValue>)
    : undefined;
}

/** 读用户自己那层配置（不含项目、插件、系统那几层）。 */
export async function readUserConfig(client: CodexConnection): Promise<UserConfig> {
  const response = await client.request<v2.ConfigReadResponse>("config/read", {
    includeLayers: true,
  });
  const layer = response.layers?.find((item) => item.name.type === "user");
  if (layer?.name.type !== "user") throw new Error("找不到用户的 Codex 配置。");
  return {
    file: layer.name.file,
    version: layer.version,
    mcpServers: asRecord(asRecord(layer.config)?.mcp_servers) ?? {},
  };
}

async function writeMcpServers(
  client: CodexConnection,
  version: string,
  edit: v2.ConfigEdit,
): Promise<void> {
  await client.request<v2.ConfigWriteResponse>("config/batchWrite", {
    edits: [edit],
    expectedVersion: version,
    reloadUserConfig: true,
  });
  await client.request("config/mcpServer/reload", undefined);
}

export async function addMcpServer(client: CodexConnection, draft: McpDraft): Promise<void> {
  const config = await readUserConfig(client);
  const problem = validateMcpDraft(draft, Object.keys(config.mcpServers));
  if (problem) throw new Error(problem);
  await writeMcpServers(client, config.version, {
    keyPath: `mcp_servers.${draft.name.trim()}`,
    value: mcpServerConfig(draft),
    mergeStrategy: "replace",
  });
}

/** 只删用户 config.toml 里的；整张 mcp_servers 表换成去掉它之后的样子。 */
export async function removeMcpServer(client: CodexConnection, name: string): Promise<void> {
  const config = await readUserConfig(client);
  if (!(name in config.mcpServers)) throw new Error(`${name} 不在你的 config.toml 里，删不了。`);
  const { [name]: _removed, ...rest } = config.mcpServers;
  await writeMcpServers(client, config.version, {
    keyPath: "mcp_servers",
    value: rest,
    mergeStrategy: "replace",
  });
}

/** 开始 MCP 的 OAuth 登录，返回要在浏览器里打开的授权地址。 */
export async function startMcpLogin(
  client: CodexConnection,
  name: string,
  threadId?: string,
): Promise<string> {
  const response = await client.request<v2.McpServerOauthLoginResponse>("mcpServer/oauth/login", {
    name,
    threadId: threadId ?? null,
  });
  return response.authorizationUrl;
}

// ---- Skill ----

export type SkillDraft = { name: string; description: string; body: string };

/** Skill 名字：小写字母、数字和 -，同时也是文件夹名。 */
const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function validateSkillDraft(draft: SkillDraft): string | undefined {
  const name = draft.name.trim();
  if (!name) return "名字不能为空。";
  if (name.length > 64 || !SKILL_NAME.test(name))
    return "名字只能用小写英文字母、数字和 -，比如 fix-bug。";
  if (!draft.description.trim()) return "要写一句说明，Codex 靠它判断什么时候用这个 Skill。";
  return undefined;
}

/** 生成 SKILL.md：开头是 name 和 description，后面是正文。说明用 JSON 字符串写，YAML 也认。 */
export function skillMarkdown(draft: SkillDraft): string {
  const description = draft.description.trim().replace(/\s*\n\s*/g, " ");
  const body = draft.body.trim();
  return `---\nname: ${draft.name.trim()}\ndescription: ${JSON.stringify(description)}\n---\n${body ? `\n${body}\n` : ""}`;
}

function parentDir(path: string) {
  return path.slice(0, path.lastIndexOf("/")) || "/";
}

function baseName(path: string) {
  return path.replace(/\/+$/, "").split("/").at(-1) ?? "";
}

/** Codex 目录（一般是 ~/.codex）下的 skills/，从用户 config.toml 的位置推出来。 */
export async function userSkillsDir(client: CodexConnection): Promise<string> {
  const { file } = await readUserConfig(client);
  return `${parentDir(file)}/skills`;
}

async function exists(client: CodexConnection, path: string): Promise<boolean> {
  try {
    await client.request("fs/getMetadata", { path });
    return true;
  } catch {
    return false;
  }
}

function utf8Base64(text: string) {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function reloadSkills(client: CodexConnection) {
  await client.request("skills/list", { cwds: [], forceReload: true });
}

/** 新建：skills/<name>/SKILL.md。同名文件夹已经存在就不动。 */
export async function createSkill(client: CodexConnection, draft: SkillDraft): Promise<void> {
  const problem = validateSkillDraft(draft);
  if (problem) throw new Error(problem);
  const dir = `${await userSkillsDir(client)}/${draft.name.trim()}`;
  if (await exists(client, dir))
    throw new Error(`已经有一个叫 ${draft.name.trim()} 的 Skill 文件夹了。`);
  await client.request("fs/createDirectory", { path: dir, recursive: true });
  await client.request("fs/writeFile", {
    path: `${dir}/SKILL.md`,
    dataBase64: utf8Base64(skillMarkdown(draft)),
  });
  await reloadSkills(client);
}

/** 导入：把一个含 SKILL.md 的文件夹整个复制到 skills/ 下，文件夹名不变。 */
export async function importSkill(client: CodexConnection, folder: string): Promise<string> {
  const name = baseName(folder);
  if (!name) throw new Error("选的文件夹不对。");
  if (!(await exists(client, `${folder.replace(/\/+$/, "")}/SKILL.md`)))
    throw new Error(`「${name}」里没有 SKILL.md，不是一个 Skill 文件夹。`);
  const skillsDir = await userSkillsDir(client);
  const target = `${skillsDir}/${name}`;
  if (folder.replace(/\/+$/, "") === target)
    throw new Error(`「${name}」已经在 Codex 的 Skill 目录里了。`);
  if (await exists(client, target)) throw new Error(`已经有一个叫 ${name} 的 Skill 文件夹了。`);
  await client.request("fs/createDirectory", { path: skillsDir, recursive: true });
  await client.request("fs/copy", { sourcePath: folder, destinationPath: target, recursive: true });
  await reloadSkills(client);
  return name;
}
