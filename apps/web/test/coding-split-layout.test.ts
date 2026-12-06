import type { AgentPresetId } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  bindDraftToSession,
  type ChatPane,
  clearPersistedSplitLayout,
  closePane,
  collapseToSinglePane,
  collectPaneIds,
  countPanes,
  createInitialWorkspace,
  deserializeSplitLayout,
  getVisibleSessionIds,
  MAX_SPLIT_PANES,
  movePane,
  openDraftInPane,
  openSessionInPane,
  readPersistedSplitLayout,
  resolveDropZone,
  SPLIT_LAYOUT_STORAGE_KEY,
  serializeSplitLayout,
  setEmptyInPane,
  setFocusedPane,
  splitPane,
  updateBranchSizes,
  writePersistedSplitLayout,
} from "../src/lib/coding/split-layout.ts";

function sessionPane(
  id: string,
  sessionId: string,
  project?: string,
  presetId?: AgentPresetId,
): ChatPane {
  return {
    id,
    content: {
      kind: "session",
      sessionId,
      cwd: project ?? "/tmp",
      ...(project ? { project } : {}),
      ...(presetId ? { presetId } : {}),
    },
  };
}

function draftPane(id: string, project: string | null, presetId: AgentPresetId = "agy"): ChatPane {
  return {
    id,
    content: {
      kind: "draft",
      key: `draft-${id}`,
      project,
      presetId,
    },
  };
}

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe("coding split-layout", () => {
  it("支持从单屏逐级拆分为左右、上下与混合嵌套最多 4 屏，第 5 屏禁止拆分", () => {
    let ws = createInitialWorkspace(sessionPane("p1", "s1", "/repo/a", "agy"));
    expect(countPanes(ws.root)).toBe(1);
    expect(ws.focusedPaneId).toBe("p1");

    // 1 -> 2：向右侧拆出 p2（horizontal）
    ws = splitPane(ws, "p1", "right", sessionPane("p2", "s2", "/repo/b", "codex"), "sp1");
    expect(countPanes(ws.root)).toBe(2);
    expect(ws.focusedPaneId).toBe("p2");
    expect(collectPaneIds(ws.root)).toEqual(["p1", "p2"]);
    expect(ws.root.type).toBe("split");
    if (ws.root.type === "split") {
      expect(ws.root.direction).toBe("horizontal");
      expect(ws.root.sizes).toEqual([50, 50]);
    }

    // 2 -> 3：把右边 p2 上下拆分为 p2 上、p3 下（左一右二嵌套）
    ws = splitPane(ws, "p2", "bottom", sessionPane("p3", "s3", "/repo/c", "claude"), "sp2");
    expect(countPanes(ws.root)).toBe(3);
    expect(ws.focusedPaneId).toBe("p3");
    expect(collectPaneIds(ws.root)).toEqual(["p1", "p2", "p3"]);

    // 3 -> 4：把左边 p1 拆成上 p4、下 p1（2×2 结构）
    ws = splitPane(ws, "p1", "top", draftPane("p4", "/repo/d"), "sp3");
    expect(countPanes(ws.root)).toBe(MAX_SPLIT_PANES);
    expect(ws.focusedPaneId).toBe("p4");
    expect(collectPaneIds(ws.root)).toEqual(["p4", "p1", "p2", "p3"]);
    expect(Array.from(getVisibleSessionIds(ws))).toEqual(["s1", "s2", "s3"]);

    // 第 5 个新会话不能再分屏，状态保持不变
    const afterFifth = splitPane(ws, "p3", "right", sessionPane("p5", "s5", "/repo/e"), "sp4");
    expect(afterFifth).toBe(ws);
    expect(countPanes(afterFifth.root)).toBe(MAX_SPLIT_PANES);
  });

  it("同一会话最多在 1 个窗格中打开：重复打开聚焦原窗格，拖去分屏改挪动原窗格", () => {
    let ws = createInitialWorkspace(sessionPane("p1", "s1", "/repo/a", "agy"));
    ws = splitPane(ws, "p1", "right", sessionPane("p2", "s2", "/repo/b", "codex"), "sp1");
    ws = setFocusedPane(ws, "p2");

    // 在 p2 里尝试打开已存在于 p1 的 s1：不替换 p2，直接更新元数据并聚焦 p1
    const reopened = openSessionInPane(ws, "p2", {
      sessionId: "s1",
      cwd: "/repo/a",
      project: "/repo/a",
      presetId: "agy",
    });
    expect(reopened.alreadyOpen).toBe(true);
    expect(reopened.targetPaneId).toBe("p1");
    expect(reopened.state.focusedPaneId).toBe("p1");
    expect(reopened.state.panes.p2?.content).toMatchObject({ kind: "session", sessionId: "s2" });

    // 把已在 p1 开着的 s1 作为新分屏拖到 p2 下方：将 p1 挪到 p2 下方而不是创建两份 s1
    const splitExisting = splitPane(
      reopened.state,
      "p2",
      "bottom",
      sessionPane("p-dup", "s1", "/repo/a", "agy"),
      "sp-move",
    );
    expect(countPanes(splitExisting.root)).toBe(2);
    expect(collectPaneIds(splitExisting.root)).toEqual(["p2", "p1"]);
    expect(splitExisting.focusedPaneId).toBe("p1");
    expect(splitExisting.panes["p-dup"]).toBeUndefined();
  });

  it("关闭窗格时自动折叠父节点回收空间并转移焦点，单屏不可关闭", () => {
    let ws = createInitialWorkspace(sessionPane("p1", "s1"));
    // 单屏不可关闭
    expect(closePane(ws, "p1")).toBe(ws);

    ws = splitPane(ws, "p1", "right", sessionPane("p2", "s2"), "sp1");
    ws = splitPane(ws, "p2", "bottom", sessionPane("p3", "s3"), "sp2");
    expect(ws.focusedPaneId).toBe("p3");

    // 关闭处于底部的焦点窗格 p3：父节点 sp2 折叠回 p2，焦点转到相邻窗格 p2
    const afterCloseP3 = closePane(ws, "p3");
    expect(countPanes(afterCloseP3.root)).toBe(2);
    expect(afterCloseP3.panes.p3).toBeUndefined();
    expect(afterCloseP3.focusedPaneId).toBe("p2");
    expect(collectPaneIds(afterCloseP3.root)).toEqual(["p1", "p2"]);

    // 再关闭 p1（非焦点或焦点），剩余单屏叶子
    const afterCloseP1 = closePane(afterCloseP3, "p1");
    expect(countPanes(afterCloseP1.root)).toBe(1);
    expect(afterCloseP1.root).toEqual({ type: "leaf", paneId: "p2" });
    expect(afterCloseP1.focusedPaneId).toBe("p2");

    // 合并为单屏保留指定或当前焦点窗格
    const single = collapseToSinglePane(ws, "p1");
    expect(countPanes(single.root)).toBe(1);
    expect(single.focusedPaneId).toBe("p1");
    expect(Object.keys(single.panes)).toEqual(["p1"]);
  });

  it("支持拖动窗格互换位置、改变分屏方向，且满 4 屏时也能自由重排", () => {
    // 2 屏左右 -> 拖到下方变成上下分屏
    let ws = createInitialWorkspace(sessionPane("p1", "s1"));
    ws = splitPane(ws, "p1", "right", sessionPane("p2", "s2"), "sp1");
    ws = updateBranchSizes(ws, "sp1", [30, 70]);

    // 拖到中心：互换位置并保留 30/70 比例
    const swapped = movePane(ws, "p1", "p2", "center", "sp-unused");
    expect(collectPaneIds(swapped.root)).toEqual(["p2", "p1"]);
    expect(swapped.focusedPaneId).toBe("p1");
    if (swapped.root.type === "split") {
      expect(swapped.root.direction).toBe("horizontal");
      expect(swapped.root.sizes).toEqual([30, 70]);
    }

    // 拖到下方：左右改上下
    const vertical = movePane(swapped, "p1", "p2", "bottom", "sp-vert");
    expect(collectPaneIds(vertical.root)).toEqual(["p2", "p1"]);
    if (vertical.root.type === "split") {
      expect(vertical.root.direction).toBe("vertical");
      expect(vertical.root.sizes).toEqual([50, 50]);
    }

    // 拖到自身：仅聚焦无副作用
    const selfMoved = movePane(vertical, "p2", "p2", "left", "sp-nope");
    expect(selfMoved.root).toBe(vertical.root);
    expect(selfMoved.focusedPaneId).toBe("p2");

    // 满 4 屏时依然能把 p1 挪到 p4 右侧
    let four = createInitialWorkspace(sessionPane("p1", "s1"));
    four = splitPane(four, "p1", "right", sessionPane("p2", "s2"), "sp1");
    four = splitPane(four, "p1", "bottom", sessionPane("p3", "s3"), "sp2");
    four = splitPane(four, "p2", "bottom", sessionPane("p4", "s4"), "sp3");
    expect(countPanes(four.root)).toBe(4);
    const reordered = movePane(four, "p1", "p4", "right", "sp4");
    expect(countPanes(reordered.root)).toBe(4);
    expect(collectPaneIds(reordered.root)).toEqual(["p3", "p2", "p4", "p1"]);
    expect(reordered.focusedPaneId).toBe("p1");
  });

  it("支持草稿打开、转绑正式会话、置空以及分屏比例归一化", () => {
    let ws = createInitialWorkspace(draftPane("p1", "/repo/a", "agy"));
    ws = bindDraftToSession(
      ws,
      "p1",
      { sessionId: "s1", cwd: "/repo/a", project: "/repo/a", presetId: "agy" },
      "draft-p1",
    );
    expect(ws.panes.p1?.boundDraft).toEqual({ key: "draft-p1", sessionId: "s1" });

    ws = openDraftInPane(ws, "p1", {
      key: "draft-2",
      project: "/repo/b",
      presetId: "codex",
    });
    expect(ws.panes.p1?.boundDraft).toBeUndefined();
    expect(ws.panes.p1?.content).toMatchObject({ kind: "draft", project: "/repo/b" });

    ws = setEmptyInPane(ws, "p1");
    expect(ws.panes.p1?.content).toEqual({ kind: "empty" });

    let split = createInitialWorkspace(sessionPane("p1", "s1"));
    split = splitPane(split, "p1", "right", sessionPane("p2", "s2"), "sp1");
    const resized = updateBranchSizes(split, "sp1", [33.33, 66.67]);
    if (resized.root.type === "split") {
      expect(resized.root.sizes).toEqual([33.3, 66.7]);
    }
    // 非法比例忽略
    expect(updateBranchSizes(resized, "sp1", [0, 100])).toBe(resized);
    expect(updateBranchSizes(resized, "sp1", [Number.NaN, 50])).toBe(resized);
  });

  it("准确判定拖拽落点区域（四边、中心以及达上限强制中心）", () => {
    expect(resolveDropZone({ relX: 0.5, relY: 0.5, canSplit: true })).toBe("center");
    expect(resolveDropZone({ relX: 0.36, relY: 0.64, canSplit: true })).toBe("center");
    expect(resolveDropZone({ relX: 0.5, relY: 0.1, canSplit: true })).toBe("top");
    expect(resolveDropZone({ relX: 0.5, relY: 0.9, canSplit: true })).toBe("bottom");
    expect(resolveDropZone({ relX: 0.1, relY: 0.5, canSplit: true })).toBe("left");
    expect(resolveDropZone({ relX: 0.9, relY: 0.5, canSplit: true })).toBe("right");
    // 越界坐标夹紧到边缘
    expect(resolveDropZone({ relX: -0.2, relY: 0.5, canSplit: true })).toBe("left");
    // 不能分屏时无论停在边缘还是中心都回落 center
    expect(resolveDropZone({ relX: 0.05, relY: 0.5, canSplit: false })).toBe("center");
  });

  it("支持序列化往返、裁剪失效 preset、去重 sessionId 与损坏数据容错", () => {
    let ws = createInitialWorkspace(sessionPane("p1", "s1", "/repo/a", "agy"));
    ws = splitPane(ws, "p1", "right", sessionPane("p2", "s2", "/repo/b", "codex"), "sp1");
    ws = splitPane(ws, "p2", "bottom", draftPane("p3", null, "claude"), "sp2");
    ws = updateBranchSizes(ws, "sp1", [40, 60]);

    const storage = createMemoryStorage();
    writePersistedSplitLayout(ws, storage);
    expect(storage.getItem(SPLIT_LAYOUT_STORAGE_KEY)).toBeTruthy();

    const parsed = readPersistedSplitLayout(storage);
    const restored = deserializeSplitLayout(parsed, {
      validPresetIds: new Set<AgentPresetId>(["agy", "codex", "claude"]),
      defaultPresetId: "agy",
      resolveDraftPresetId: () => "agy",
      createDraftKey: () => "draft-fallback",
      createSplitId: () => "split-fallback",
    });
    expect(restored).not.toBeNull();
    if (!restored) throw new Error("expected restored layout");
    expect(collectPaneIds(restored.root)).toEqual(["p1", "p2", "p3"]);
    expect(restored.focusedPaneId).toBe("p3");
    if (restored.root.type === "split") {
      expect(restored.root.sizes).toEqual([40, 60]);
    }

    // 禁用 codex 后反序列化：p2 被裁剪，父节点 sp2 自动折叠为 p3，且聚焦重新兜底
    const filtered = deserializeSplitLayout(serializeSplitLayout(ws), {
      validPresetIds: new Set<AgentPresetId>(["agy", "claude"]),
      defaultPresetId: "agy",
      resolveDraftPresetId: () => "agy",
      createDraftKey: () => "draft-fallback",
    });
    expect(filtered).not.toBeNull();
    if (!filtered) throw new Error("expected filtered layout");
    expect(collectPaneIds(filtered.root)).toEqual(["p1", "p3"]);
    expect(filtered.panes.p2).toBeUndefined();

    // 重复 sessionId 会自动去重只保留第一个
    const dupRaw = {
      version: 1,
      focusedPaneId: "p2",
      root: {
        type: "split",
        id: "sp1",
        direction: "horizontal",
        sizes: [50, 50],
        children: [
          { type: "leaf", paneId: "p1" },
          { type: "leaf", paneId: "p2" },
        ],
      },
      panes: {
        p1: { id: "p1", content: { kind: "session", sessionId: "same", cwd: "/a" } },
        p2: { id: "p2", content: { kind: "session", sessionId: "same", cwd: "/a" } },
      },
    };
    const deduped = deserializeSplitLayout(dupRaw, {
      validPresetIds: new Set<AgentPresetId>(["agy"]),
      defaultPresetId: "agy",
      resolveDraftPresetId: () => "agy",
      createDraftKey: () => "draft-fallback",
    });
    expect(deduped).not.toBeNull();
    if (!deduped) throw new Error("expected deduped layout");
    expect(collectPaneIds(deduped.root)).toEqual(["p1"]);
    expect(deduped.focusedPaneId).toBe("p1");

    // 损坏数据返回 null
    expect(
      deserializeSplitLayout(
        { version: 2 },
        {
          validPresetIds: new Set<AgentPresetId>(["agy"]),
          defaultPresetId: "agy",
          resolveDraftPresetId: () => "agy",
          createDraftKey: () => "draft-fallback",
        },
      ),
    ).toBeNull();

    clearPersistedSplitLayout(storage);
    expect(readPersistedSplitLayout(storage)).toBeUndefined();
  });
});
