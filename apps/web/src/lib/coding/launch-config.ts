/**
 * 项目里 `.claude/launch.json` 的读写：列出这个项目能启动的本机服务。
 * 直接跟 Claude 共用这份文件，格式也一样，不另起一份。
 */
export const LAUNCH_CONFIG_DIR = ".claude";
export const LAUNCH_CONFIG_PATH = `${LAUNCH_CONFIG_DIR}/launch.json`;

export type LaunchServer = {
  name: string;
  runtimeExecutable: string;
  runtimeArgs: string[];
  port: number;
};

function isPort(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value < 65536;
}

/** 解析配置；格式不对的条目直接跳过，整份坏了就当没有。 */
export function parseLaunchConfig(text: string): LaunchServer[] {
  try {
    const value = JSON.parse(text) as { configurations?: unknown };
    if (!Array.isArray(value?.configurations)) return [];
    return value.configurations.flatMap((item): LaunchServer[] => {
      const {
        name,
        runtimeExecutable,
        runtimeArgs = [],
        port,
      } = (item ?? {}) as Record<string, unknown>;
      if (typeof name !== "string" || !name.trim()) return [];
      if (typeof runtimeExecutable !== "string" || !runtimeExecutable.trim()) return [];
      if (!Array.isArray(runtimeArgs) || !runtimeArgs.every((arg) => typeof arg === "string"))
        return [];
      if (!isPort(port)) return [];
      return [{ name: name.trim(), runtimeExecutable, runtimeArgs, port }];
    });
  } catch {
    return [];
  }
}

export function serializeLaunchConfig(servers: LaunchServer[]) {
  return `${JSON.stringify({ version: "0.0.1", configurations: servers }, null, 2)}\n`;
}

/**
 * 往已有的配置里加一个服务（同名的替换掉）。文件是跟 Claude 共用的，
 * 原来的其它字段、我们认不出的条目都原样留着，只动 configurations 里同名的那一条。
 * 原文件不存在或者坏了，就新写一份。
 */
export function upsertLaunchServer(text: string | undefined, server: LaunchServer) {
  let root: Record<string, unknown> = { version: "0.0.1", configurations: [] };
  try {
    const parsed = text ? JSON.parse(text) : undefined;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) root = parsed;
  } catch {
    // 坏的文件不硬改，当成新文件。
  }
  const list = Array.isArray(root.configurations) ? root.configurations : [];
  const index = list.findIndex(
    (item) => item && typeof item === "object" && (item as { name?: unknown }).name === server.name,
  );
  const entry = index >= 0 ? { ...(list[index] as object), ...server } : server;
  const configurations =
    index >= 0 ? list.map((item, i) => (i === index ? entry : item)) : [...list, entry];
  return `${JSON.stringify({ ...root, configurations }, null, 2)}\n`;
}

/** 把「pnpm run dev --port 3000」这样的一行拆成程序和参数。支持单引号、双引号。 */
export function splitCommandLine(line: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | undefined;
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

/** 给 shell 用的参数加引号；简单的路径、单词原样返回。 */
export function shellQuote(arg: string) {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`;
}

/** 在终端里要敲的那一行命令。 */
export function serverCommand(server: LaunchServer) {
  return [server.runtimeExecutable, ...server.runtimeArgs].map(shellQuote).join(" ");
}

export function serverUrl(server: Pick<LaunchServer, "port">) {
  return `http://localhost:${server.port}/`;
}

/** 地址栏里的输入变成网址：没写协议的补上，localhost / *.localhost / *.local / IP / 纯端口用 http，其余用 https。 */
export function normalizeAddress(input: string): string | undefined {
  const text = input.trim();
  if (!text) return undefined;
  if (/^https?:\/\//i.test(text)) return text;
  const portMatch = /^:?(\d{1,5})(\/.*)?$/.exec(text);
  if (portMatch) {
    const port = Number(portMatch[1]);
    if (port >= 1 && port <= 65535) {
      return `http://localhost:${port}${portMatch[2] || "/"}`;
    }
    return undefined;
  }
  if (
    /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|\d+\.\d+\.\d+\.\d+|[^\s/:]+\.(?:localhost|local))(:\d+)?(\/|$)/i.test(
      text,
    )
  ) {
    return `http://${text}`;
  }
  if (/^[^\s/]+\.[^\s/]+/.test(text)) return `https://${text}`;
  return undefined;
}
