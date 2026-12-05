import { existsSync, mkdtempSync, readdirSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { NotesStore } from "../src/main/notes-store.ts";
import type { PagesEvent, PageTreeNode } from "../src/shared/notes.ts";

const stores: NotesStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

/** 时间每调一次往后走一秒，测试里的先后顺序就是确定的。 */
function makeStore(dir = mkdtempSync(join(tmpdir(), "sololab-notes-store-"))) {
  let tick = Date.parse("2026-11-15T00:00:00.000Z");
  const clock = {
    advanceDays(days: number) {
      tick += days * 24 * 60 * 60 * 1000;
    },
  };
  const store = new NotesStore(dir, {
    now: () => {
      tick += 1000;
      return new Date(tick);
    },
  });
  stores.push(store);
  return { dir, store, clock };
}

const paragraph = (text: string) => ({ type: "paragraph", content: text });
const linkTo = (id: string) => ({
  type: "paragraph",
  content: [
    { type: "text", text: "见 ", styles: {} },
    { type: "noteLink", props: { id } },
  ],
});
/** 把树写成好读的样子：每一层缩进两格。 */
function outline(nodes: PageTreeNode[], depth = 0): string[] {
  return nodes.flatMap((node) => [
    `${"  ".repeat(depth)}${node.title}`,
    ...outline(node.children, depth + 1),
  ]);
}

describe("NotesStore", () => {
  it("旧数据库自动补上图标列，原来的正文和层级保留，重复打开安全", () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-icon-migration-"));
    const db = new DatabaseSync(join(dir, "notes.db"));
    db.exec(`CREATE TABLE pages (
      id TEXT PRIMARY KEY, parent_id TEXT, position INTEGER NOT NULL, title TEXT NOT NULL,
      blocks TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      deleted_at TEXT, trash_root INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO pages VALUES ('old', NULL, 0, '旧笔记', '[]', '', '2026-01-01', '2026-01-01', NULL, 0);`);
    db.close();
    const { store } = makeStore(dir);
    expect(store.read("old")).toMatchObject({
      title: "旧笔记",
      icon: null,
      blocks: [],
      parentId: null,
    });
    store.setIcon("old", "📚");
    const { store: reopened } = makeStore(dir);
    expect(reopened.read("old").icon).toBe("📚");
  });

  it("新页默认无图标；添加、替换、移除持久化，正文保存和废纸篓恢复不丢图标", () => {
    const { store } = makeStore();
    const page = store.create({ title: "页面", blocks: [paragraph("正文")] });
    const target = store.create();
    expect(page.icon).toBeNull();
    const events: PagesEvent[] = [];
    store.subscribe((event) => events.push(event));
    expect(store.setIcon(page.id, "👩🏽‍💻").icon).toBe("👩🏽‍💻");
    expect(events).toEqual([{ kind: "tree" }]);
    store.rename(page.id, "新标题");
    store.save(page.id, [linkTo(target.id)]);
    expect(store.tree()[0]?.icon).toBe("👩🏽‍💻");
    expect(store.tree()[0]?.updatedAt).toBe(store.read(page.id).updatedAt);
    expect(store.search("新标题")[0]?.icon).toBe("👩🏽‍💻");
    expect(store.backlinks(target.id)[0]?.icon).toBe("👩🏽‍💻");
    store.remove(page.id);
    expect(store.trash()[0]?.icon).toBe("👩🏽‍💻");
    expect(() => store.setIcon(page.id, "📚")).toThrow("找不到页面");
    expect(store.restore(page.id).icon).toBe("👩🏽‍💻");
    expect(store.setIcon(page.id, "🇨🇳").icon).toBe("🇨🇳");
    expect(store.setIcon(page.id, null).icon).toBeNull();
    expect(store.read(page.id).blocks).toEqual([linkTo(target.id)]);
    for (const invalid of ["", "abc", "📚📚", "<script>", 12, undefined]) {
      expect(() => store.setIcon(page.id, invalid)).toThrow("请选择一个 Emoji");
    }
  });
  it("新建的页面能读回来，关掉再开还在", () => {
    const { dir, store } = makeStore();
    const created = store.create({ title: "周会记录", blocks: [paragraph("第一段")] });
    expect(created).toMatchObject({ title: "周会记录", parentId: null });
    expect(created.blocks).toEqual([paragraph("第一段")]);
    expect(store.read(created.id)).toEqual(created);

    store.close();
    stores.length = 0;
    const { store: reopened } = makeStore(dir);
    expect(reopened.read(created.id)).toEqual(created);
  });

  it("标题可以重名、可以是空的、可以带斜杠", () => {
    const { store } = makeStore();
    const first = store.create();
    const second = store.create();
    expect([first.title, second.title]).toEqual(["", ""]);
    expect(first.id).not.toBe(second.id);
    expect(store.rename(first.id, "2026/11 计划").title).toBe("2026/11 计划");
    expect(store.rename(second.id, "2026/11 计划").title).toBe("2026/11 计划");
  });

  it("保存正文：内容换掉，创建时间不变，修改时间更新", () => {
    const { store } = makeStore();
    const created = store.create({ title: "想法", blocks: [paragraph("旧的")] });
    const saved = store.save(created.id, [paragraph("新的")]);
    expect(saved.blocks).toEqual([paragraph("新的")]);
    expect(saved.createdAt).toBe(created.createdAt);
    expect(saved.updatedAt > created.updatedAt).toBe(true);
  });

  it("页面里能再建页面，树按层级和新建的先后排", () => {
    const { store } = makeStore();
    const project = store.create({ title: "项目" });
    const sololab = store.create({ title: "SoloLab", parentId: project.id });
    store.create({ title: "周会", parentId: sololab.id });
    store.create({ title: "读书", parentId: project.id });
    store.create({ title: "收件箱" });
    expect(sololab.parentId).toBe(project.id);
    expect(outline(store.tree())).toEqual(["项目", "  SoloLab", "    周会", "  读书", "收件箱"]);
  });

  it("不能在不存在的、已经删掉的页面下面新建", () => {
    const { store } = makeStore();
    const page = store.create({ title: "甲" });
    store.remove(page.id);
    expect(() => store.create({ parentId: page.id })).toThrow(/找不到页面/);
    expect(() => store.create({ parentId: "没有这个" })).toThrow(/找不到页面/);
  });

  describe("挪动和排序", () => {
    it("在同一层里换位置", () => {
      const { store } = makeStore();
      const [a, , c] = ["甲", "乙", "丙"].map((title) => store.create({ title }));
      store.move(c?.id ?? "", null, 0);
      expect(outline(store.tree())).toEqual(["丙", "甲", "乙"]);
      store.move(a?.id ?? "", null);
      expect(outline(store.tree())).toEqual(["丙", "乙", "甲"]);
      store.move(a?.id ?? "", null, 1);
      expect(outline(store.tree())).toEqual(["丙", "甲", "乙"]);
    });

    it("挪到另一页下面，下面的页面跟着走；位置超出范围就排最后", () => {
      const { store } = makeStore();
      const a = store.create({ title: "甲" });
      store.create({ title: "甲的子页面", parentId: a.id });
      const b = store.create({ title: "乙" });
      store.create({ title: "乙的子页面", parentId: b.id });

      store.move(a.id, b.id, 99);
      expect(outline(store.tree())).toEqual(["乙", "  乙的子页面", "  甲", "    甲的子页面"]);
      expect(store.read(a.id).parentId).toBe(b.id);

      store.move(a.id, null, 0);
      expect(outline(store.tree())).toEqual(["甲", "  甲的子页面", "乙", "  乙的子页面"]);
    });

    it("不能挪进自己或者自己下面，也不能挪到不存在的页面下面", () => {
      const { store } = makeStore();
      const a = store.create({ title: "甲" });
      const child = store.create({ title: "子", parentId: a.id });
      expect(() => store.move(a.id, a.id)).toThrow(/自己下面/);
      expect(() => store.move(a.id, child.id)).toThrow(/自己下面/);
      expect(() => store.move(a.id, "没有这个")).toThrow(/找不到页面/);
      expect(outline(store.tree())).toEqual(["甲", "  子"]);
    });
  });

  describe("废纸篓", () => {
    it("删一页连下面的一起进废纸篓，废纸篓里只列被直接删的那一页", () => {
      const { store } = makeStore();
      const a = store.create({ title: "甲" });
      const child = store.create({ title: "子", parentId: a.id });
      store.create({ title: "乙" });

      store.remove(a.id);
      expect(outline(store.tree())).toEqual(["乙"]);
      expect(store.trash().map((page) => page.title)).toEqual(["甲"]);
      expect(() => store.read(a.id)).toThrow(/找不到页面/);
      expect(() => store.read(child.id)).toThrow(/找不到页面/);
      expect(() => store.save(child.id, [])).toThrow(/找不到页面/);
    });

    it("恢复：连跟着一起删的子页面回来，更早单独删掉的不回来", () => {
      const { store } = makeStore();
      const a = store.create({ title: "甲" });
      const early = store.create({ title: "早删的", parentId: a.id });
      store.create({ title: "早删的子页面", parentId: early.id });
      const kept = store.create({ title: "留着的", parentId: a.id });
      store.create({ title: "孙", parentId: kept.id });

      store.remove(early.id);
      store.remove(a.id);
      expect(store.trash().map((page) => page.title)).toEqual(["甲", "早删的"]);

      store.restore(a.id);
      expect(outline(store.tree())).toEqual(["甲", "  留着的", "    孙"]);
      expect(store.trash().map((page) => page.title)).toEqual(["早删的"]);

      store.restore(early.id);
      expect(outline(store.tree())).toEqual([
        "甲",
        "  留着的",
        "    孙",
        "  早删的",
        "    早删的子页面",
      ]);
      expect(store.trash()).toEqual([]);
    });

    it("上级页面也在废纸篓里时，恢复到最外层", () => {
      const { store } = makeStore();
      const a = store.create({ title: "甲" });
      const child = store.create({ title: "子", parentId: a.id });
      store.remove(child.id);
      store.remove(a.id);

      expect(store.restore(child.id).parentId).toBeNull();
      expect(outline(store.tree())).toEqual(["子"]);
      // 甲再恢复时，子已经不在它下面了。
      store.restore(a.id);
      expect(outline(store.tree())).toEqual(["子", "甲"]);
    });

    it("彻底删除：页面、下面的页面、它们的附件都没了，别的页面不受影响", async () => {
      const { dir, store } = makeStore();
      const a = store.create({ title: "甲" });
      const child = store.create({ title: "子", parentId: a.id });
      const other = store.create({ title: "乙" });
      await store.saveAsset(a.id, "图.png", new Uint8Array([1]));
      await store.saveAsset(child.id, "图.png", new Uint8Array([2]));
      await store.saveAsset(other.id, "图.png", new Uint8Array([3]));

      await expect(store.purge(a.id)).rejects.toThrow(/废纸篓里没有/);
      store.remove(a.id);
      await store.purge(a.id);

      expect(store.trash()).toEqual([]);
      expect(() => store.restore(a.id)).toThrow(/废纸篓里没有/);
      expect(readdirSync(join(dir, "assets"))).toEqual([other.id]);
      expect(outline(store.tree())).toEqual(["乙"]);
    });

    it("进废纸篓满 30 天的自动清掉，没满的留着", async () => {
      const { store, clock } = makeStore();
      const old = store.create({ title: "旧的" });
      const recent = store.create({ title: "新的" });
      store.remove(old.id);
      clock.advanceDays(20);
      store.remove(recent.id);
      clock.advanceDays(11);

      expect(await store.purgeExpired()).toBe(1);
      expect(store.trash().map((page) => page.title)).toEqual(["新的"]);
    });
  });

  describe("链接和搜索", () => {
    it("能查到哪些页面链到了这一页；链接删了、来源进了废纸篓就不算", () => {
      const { store } = makeStore();
      const target = store.create({ title: "目标" });
      const a = store.create({ title: "甲", blocks: [linkTo(target.id), linkTo(target.id)] });
      const b = store.create({
        title: "乙",
        blocks: [{ type: "bulletListItem", content: "外层", children: [linkTo(target.id)] }],
      });
      store.save(target.id, [linkTo(target.id)]);
      expect(store.backlinks(target.id).map((page) => page.title)).toEqual(["乙", "甲"]);

      store.save(a.id, [paragraph("链接删掉了")]);
      store.remove(b.id);
      expect(store.backlinks(target.id)).toEqual([]);
      store.restore(b.id);
      expect(store.backlinks(target.id)).toEqual([{ id: b.id, title: "乙", icon: null }]);
    });

    it("按标题和正文搜，标题里有的排前面，废纸篓里的搜不到", () => {
      const { store } = makeStore();
      store.create({ title: "别的", blocks: [paragraph("这里提到了 SoloLab 的计划")] });
      store.create({ title: "SoloLab 周会", blocks: [paragraph("讨论进度")] });
      const gone = store.create({ title: "SoloLab 旧稿" });
      store.remove(gone.id);

      const hits = store.search("sololab");
      expect(hits.map((hit) => hit.title)).toEqual(["SoloLab 周会", "别的"]);
      expect(hits[1]?.snippet).toContain("SoloLab 的计划");
      expect(store.search("sololab 进度").map((hit) => hit.title)).toEqual(["SoloLab 周会"]);
      expect(store.search("  ")).toEqual([]);
    });
  });

  describe("附件", () => {
    it("存进这一页的文件夹，重名自动加序号", async () => {
      const { dir, store } = makeStore();
      const page = store.create({ title: "想法" });
      const first = await store.saveAsset(page.id, "截图.png", new Uint8Array([1, 2, 3]));
      const second = await store.saveAsset(page.id, "截图.png", new Uint8Array([4]));
      expect([first, second]).toEqual(["截图.png", "截图 2.png"]);
      expect(existsSync(join(dir, "assets", page.id, "截图.png"))).toBe(true);
      expect([...(await store.readAsset(page.id, "截图 2.png"))]).toEqual([4]);
      await expect(store.readAsset(page.id, "没有.png")).rejects.toThrow(/找不到附件/);
      await expect(store.saveAsset(page.id, "../跳出去.png", new Uint8Array())).rejects.toThrow(
        /名字不能用/,
      );
    });

    it("没人引用、又放了一阵子的附件会被清掉；还在用的、刚贴的留着", async () => {
      const { dir, store } = makeStore();
      const page = store.create({ title: "想法" });
      for (const name of ["在用.png", "没用了.png", "刚贴的.png"]) {
        await store.saveAsset(page.id, name, new Uint8Array([1]));
      }
      store.save(page.id, [{ type: "image", props: { url: "asset:%E5%9C%A8%E7%94%A8.png" } }]);
      const longAgo = new Date("2026-01-01T00:00:00Z");
      for (const name of ["在用.png", "没用了.png"]) {
        utimesSync(join(dir, "assets", page.id, name), longAgo, longAgo);
      }
      const future = new Date("2027-01-01T00:00:00Z");
      utimesSync(join(dir, "assets", page.id, "刚贴的.png"), future, future);

      expect(await store.cleanAssets(page.id)).toBe(1);
      expect(readdirSync(join(dir, "assets", page.id)).sort()).toEqual(["刚贴的.png", "在用.png"]);
    });
  });

  it("变化会通知订阅的人；agent 的修改带着具体改了什么", () => {
    const { store } = makeStore();
    const events: PagesEvent[] = [];
    const off = store.subscribe((event) => events.push(event));
    const page = store.create({ title: "想法", blocks: [{ id: "a", ...paragraph("旧的") }] });
    store.save(page.id, [{ id: "a", ...paragraph("人改的") }]);
    const ops = [{ type: "remove" as const, id: "a" }];
    const edited = store.edit(page.id, (blocks) => {
      expect(blocks).toEqual([{ id: "a", ...paragraph("人改的") }]);
      return { blocks: [], ops };
    });
    store.rename(page.id, "新标题");
    store.remove(page.id);
    off();
    store.restore(page.id);

    expect(edited.blocks).toEqual([]);
    expect(events).toEqual([
      { kind: "tree" },
      { kind: "page", id: page.id },
      { kind: "page", id: page.id, ops },
      { kind: "tree" },
      { kind: "tree" },
    ]);
  });
});
