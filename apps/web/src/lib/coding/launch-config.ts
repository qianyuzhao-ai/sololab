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

export type PackageManager = "pnpm" | "bun" | "yarn" | "npm";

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
 * 往已有的配置里新增或修改一个服务（同名的替换掉；传 previousName 时按原名字就地改名替换）。
 * 原文件里的其它字段、我们认不出的条目都原样留着。
 */
export function upsertLaunchServer(
  text: string | undefined,
  server: LaunchServer,
  previousName?: string,
) {
  let root: Record<string, unknown> = { version: "0.0.1", configurations: [] };
  try {
    const parsed = text ? JSON.parse(text) : undefined;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) root = parsed;
  } catch {
    // 坏的文件不硬改，当成新文件。
  }
  const list = Array.isArray(root.configurations) ? root.configurations : [];
  const targetName = previousName?.trim() || server.name;
  const index = list.findIndex(
    (item) => item && typeof item === "object" && (item as { name?: unknown }).name === targetName,
  );
  const entry = index >= 0 ? { ...(list[index] as object), ...server } : server;
  const configurations =
    index >= 0
      ? list.flatMap((item, i) => {
          if (i === index) return [entry];
          if (
            item &&
            typeof item === "object" &&
            (item as { name?: unknown }).name === server.name
          ) {
            return [];
          }
          return [item];
        })
      : [
          ...list.filter(
            (item) =>
              !(
                item &&
                typeof item === "object" &&
                (item as { name?: unknown }).name === server.name
              ),
          ),
          entry,
        ];
  return `${JSON.stringify({ ...root, configurations }, null, 2)}\n`;
}

/** 从配置里删掉指定名字的服务，保留文件里的其它字段和条目。 */
export function removeLaunchServer(text: string | undefined, name: string): string {
  let root: Record<string, unknown> = { version: "0.0.1", configurations: [] };
  try {
    const parsed = text ? JSON.parse(text) : undefined;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) root = parsed;
  } catch {
    return serializeLaunchConfig([]);
  }
  const list = Array.isArray(root.configurations) ? root.configurations : [];
  const target = name.trim();
  const configurations = list.filter(
    (item) => !(item && typeof item === "object" && (item as { name?: unknown }).name === target),
  );
  return `${JSON.stringify({ ...root, configurations }, null, 2)}\n`;
}

/** 按项目根目录下的锁文件推断包管理器，没找到时默认用 pnpm。 */
export function detectPackageManagerFromFiles(fileNames: Iterable<string>): PackageManager {
  const set = new Set(fileNames);
  if (set.has("pnpm-lock.yaml")) return "pnpm";
  if (set.has("bun.lock") || set.has("bun.lockb")) return "bun";
  if (set.has("yarn.lock")) return "yarn";
  if (set.has("package-lock.json")) return "npm";
  return "pnpm";
}

const IGNORED_SCRIPT_NAME_RE =
  /^(?:pre|post)?(?:build|test|lint|check|typecheck|format|clean|prepare|install|publish|release|version|deploy|desktop)(?:[:.-]|$)/i;
const WEB_SCRIPT_NAME_RE =
  /^(?:dev|dev:web|web|start|preview|storybook|serve|docs|docs:dev|playground)$/i;
const WEB_SERVER_CMD_RE =
  /\b(?:vite|next\s+(?:dev|start)|astro\s+(?:dev|preview)|nuxt\s+(?:dev|preview)|storybook\s+dev|wrangler\s+dev|webpack\s+serve|rsbuild\s+dev|react-router\s+dev|remix\s+vite:dev|docusaurus\s+start|http\.server|serve\b)/i;
const DESKTOP_ONLY_CMD_RE = /\b(?:electron-builder|electron-forge|tauri\s+dev)\b/i;

function extractPortFromCommand(cmd: string): number | undefined {
  const patterns = [
    /(?:--port|-p)(?:=|\s+)(\d{2,5})\b/i,
    /\bPORT=(\d{2,5})\b/,
    /\bhttp\.server\s+(\d{2,5})\b/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(cmd);
    if (match) {
      const port = Number(match[1]);
      if (isPort(port)) return port;
    }
  }
  return undefined;
}

function inferDefaultPort(scriptName: string, cmd: string): number {
  const explicit = extractPortFromCommand(cmd);
  if (explicit) return explicit;
  const lowerCmd = cmd.toLowerCase();
  const lowerName = scriptName.toLowerCase();
  if (lowerName.includes("storybook") || lowerCmd.includes("storybook")) return 6006;
  if (lowerCmd.includes("astro")) return 4321;
  if (lowerCmd.includes("wrangler")) return 8787;
  if (lowerCmd.includes("vite preview") || lowerName === "preview") return 4173;
  if (
    lowerCmd.includes("vite") ||
    lowerCmd.includes("rsbuild") ||
    lowerCmd.includes("react-router dev")
  ) {
    return 5173;
  }
  if (lowerCmd.includes("http.server") || lowerCmd.includes("webpack serve")) return 8080;
  return 3000;
}

function buildScriptInvocation(
  pm: PackageManager,
  scriptName: string,
): { runtimeExecutable: string; runtimeArgs: string[] } {
  if (pm === "npm") {
    return {
      runtimeExecutable: "npm",
      runtimeArgs: scriptName === "start" ? ["start"] : ["run", scriptName],
    };
  }
  if (pm === "bun") {
    return { runtimeExecutable: "bun", runtimeArgs: ["run", scriptName] };
  }
  return { runtimeExecutable: pm, runtimeArgs: [scriptName] };
}

/**
 * 从项目的 package.json 里自动识别常见本地 Web 开发/预览脚本，免去首次手动填命令和端口。
 */
export function detectPackageServers(
  packageJsonText: string,
  options?: { packageManager?: PackageManager },
): LaunchServer[] {
  try {
    const pkg = JSON.parse(packageJsonText) as {
      packageManager?: unknown;
      scripts?: unknown;
    } | null;
    if (!pkg || typeof pkg !== "object") return [];
    const scripts = pkg.scripts;
    if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) return [];

    let pm: PackageManager = options?.packageManager ?? "pnpm";
    if (typeof pkg.packageManager === "string") {
      const declared = pkg.packageManager.split("@")[0]?.trim().toLowerCase();
      if (declared === "pnpm" || declared === "bun" || declared === "yarn" || declared === "npm") {
        pm = declared;
      }
    }

    const detected: LaunchServer[] = [];
    for (const [rawName, rawCmd] of Object.entries(scripts as Record<string, unknown>)) {
      const name = rawName.trim();
      if (!name || typeof rawCmd !== "string" || !rawCmd.trim()) continue;
      if (IGNORED_SCRIPT_NAME_RE.test(name)) continue;
      if (name === "dev:desktop" || DESKTOP_ONLY_CMD_RE.test(rawCmd)) continue;
      if (!WEB_SCRIPT_NAME_RE.test(name) && !WEB_SERVER_CMD_RE.test(rawCmd)) continue;
      if (/\bbuild\b/i.test(rawCmd) && !WEB_SERVER_CMD_RE.test(rawCmd)) continue;

      const port = inferDefaultPort(name, rawCmd);
      const { runtimeExecutable, runtimeArgs } = buildScriptInvocation(pm, name);
      detected.push({ name, runtimeExecutable, runtimeArgs, port });
    }
    return detected;
  } catch {
    return [];
  }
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
