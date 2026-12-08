import type { GitRepoOverview } from "@sololab/desktop/api";
import { t } from "../i18n/index.ts";

export const UNCOMMITTED_COMMIT_SHA = "__uncommitted__";
export const GRAPH_PALETTE_SIZE = 8;

export type GraphEdge = {
  fromCol: number;
  toCol: number;
  color: number;
};

export type CommitGraphRow = {
  sha: string;
  col: number;
  color: number;
  topSegments: GraphEdge[];
  bottomSegments: GraphEdge[];
  laneCount: number;
  isMerge: boolean;
};

type ActiveLane = {
  sha: string;
  color: number;
};

/**
 * 为按时间/拓扑排好序的提交列表计算多泳道 DAG 坐标和连线。
 * 每条分支尽量固定在同一列并保持同一颜色；搜索过滤模式下只连可见的父提交，避免冒出一堆悬空线。
 */
export function computeCommitGraph(
  commits: readonly { sha: string; parents: readonly string[] }[],
  options: { filtered?: boolean } = {},
): { rows: CommitGraphRow[]; maxLanes: number } {
  const visibleSet = options.filtered ? new Set(commits.map((commit) => commit.sha)) : undefined;
  let lanes: (ActiveLane | null)[] = [];
  let nextColor = 0;

  const allocColor = () => {
    const color = nextColor % GRAPH_PALETTE_SIZE;
    nextColor += 1;
    return color;
  };

  const rows: CommitGraphRow[] = [];
  let maxLanes = 1;

  for (const commit of commits) {
    const enteringLaneCount = lanes.length;
    const matchingCols: number[] = [];
    for (let c = 0; c < lanes.length; c += 1) {
      if (lanes[c]?.sha === commit.sha) {
        matchingCols.push(c);
      }
    }

    let nodeCol: number;
    let nodeColor: number;
    const topSegments: GraphEdge[] = [];

    if (matchingCols.length > 0) {
      nodeCol = matchingCols[0] ?? 0;
      nodeColor = lanes[nodeCol]?.color ?? allocColor();
      for (let c = 0; c < lanes.length; c += 1) {
        const lane = lanes[c];
        if (!lane) continue;
        if (lane.sha === commit.sha) {
          topSegments.push({ fromCol: c, toCol: nodeCol, color: lane.color });
          if (c !== nodeCol) {
            lanes[c] = null;
          }
        } else {
          topSegments.push({ fromCol: c, toCol: c, color: lane.color });
        }
      }
    } else {
      const emptyIndex = lanes.indexOf(null);
      nodeCol = emptyIndex >= 0 ? emptyIndex : lanes.length;
      nodeColor = allocColor();
      if (nodeCol >= lanes.length) {
        lanes.push(null);
      }
      for (let c = 0; c < lanes.length; c += 1) {
        const lane = lanes[c];
        if (!lane) continue;
        topSegments.push({ fromCol: c, toCol: c, color: lane.color });
      }
    }

    // 去重父提交，并在过滤模式下忽略列表里看不到的父提交，免得拖出孤立线条。
    const rawParents = visibleSet
      ? commit.parents.filter((parent) => visibleSet.has(parent))
      : commit.parents;
    const parents: string[] = [];
    for (const parent of rawParents) {
      if (!parents.includes(parent)) parents.push(parent);
    }

    // 先记住还在往下穿行的其他泳道（在更新当前节点父提交之前快照一下）。
    const passingCols: number[] = [];
    for (let c = 0; c < lanes.length; c += 1) {
      if (c !== nodeCol && lanes[c] !== null) {
        passingCols.push(c);
      }
    }

    const bottomSegments: GraphEdge[] = [];
    for (const c of passingCols) {
      const lane = lanes[c];
      if (lane) {
        bottomSegments.push({ fromCol: c, toCol: c, color: lane.color });
      }
    }

    if (parents.length === 0) {
      lanes[nodeCol] = null;
    } else {
      const [firstParent, ...extraParents] = parents;
      if (firstParent) {
        const existingCol = lanes.findIndex(
          (lane, idx) => idx !== nodeCol && lane?.sha === firstParent,
        );
        if (existingCol >= 0) {
          lanes[nodeCol] = null;
          bottomSegments.push({ fromCol: nodeCol, toCol: existingCol, color: nodeColor });
        } else {
          lanes[nodeCol] = { sha: firstParent, color: nodeColor };
          bottomSegments.push({ fromCol: nodeCol, toCol: nodeCol, color: nodeColor });
        }
      }

      for (const parent of extraParents) {
        const existingCol = lanes.findIndex((lane) => lane?.sha === parent);
        if (existingCol >= 0) {
          const existingColor = lanes[existingCol]?.color ?? nodeColor;
          bottomSegments.push({ fromCol: nodeCol, toCol: existingCol, color: existingColor });
        } else {
          // 优先挑一个当前完全空闲的槽位放新支线，保持图形紧凑。
          let freeSlot = lanes.findIndex((lane, idx) => idx !== nodeCol && lane === null);
          if (freeSlot < 0) {
            freeSlot = lanes[nodeCol] === null ? nodeCol : lanes.length;
          }
          const branchColor = allocColor();
          while (lanes.length <= freeSlot) lanes.push(null);
          lanes[freeSlot] = { sha: parent, color: branchColor };
          bottomSegments.push({ fromCol: nodeCol, toCol: freeSlot, color: branchColor });
        }
      }
    }

    while (lanes.length > 0 && lanes[lanes.length - 1] === null) {
      lanes = lanes.slice(0, -1);
    }

    let maxEdgeCol = nodeCol;
    for (const edge of topSegments) {
      if (edge.fromCol > maxEdgeCol) maxEdgeCol = edge.fromCol;
      if (edge.toCol > maxEdgeCol) maxEdgeCol = edge.toCol;
    }
    for (const edge of bottomSegments) {
      if (edge.fromCol > maxEdgeCol) maxEdgeCol = edge.fromCol;
      if (edge.toCol > maxEdgeCol) maxEdgeCol = edge.toCol;
    }

    const laneCount = Math.max(1, enteringLaneCount, lanes.length, maxEdgeCol + 1);
    if (laneCount > maxLanes) maxLanes = laneCount;

    rows.push({
      sha: commit.sha,
      col: nodeCol,
      color: nodeColor,
      topSegments,
      bottomSegments,
      laneCount,
      isMerge: commit.parents.length > 1,
    });
  }

  return { rows, maxLanes };
}

