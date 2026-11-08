import type { CodingTurn } from "./thread-reducer.ts";

/** kind 只在 Codex 的新建、删除文件时有：这时 patch 是整个文件的内容，不是 unified diff。 */
export type DiffFile = { path: string; patch: string; kind?: "add" | "delete" };

export type DiffLine = {
  type: "context" | "added" | "removed";
  text: string;
  oldLine?: number;
  newLine?: number;
};

/** skippedBefore：这一段前面有多少行没改、diff 里没给出来。 */
export type DiffHunk = { skippedBefore: number; lines: DiffLine[] };

export type ParsedDiff = {
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
  binary: boolean;
};

export function splitUnifiedDiff(diff: string): DiffFile[] {
  if (!diff.trim()) return [];
  const files = new Map<string, string>();
  for (const patch of diff.split(/(?=^diff --git )/m)) {
    if (!patch.trim()) continue;
    const header = patch.split(/^@@/m, 1)[0] ?? patch;
    const path =
      /^rename to (.+)$/m.exec(header)?.[1] ??
      /^\+\+\+ "?b\/([^\t\r\n]+?)(?:"?)(?:\t.*)?\r?$/m.exec(header)?.[1] ??
      /^--- "?a\/([^\t\r\n]+?)(?:"?)(?:\t.*)?\r?$/m.exec(header)?.[1] ??
      /^diff --git .* "?b\/(.+?)"?\r?$/m.exec(header)?.[1] ??
      "改动详情";
    const previous = files.get(path);
    files.set(path, previous ? `${previous}\n${patch}` : patch);
  }
  return [...files].map(([path, patch]) => ({ path, patch }));
}

export function latestTurnDiff(turns: CodingTurn[]): DiffFile[] {
  for (const turn of [...turns].reverse()) {
    if (turn.diff !== undefined) return splitUnifiedDiff(turn.diff);
    const changes = new Map<string, { patches: string[]; kinds: Set<string> }>();
    for (const item of turn.items) {
      if (item.type !== "fileChange" || item.status === "failed" || item.status === "declined")
        continue;
      for (const { path, diff, kind } of item.changes) {
        const change = changes.get(path) ?? { patches: [], kinds: new Set() };
        if (!change.patches.includes(diff)) change.patches.push(diff);
        change.kinds.add(kind.type);
        changes.set(path, change);
      }
    }
    if (changes.size)
      return [...changes].map(([path, { patches, kinds }]) => {
        const [only] = kinds;
        const kind = kinds.size === 1 && (only === "add" || only === "delete") ? only : undefined;
        return { path, patch: patches.join("\n"), ...(kind && { kind }) };
      });
  }
  return [];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** 把一个文件的 patch 拆成带新旧行号的行，顺便数增删行数。 */
export function parseFilePatch({ patch, kind }: DiffFile): ParsedDiff {
  const rows = patch.endsWith("\n") ? patch.slice(0, -1).split("\n") : patch.split("\n");
  const binary = /^Binary files /m.test(patch);
  if (kind || !rows.some((row) => HUNK_HEADER.test(row))) {
    if (!kind || !patch) return { hunks: [], additions: 0, deletions: 0, binary };
    const added = kind === "add";
    const lines = rows.map(
      (text, index): DiffLine =>
        added
          ? { type: "added", text, newLine: index + 1 }
          : { type: "removed", text, oldLine: index + 1 },
    );
    return {
      hunks: [{ skippedBefore: 0, lines }],
      additions: added ? lines.length : 0,
      deletions: added ? 0 : lines.length,
      binary: false,
    };
  }

  const hunks: DiffHunk[] = [];
  let additions = 0;
  let deletions = 0;
  let current: DiffHunk | undefined;
  let oldLine = 0;
  let newLine = 0;
  // 段头写明了新旧各有几行，按数吃行，吃完就停。这样夹在中间的 diff --git、---、+++ 头不会被当成改动。
  let oldLeft = 0;
  let newLeft = 0;
  let oldEnd = 0;
  for (const row of rows) {
    const header = HUNK_HEADER.exec(row);
    if (header) {
      oldLine = Number(header[1]);
      newLine = Number(header[3]);
      oldLeft = Number(header[2] ?? 1);
      newLeft = Number(header[4] ?? 1);
      // 新建文件的段头是 -0,0，起点按第 1 行算。换了文件（行号倒回去）就不算跳过的行。
      const start = Math.max(oldLine, 1);
      current = { skippedBefore: Math.max(start - oldEnd - 1, 0), lines: [] };
      hunks.push(current);
      continue;
    }
    if (!current || (oldLeft <= 0 && newLeft <= 0)) {
      if (row.startsWith("diff --git ")) oldEnd = 0;
      continue;
    }
    const mark = row[0];
    const text = row.slice(1);
    if (mark === "+") {
      current.lines.push({ type: "added", text, newLine: newLine++ });
      newLeft--;
      additions++;
    } else if (mark === "-") {
      current.lines.push({ type: "removed", text, oldLine: oldLine++ });
      oldLeft--;
      deletions++;
    } else if (mark === " " || row === "") {
      current.lines.push({ type: "context", text, oldLine: oldLine++, newLine: newLine++ });
      oldLeft--;
      newLeft--;
    }
    // 其余是 "\ No newline at end of file"，不显示。
    oldEnd = oldLine - 1;
  }
  return { hunks, additions, deletions, binary };
}

const LANGUAGES: Record<string, string> = {
  bash: "bash",
  cjs: "javascript",
  css: "css",
  html: "html",
  js: "javascript",
  json: "json",
  jsonc: "json",
  jsx: "jsx",
  md: "markdown",
  mjs: "javascript",
  mts: "typescript",
  py: "python",
  sh: "bash",
  sql: "sql",
  ts: "typescript",
  tsx: "tsx",
  yaml: "yaml",
  yml: "yaml",
  zsh: "bash",
};

/** 按扩展名猜语法高亮的语言，认不出来就返回 "text"（不高亮）。 */
export function languageForPath(path: string) {
  const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase();
  return (ext && LANGUAGES[ext]) ?? "text";
}

/** 拆成文件名和所在目录，目录为空表示在项目根下。 */
export function splitPath(path: string) {
  const index = path.lastIndexOf("/");
  return index < 0
    ? { name: path, dir: "" }
    : { name: path.slice(index + 1), dir: path.slice(0, index) };
}

/**
 * 把一段里「连着删掉几行、紧接着又加几行」按顺序一一配对，并排视图和字词高亮都靠它。
 * 返回并排的行：left 是旧文件那边的行下标，right 是新文件那边的，没有对应的一边留空。
 */
export function sideBySideRows(lines: DiffLine[]): { left?: number; right?: number }[] {
  const rows: { left?: number; right?: number }[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line?.type === "context") {
      rows.push({ left: index, right: index });
      index++;
      continue;
    }
    const removed: number[] = [];
    const added: number[] = [];
    while (lines[index]?.type === "removed") removed.push(index++);
    while (lines[index]?.type === "added") added.push(index++);
    for (let i = 0; i < Math.max(removed.length, added.length); i++)
      rows.push({ left: removed[i], right: added[i] });
  }
  return rows;
}

