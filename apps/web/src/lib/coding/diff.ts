import type { CodingTurn } from "./thread-reducer.ts";

type DiffFile = { path: string; patch: string };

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
    const changes = new Map<string, string[]>();
    for (const item of turn.items) {
      if (item.type !== "fileChange" || item.status === "failed" || item.status === "declined")
        continue;
      for (const { path, diff } of item.changes) {
        const patches = changes.get(path) ?? [];
        if (!patches.includes(diff)) patches.push(diff);
        changes.set(path, patches);
      }
    }
    if (changes.size)
      return [...changes].map(([path, patches]) => ({ path, patch: patches.join("\n") }));
  }
  return [];
}
