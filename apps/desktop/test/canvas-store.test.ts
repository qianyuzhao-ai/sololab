import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CanvasStore } from "../src/main/canvas-store.ts";
import type { CanvasEvent } from "../src/shared/canvas.ts";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function createTempStore(): CanvasStore {
  const dir = mkdtempSync(join(tmpdir(), "sololab-canvas-store-"));
  const store = new CanvasStore(dir);
  cleanups.push(() => store.close());
  return store;
}

describe("CanvasStore", () => {
  it("支持创建、读取、列表、保存、重命名和删除画布，并统计非删除元素数", () => {
    const store = createTempStore();
    const events: CanvasEvent[] = [];
    const off = store.subscribe((event) => events.push(event));
    cleanups.push(off);

    const created = store.create(
      {
        title: "系统架构",
        elements: [
          { id: "a", type: "rectangle" },
          { id: "b", type: "text", isDeleted: true },
        ],
        appState: { viewBackgroundColor: "#ffffff" },
      },
      "user",
    );

    expect(created.title).toBe("系统架构");
    expect(created.elementCount).toBe(1);
    expect(store.list()).toHaveLength(1);
    expect(store.read(created.id)?.elements).toHaveLength(2);

    const saved = store.save(
      created.id,
      {
        elements: [
          { id: "a", type: "rectangle" },
          { id: "c", type: "ellipse" },
        ],
      },
      "mcp",
    );
    expect(saved.elementCount).toBe(2);

    const renamed = store.rename(created.id, "新架构图", "user");
    expect(renamed.title).toBe("新架构图");
    expect(store.read(created.id)?.title).toBe("新架构图");

    expect(events).toContainEqual({ kind: "changed", id: created.id, source: "mcp" });
    expect(events).toContainEqual({ kind: "listChanged" });

    store.remove(created.id);
    expect(store.list()).toHaveLength(0);
    expect(store.read(created.id)).toBeNull();
  });
});