export type CommitRefBadge = {
  kind: "head" | "synced" | "local" | "remote" | "tag";
  label: string;
  isHead: boolean;
  fullRef?: string;
};

const BADGE_ORDER: Record<CommitRefBadge["kind"], number> = {
  head: 0,
  synced: 1,
  local: 2,
  remote: 3,
  tag: 4,
};

/**
 * 按提交 SHA 整理分支和标签徽章；如果本地分支和同名远端分支指着同一个提交，
 * 像 JetBrains 一样合并成一个 `origin & main` 徽章，省出列表横向空间。
 */
export function buildCommitRefBadges(overview?: GitRepoOverview): Map<string, CommitRefBadge[]> {
  const map = new Map<string, CommitRefBadge[]>();
  if (!overview?.isGitRepo) return map;

  const pushBadge = (sha: string, badge: CommitRefBadge) => {
    if (!sha) return;
    const list = map.get(sha);
    if (list) list.push(badge);
    else map.set(sha, [badge]);
  };

  if (overview.detached && overview.headSha) {
    pushBadge(overview.headSha, {
      kind: "head",
      label: "HEAD",
      isHead: true,
    });
  }

  const matchedRemotes = new Set<string>();

  for (const local of overview.localBranches) {
    if (!local.sha) continue;
    const remoteMatch = overview.remoteBranches.find(
      (remote) =>
        remote.sha === local.sha &&
        !matchedRemotes.has(remote.fullRef) &&
        (local.upstream === remote.name || remote.shortName === local.name),
    );
    if (remoteMatch) {
      matchedRemotes.add(remoteMatch.fullRef);
      const remotePrefix = remoteMatch.remote || remoteMatch.name.split("/")[0] || "remote";
      pushBadge(local.sha, {
        kind: "synced",
        label: `${remotePrefix} & ${local.name}`,
        isHead: Boolean(local.current),
        fullRef: local.fullRef,
      });
    } else {
      pushBadge(local.sha, {
        kind: "local",
        label: local.name,
        isHead: Boolean(local.current),
        fullRef: local.fullRef,
      });
    }
  }

  for (const remote of overview.remoteBranches) {
    if (!remote.sha || matchedRemotes.has(remote.fullRef)) continue;
    pushBadge(remote.sha, {
      kind: "remote",
      label: remote.name,
      isHead: false,
      fullRef: remote.fullRef,
    });
  }

  for (const tag of overview.tags) {
    if (!tag.sha) continue;
    pushBadge(tag.sha, {
      kind: "tag",
      label: tag.name,
      isHead: false,
      fullRef: tag.fullRef,
    });
  }

  for (const badges of map.values()) {
    badges.sort(
      (a, b) =>
        Number(b.isHead) - Number(a.isHead) ||
        BADGE_ORDER[a.kind] - BADGE_ORDER[b.kind] ||
        a.label.localeCompare(b.label),
    );
  }

  return map;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 列表里用的紧凑提交时间：刚改的显示几分钟前，今天显示「今天 HH:mm」，跨年显示年月日。 */
export function formatCommitTime(timestampSec: number, nowMs = Date.now()): string {
  if (!timestampSec) return "";
  const date = new Date(timestampSec * 1000);
  const now = new Date(nowMs);
  const diffSec = Math.floor((nowMs - date.getTime()) / 1000);

  if (diffSec >= 0 && diffSec < 60) return t("git.time.justNow");
  if (diffSec >= 60 && diffSec < 3600) {
    return t("git.time.minutesAgo", { count: Math.floor(diffSec / 60) });
  }

  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const timePart = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  if (sameDay) return t("git.time.today", { time: timePart });

  if (date.getFullYear() === now.getFullYear()) {
    return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${timePart}`;
  }
  return `${date.getFullYear()}/${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}`;
}

/** 详情区悬浮或展示用的完整日期时间。 */
export function formatCommitDateTime(timestampSec: number): string {
  if (!timestampSec) return "";
  const date = new Date(timestampSec * 1000);
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}
