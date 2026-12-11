/** 文件面板用到的纯函数：路径、排序、编码、git 状态。都不碰网络，方便单测。 */

/** 项目根目录 + 相对路径 → 绝对路径。相对路径为空就是根目录本身。 */
export function joinPath(root: string, relative: string) {
  if (!relative) return root;
  return `${root.replace(/\/+$/, "")}/${relative.replace(/^\/+/, "")}`;
}

/** 绝对路径 → 相对项目根的路径；不在项目里返回 undefined。 */
export function relativePath(root: string, path: string) {
  const base = root.replace(/\/+$/, "");
  if (path === base) return "";
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : undefined;
}

export function parentPath(relative: string) {
  const index = relative.lastIndexOf("/");
  return index < 0 ? "" : relative.slice(0, index);
}

export function baseName(relative: string) {
  return relative.slice(relative.lastIndexOf("/") + 1);
}

export type DirEntry = { name: string; isDirectory: boolean };

/** 文件夹在前，文件在后；同类按名字排，不分大小写。 */
export function sortEntries<T extends DirEntry>(entries: T[]) {
  return [...entries].sort(
    (a, b) =>
      Number(b.isDirectory) - Number(a.isDirectory) ||
      a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }) ||
      a.name.localeCompare(b.name),
  );
}

// 超过这个大小不在代码编辑器里打开，免得卡住界面。
export const MAX_EDITABLE_BYTES = 2 * 1024 * 1024;
// 媒体与 PDF 预览复用主进程 10 MB 单文件上限，避免大图或文档被 2 MB 文本上限挡住。
export const MAX_PREVIEW_BYTES = 10 * 1024 * 1024;

export type FilePreviewKind = "image" | "pdf" | "video" | "audio";

export type FilePreviewInfo = {
  kind: FilePreviewKind;
  mimeType: string;
  /** 小写扩展名（不含点号），方便展示格式标签。 */
  extension: string;
  /** SVG 同时是文本文件，支持在预览和源码编辑之间切换。 */
  isSvg?: boolean;
};

const PREVIEW_EXTENSION_MAP: Record<string, Omit<FilePreviewInfo, "extension">> = {
  // 常见图像格式
  png: { kind: "image", mimeType: "image/png" },
  jpg: { kind: "image", mimeType: "image/jpeg" },
  jpeg: { kind: "image", mimeType: "image/jpeg" },
  gif: { kind: "image", mimeType: "image/gif" },
  webp: { kind: "image", mimeType: "image/webp" },
  avif: { kind: "image", mimeType: "image/avif" },
  bmp: { kind: "image", mimeType: "image/bmp" },
  ico: { kind: "image", mimeType: "image/x-icon" },
  svg: { kind: "image", mimeType: "image/svg+xml", isSvg: true },
  // 常见文档格式
  pdf: { kind: "pdf", mimeType: "application/pdf" },
  // 常见视频格式
  mp4: { kind: "video", mimeType: "video/mp4" },
  m4v: { kind: "video", mimeType: "video/mp4" },
  webm: { kind: "video", mimeType: "video/webm" },
  mov: { kind: "video", mimeType: "video/quicktime" },
  ogv: { kind: "video", mimeType: "video/ogg" },
  // 常见音频格式
  mp3: { kind: "audio", mimeType: "audio/mpeg" },
  wav: { kind: "audio", mimeType: "audio/wav" },
  ogg: { kind: "audio", mimeType: "audio/ogg" },
  m4a: { kind: "audio", mimeType: "audio/mp4" },
  aac: { kind: "audio", mimeType: "audio/aac" },
  flac: { kind: "audio", mimeType: "audio/flac" },
  opus: { kind: "audio", mimeType: "audio/opus" },
};

/** 识别文件面板可直接预览的常见图像、PDF 与音视频格式（按扩展名判断，不区分大小写）。 */
export function filePreviewInfo(path: string): FilePreviewInfo | undefined {
  const ext = /\.([^./]+)$/.exec(baseName(path))?.[1]?.toLowerCase();
  if (!ext) return undefined;
  const matched = PREVIEW_EXTENSION_MAP[ext];
  return matched ? { ...matched, extension: ext } : undefined;
}

/** 把主进程返回的 base64 字符串解回字节数组，用于构造 Blob URL。 */
export function decodeBase64Bytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** 格式化文件大小，给预览栏展示用（B / KB / MB）。 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

export type DecodedFile =
  | { kind: "text"; text: string }
  | { kind: "binary" }
  | { kind: "tooLarge"; bytes: number };