export type WordRanges = [start: number, end: number][];

// 英文、数字按词切；中文和标点一个字一个块；连续空白算一块。
const WORD = /[A-Za-z0-9_]+|\s+|./gu;
const MAX_WORD_TOKENS = 400;

/**
 * 一对改过的行里，具体哪些字词变了。返回的是字符下标区间。
 * 两行差别太大（变了七成以上）就不标，整行的底色已经够说明问题。
 */
export function wordDiff(
  before: string,
  after: string,
): { removed: WordRanges; added: WordRanges } | null {
  const a = before.match(WORD) ?? [];
  const b = after.match(WORD) ?? [];
  if (!a.length || !b.length || a.length > MAX_WORD_TOKENS || b.length > MAX_WORD_TOKENS)
    return null;
  // 最长公共子序列，表从后往前填。
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
  const keepA = new Array<boolean>(a.length).fill(false);
  const keepB = new Array<boolean>(b.length).fill(false);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      keepA[i++] = true;
      keepB[j++] = true;
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) i++;
    else j++;
  }
  const ranges = (tokens: string[], keep: boolean[]) => {
    const out: WordRanges = [];
    let offset = 0;
    let changed = 0;
    tokens.forEach((token, index) => {
      const end = offset + token.length;
      if (!keep[index]) {
        changed += token.length;
        const last = out.at(-1);
        if (last && last[1] === offset) last[1] = end;
        else out.push([offset, end]);
      }
      offset = end;
    });
    return { out, ratio: offset ? changed / offset : 0 };
  };
  const removed = ranges(a, keepA);
  const added = ranges(b, keepB);
  if (removed.ratio > 0.7 && added.ratio > 0.7) return null;
  return { removed: removed.out, added: added.out };
}

/** 一段里每一行要标出来的字词区间，按行下标存。 */
export function hunkWordRanges(lines: DiffLine[]) {
  const result = new Map<number, WordRanges>();
  for (const { left, right } of sideBySideRows(lines)) {
    if (left === undefined || right === undefined || left === right) continue;
    const diff = wordDiff(lines[left]?.text ?? "", lines[right]?.text ?? "");
    if (!diff) continue;
    result.set(left, diff.removed);
    result.set(right, diff.added);
  }
  return result;
}

export type FileCategory = "source" | "test" | "build" | "generated";

/** 粗分一下文件：测试、构建（锁文件和产物目录）、生成的，其余算源码。 */
export function fileCategory(path: string): FileCategory {
  if (
    /(^|\/)(generated|__generated__)\//.test(path) ||
    /\.(gen|generated)\.[^/]+$/.test(path) ||
    /(^|\/)worker-configuration\.d\.ts$/.test(path)
  )
    return "generated";
  if (
    /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Cargo\.lock)$/.test(path) ||
    /(^|\/)(dist|build|target|out|storybook-static)\//.test(path)
  )
    return "build";
  if (/(^|\/)(test|tests|__tests__|spec)\//.test(path) || /[._](test|spec)\.[^/]+$/.test(path))
    return "test";
  return "source";
}