/** Codex 读文件返回 base64。看前 8 KB 有没有 0 字节、能不能按 UTF-8 解开，判断是不是文本。 */
export function decodeFile(base64: string): DecodedFile {
  const binary = atob(base64);
  if (binary.length > MAX_EDITABLE_BYTES) return { kind: "tooLarge", bytes: binary.length };
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (bytes.subarray(0, 8192).includes(0)) return { kind: "binary" };
  try {
    return { kind: "text", text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { kind: "binary" };
  }
}

export function encodeText(text: string) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** 文件树右边的字母：M 改过、A 新加入暂存、U 没被跟踪、D 删了、R 改名、C 有冲突。 */
export type GitMark = "M" | "A" | "U" | "D" | "R" | "C";
export type GitStatus = {
  /** 相对路径 → 标记。没被跟踪的整个目录，git 只给目录本身（以 / 结尾的已去掉）。 */
  files: Map<string, GitMark>;
  /** 被忽略的路径（文件或目录），界面上显示成灰色。 */
  ignored: Set<string>;
};

function markOf(x: string, y: string): GitMark {
  if (x === "?" && y === "?") return "U";
  if (x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D")) return "C";
  if (x === "R" || y === "R") return "R";
  if (x === "A") return "A";
  if (x === "D" || y === "D") return "D";
  return "M";
}

/** 解析 `git status --porcelain=v1 -z --ignored=traditional` 的输出。 */
export function parseGitStatus(stdout: string): GitStatus {
  const files = new Map<string, GitMark>();
  const ignored = new Set<string>();
  const records = stdout.split("\0");
  for (let i = 0; i < records.length; i++) {
    const record = records[i] ?? "";
    if (record.length < 4) continue;
    const x = record[0] ?? " ";
    const y = record[1] ?? " ";
    const path = record.slice(3).replace(/\/$/, "");
    // 改名、复制后面还跟着一条旧路径，跳过。
    if (x === "R" || x === "C") i++;
    if (x === "!") ignored.add(path);
    else files.set(path, markOf(x, y));
  }
  return { files, ignored };
}

/** 这个路径自己或者某个上级目录被忽略了吗。 */
export function isIgnored(status: GitStatus | undefined, relative: string) {
  if (!status?.ignored.size) return false;
  for (let path = relative; path; path = parentPath(path))
    if (status.ignored.has(path)) return true;
  return false;
}

/** 文件的标记。文件在一个整体没被跟踪的目录里时，也算没被跟踪。 */
export function fileMark(status: GitStatus | undefined, relative: string): GitMark | undefined {
  if (!status) return undefined;
  const own = status.files.get(relative);
  if (own) return own;
  for (let path = parentPath(relative); path; path = parentPath(path))
    if (status.files.get(path) === "U") return "U";
  return undefined;
}

/** 目录里有没有改动过的文件（目录前面画个小圆点）。 */
export function folderHasChanges(status: GitStatus | undefined, relative: string) {
  if (!status) return false;
  if (status.files.has(relative)) return true;
  const prefix = `${relative}/`;
  for (const path of status.files.keys()) if (path.startsWith(prefix)) return true;
  return false;
}

/** 解析 `git grep -n -z` 的结果：文件\0行号\0内容。 */
export function parseGrep(stdout: string, limit = 200) {
  const results: { path: string; line: number; text: string }[] = [];
  for (const row of stdout.split("\n")) {
    if (!row) continue;
    const [path = "", line = "0", ...rest] = row.split("\0");
    results.push({ path, line: Number(line), text: rest.join("\0").trim() });
    if (results.length >= limit) break;
  }
  return results;
}

export type FileLink = { path: string; line?: number };
export type ResolvedFileTarget = { project: string; path: string; line?: number };

const ROOT_FILE_LINE_RE = /^[^/:?#\s]+\.[^/:?#\s]+:\d+(?::\d+)?(?:[?#].*)?$/;

function isRootFileLineHref(value: string): boolean {
  return ROOT_FILE_LINE_RE.test(value);
}

function decodeTarget(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    // 不是合法的编码就用原文。
    return raw;
  }
}

/** 拆出链接里的路径与行号（不校验属于哪个项目）。非文件链接返回 undefined。 */
function extractFileLocation(href: string): { target: string; line?: number } | null | undefined {
  let target = href.trim();
  if (!target || target.startsWith("#")) return undefined;
  if (/^file:\/\//i.test(target)) target = target.replace(/^file:\/\/(localhost)?/i, "");
  else if (!isRootFileLineHref(target) && /^[a-z][a-z0-9+.-]*:/i.test(target)) return undefined;
  let line: number | undefined;
  const hash = /#L(\d+)(?:C\d+)?(?:-L?\d+(?:C\d+)?)?$/i.exec(target);
  if (hash) {
    line = Number(hash[1]);
    target = target.slice(0, hash.index);
  } else target = target.replace(/#.*$/, "");
  const suffix = /:(\d+)(?::\d+)?$/.exec(target);
  if (suffix) {
    line ??= Number(suffix[1]);
    target = target.slice(0, suffix.index);
  }
  target = decodeTarget(target.replace(/\?.*$/, ""));
  if (!target) return undefined;
  return line ? { target, line } : { target };
}

function matchRelativeInProject(root: string, target: string): string | undefined {
  const direct = relativePath(root, target);
  if (direct !== undefined) return direct;
  const decodedRoot = decodeTarget(root);
  return decodedRoot !== root ? relativePath(decodedRoot, target) : undefined;
}

/**
 * 回复里的链接是不是指向项目里的文件。Codex 常写 `[a.ts](src/a.ts:12)`、`(/绝对路径/a.ts#L12)` 这种。
 * 返回 undefined：不是文件链接（http、mailto、页内锚点），照常处理；
 * 返回 null：是文件，但不在这个项目里，打不开；
 * 返回 { path, line }：项目内的相对路径和行号。
 */
export function parseFileLink(href: string, project: string): FileLink | null | undefined {
  const extracted = extractFileLocation(href);
  if (!extracted) return extracted;
  const { target, line } = extracted;
  let relative: string | undefined;
  if (target.startsWith("/")) relative = matchRelativeInProject(project, target);
  else if (target.startsWith("~")) return null;
  else relative = target.replace(/^(\.\/)+/, "").replace(/\/+$/, "");
  if (!relative || relative.split("/").includes("..")) return null;
  return line ? { path: relative, line } : { path: relative };
}

/**
 * 把回复里的文件链接解析成右侧栏「文件」面板能打开的目标（项目根目录 + 相对路径 + 行号）。
 * 优先落进当前项目，其次匹配已知项目里最长的前缀；如果是项目外的绝对路径，就用它的父目录临时承接。
 */
export function resolveFileLinkTarget(
  href: string,
  project?: string,
  candidateProjects: readonly string[] = [],
): ResolvedFileTarget | null | undefined {
  const extracted = extractFileLocation(href);
  if (!extracted) return extracted;
  const { target, line } = extracted;
  const withLine = (resolvedProject: string, path: string): ResolvedFileTarget =>
    line ? { project: resolvedProject, path, line } : { project: resolvedProject, path };

  if (!target.startsWith("/")) {
    if (target.startsWith("~") || !project) return null;
    const relative = target.replace(/^(\.\/)+/, "").replace(/\/+$/, "");
    if (!relative || relative.split("/").includes("..")) return null;
    return withLine(project, relative);
  }

  const clean = target.replace(/\/+$/, "");
  if (!clean || clean === "/" || clean.split("/").includes("..")) return null;

  if (project) {
    const inCurrent = matchRelativeInProject(project, clean);
    if (inCurrent !== undefined) {
      return inCurrent ? withLine(project, inCurrent) : null;
    }
  }

  const sortedCandidates = [...candidateProjects].sort(
    (a, b) => b.replace(/\/+$/, "").length - a.replace(/\/+$/, "").length,
  );
  for (const candidate of sortedCandidates) {
    if (!candidate) continue;
    const inCandidate = matchRelativeInProject(candidate, clean);
    if (inCandidate !== undefined) {
      return inCandidate ? withLine(candidate, inCandidate) : null;
    }
  }

  const slash = clean.lastIndexOf("/");
  const parentDir = slash > 0 ? clean.slice(0, slash) : "/";
  const fileName = clean.slice(slash + 1);
  if (!fileName) return null;
  return withLine(parentDir, fileName);
}

const MARKDOWN_EXTENSIONS = new Set(["md", "markdown", "mdown", "mkd", "mdx"]);

/** 判断路径是不是 Markdown 文件（按扩展名判断，不区分大小写）。 */
export function isMarkdownPath(path: string): boolean {
  const ext = /\.([^./]+)$/.exec(baseName(path))?.[1]?.toLowerCase();
  return Boolean(ext && MARKDOWN_EXTENSIONS.has(ext));
}

/**
 * 把文件开头的 YAML frontmatter 拆出来，方便预览区折叠展示。
 * 只认第 1 行是 `---`、有独立闭合行且首条内容像 `key: value` 的块，避免误伤普通分隔线。
 */
export function splitMarkdownFrontmatter(text: string): { frontmatter?: string; body: string } {
  const normalized = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const openMatch = /^---[ \t]*\r?\n/.exec(normalized);
  if (!openMatch) return { body: text };

  const rest = normalized.slice(openMatch[0].length);
  const lines = rest.split(/\r?\n/);
  const closeIndex = lines.findIndex((line) => /^(?:---|\.\.\.)[ \t]*$/.test(line));
  if (closeIndex <= 0) return { body: text };

  const frontmatterLines = lines.slice(0, closeIndex);
  const firstContentLine = frontmatterLines.find((line) => {
    const trimmed = line.trim();
    return trimmed.length > 0 && !trimmed.startsWith("#");
  });
  if (!firstContentLine || !/^[A-Za-z0-9_.-]+\s*:/.test(firstContentLine)) {
    return { body: text };
  }

  return {
    frontmatter: frontmatterLines.join("\n"),
    body: lines.slice(closeIndex + 1).join("\n"),
  };
}
