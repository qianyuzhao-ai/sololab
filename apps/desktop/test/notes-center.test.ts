import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NotesCenter, NotesError } from "../src/main/notes-center.ts";
import type { NotesEvent } from "../src/shared/notes.ts";

function makeCenter() {
  const root = mkdtempSync(join(tmpdir(), "sololab-notes-"));
  return { root, center: new NotesCenter(root) };
}

const paragraph = (text: string) => ({ type: "paragraph", content: text });

describe("NotesCenter", () => {
  it("新建的笔记存成一个 .note.json，读回来内容一样", async () => {
    const { root, center } = makeCenter();
    const created = await center.create({
      folder: "00-Inbox",
      title: "周会记录",
      blocks: [paragraph("第一段")],
    });

    expect(created.path).toBe("00-Inbox/周会记录");
    expect(created.title).toBe("周会记录");
    expect(existsSync(join(root, "00-Inbox", "周会记录.note.json"))).toBe(true);

    const read = await center.read("00-Inbox/周会记录");
    expect(read).toEqual(created);
    expect(read.blocks).toEqual([paragraph("第一段")]);
  });

  it("标题重了自动加序号", async () => {
    const { center } = makeCenter();
    const titles = [];
    for (let i = 0; i < 3; i++) titles.push((await center.create()).title);
    expect(titles).toEqual(["未命名", "未命名 2", "未命名 3"]);
  });

  it("保存只换正文和修改时间，id 和创建时间不变", async () => {
    const { center } = makeCenter();
    const created = await center.create({ title: "想法" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const saved = await center.save("想法", [paragraph("改过了")]);

    expect(saved.id).toBe(created.id);
    expect(saved.createdAt).toBe(created.createdAt);
    expect(saved.updatedAt > created.updatedAt).toBe(true);
    expect((await center.read("想法")).blocks).toEqual([paragraph("改过了")]);
  });

  it("保存不会留下临时文件", async () => {
    const { root, center } = makeCenter();
    await center.create({ title: "想法" });
    await Promise.all([1, 2, 3].map((n) => center.save("想法", [paragraph(`第 ${n} 次`)])));
    expect(readdirSync(root)).toEqual(["想法.note.json"]);
    expect((await center.read("想法")).blocks).toEqual([paragraph("第 3 次")]);
  });

  it("改名和移动：id 不变，附件还读得到", async () => {
    const { root, center } = makeCenter();
    const created = await center.create({ folder: "a", title: "旧名" });
    await center.saveAsset("a/旧名", "图.png", new Uint8Array([7]));

    const renamed = await center.rename("a/旧名", "新名");
    expect(renamed).toBe("a/新名");
    const moved = await center.move(renamed, "b/c");
    expect(moved).toBe("b/c/新名");

    expect((await center.read(moved)).id).toBe(created.id);
    expect([...(await center.readAsset(moved, "图.png"))]).toEqual([7]);
    expect(existsSync(join(root, "a", "旧名.note.json"))).toBe(false);
  });

  it("改名撞上已有的笔记会报错，两篇都不动", async () => {
    const { center } = makeCenter();
    await center.create({ title: "甲", blocks: [paragraph("甲的内容")] });
    await center.create({ title: "乙", blocks: [paragraph("乙的内容")] });

    await expect(center.rename("甲", "乙")).rejects.toMatchObject({ code: "exists" });
    expect((await center.read("甲")).blocks).toEqual([paragraph("甲的内容")]);
    expect((await center.read("乙")).blocks).toEqual([paragraph("乙的内容")]);
  });

  it("只改大小写也能改名", async () => {
    const { center } = makeCenter();
    await center.create({ title: "readme" });
    expect(await center.rename("readme", "README")).toBe("README");
    expect((await center.tree()).map((node) => node.kind === "note" && node.title)).toEqual([
      "README",
    ]);
  });

  it("删除笔记连附件一起删", async () => {
    const { root, center } = makeCenter();
    const note = await center.create({ title: "想法" });
    await center.saveAsset("想法", "图.png", new Uint8Array([7]));
    expect(existsSync(join(root, "_assets", note.id, "图.png"))).toBe(true);

    await center.remove("想法");
    expect(readdirSync(root)).toEqual(["_assets"]);
    expect(readdirSync(join(root, "_assets"))).toEqual([]);
    await expect(center.read("想法")).rejects.toMatchObject({ code: "not-found" });
  });

  it("删除走传进来的 trash，主进程可以换成废纸篓", async () => {
    const root = mkdtempSync(join(tmpdir(), "sololab-notes-"));
    const trashed: string[] = [];
    const center = new NotesCenter(root, { trash: async (path) => void trashed.push(path) });
    await center.create({ title: "想法" });
    await center.remove("想法");
    expect(trashed).toEqual([join(root, "想法.note.json")]);
  });

  it("树：文件夹在前，按名字排，杂文件不出现", async () => {
    const { root, center } = makeCenter();
    await center.create({ folder: "10-项目", title: "b" });
    await center.create({ folder: "2-收件箱", title: "a" });
    await center.create({ title: "根上的笔记" });
    await center.createFolder("空文件夹");
    await center.saveAsset("根上的笔记", "图.png", new Uint8Array([7]));
    writeFileSync(join(root, ".DS_Store"), "");
    writeFileSync(join(root, "别的文件.md"), "");

    expect(await center.tree()).toEqual([
      {
        kind: "folder",
        name: "2-收件箱",
        path: "2-收件箱",
        children: [{ kind: "note", title: "a", path: "2-收件箱/a" }],
      },
      {
        kind: "folder",
        name: "10-项目",
        path: "10-项目",
        children: [{ kind: "note", title: "b", path: "10-项目/b" }],
      },
      { kind: "folder", name: "空文件夹", path: "空文件夹", children: [] },
      { kind: "note", title: "根上的笔记", path: "根上的笔记" },
    ]);
  });

  it("文件夹能改名、移动、删除，里面的笔记跟着走", async () => {
    const { root, center } = makeCenter();
    await center.create({ folder: "a", title: "笔记" });
    await center.createFolder("b");

    expect(await center.renameFolder("a", "a2")).toBe("a2");
    expect(await center.moveFolder("a2", "b")).toBe("b/a2");
    expect((await center.read("b/a2/笔记")).title).toBe("笔记");

    await expect(center.moveFolder("b", "b/a2")).rejects.toMatchObject({ code: "invalid-name" });
    await expect(center.createFolder("b")).rejects.toMatchObject({ code: "exists" });

    await center.saveAsset("b/a2/笔记", "图.png", new Uint8Array([7]));
    await center.removeFolder("b");
    expect(await center.tree()).toEqual([]);
    // 文件夹里那篇笔记的附件也跟着删了。
    expect(readdirSync(join(root, "_assets"))).toEqual([]);
  });

  it("出不了笔记库：带 .. 或斜杠的名字都拒绝", async () => {
    const { center } = makeCenter();
    await center.create({ title: "想法" });
    for (const bad of ["..", "../外面", "a/../../外面", ".隐藏", "x.note.json", "_assets"]) {
      await expect(center.create({ folder: bad })).rejects.toBeInstanceOf(NotesError);
    }
    await expect(center.create({ title: "a/b" })).rejects.toMatchObject({ code: "invalid-name" });
    await expect(center.rename("想法", "../逃")).rejects.toMatchObject({ code: "invalid-name" });
    await expect(center.read("../想法")).rejects.toMatchObject({ code: "invalid-name" });
  });

  it("文件坏了报 corrupt，不当成空笔记", async () => {
    const { root, center } = makeCenter();
    writeFileSync(join(root, "坏的.note.json"), "{ 不是 JSON");
    writeFileSync(join(root, "缺字段.note.json"), JSON.stringify({ id: "x" }));
    await expect(center.read("坏的")).rejects.toMatchObject({ code: "corrupt" });
    await expect(center.read("缺字段")).rejects.toMatchObject({ code: "corrupt" });
    await expect(center.save("坏的", [])).rejects.toMatchObject({ code: "corrupt" });
    expect(readFileSync(join(root, "坏的.note.json"), "utf8")).toBe("{ 不是 JSON");
  });

  it("有变化会通知：结构变了发 tree，内容变了发 note", async () => {
    const { center } = makeCenter();
    const events: NotesEvent[] = [];
    const unsubscribe = center.subscribe((event) => events.push(event));

    await center.create({ title: "想法" });
    await center.save("想法", []);
    await center.rename("想法", "新想法");
    unsubscribe();
    await center.remove("新想法");

    expect(events).toEqual([
      { kind: "tree" },
      { kind: "note", path: "想法" },
      { kind: "tree", moved: { from: "想法", to: "新想法", folder: false } },
    ]);
  });

  it("附件存在 _assets/笔记id/ 里，重名加序号，能读回来", async () => {
    const { root, center } = makeCenter();
    const note = await center.create({ folder: "a", title: "想法" });

    const first = await center.saveAsset("a/想法", "截图.png", new Uint8Array([1, 2, 3]));
    const second = await center.saveAsset("a/想法", "截图.png", new Uint8Array([4]));

    expect([first, second]).toEqual(["截图.png", "截图 2.png"]);
    expect(existsSync(join(root, "_assets", note.id, "截图.png"))).toBe(true);
    // 笔记旁边不多出东西。
    expect(readdirSync(join(root, "a"))).toEqual(["想法.note.json"]);
    expect([...(await center.readAsset("a/想法", "截图.png"))]).toEqual([1, 2, 3]);
    expect([...(await center.readAsset("a/想法", "截图 2.png"))]).toEqual([4]);
  });

  it("附件：笔记不存在、名字想跳出去、读不存在的，都报错", async () => {
    const { center } = makeCenter();
    await center.create({ title: "想法" });
    const bytes = new Uint8Array([1]);
    await expect(center.saveAsset("没有", "a.png", bytes)).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(center.saveAsset("想法", "../a.png", bytes)).rejects.toMatchObject({
      code: "invalid-name",
    });
    await expect(center.readAsset("想法", "../想法.note.json")).rejects.toMatchObject({
      code: "invalid-name",
    });
    await expect(center.readAsset("想法", "没有.png")).rejects.toMatchObject({ code: "not-found" });
  });

  it("搜索：标题和正文都搜，标题命中的排前面，带一段上下文", async () => {
    const { center } = makeCenter();
    await center.create({
      folder: "a",
      title: "周会",
      blocks: [paragraph("讨论了 Electron 打包的事"), paragraph("下周再看")],
    });
    await center.create({ title: "Electron 踩坑", blocks: [paragraph("别的内容")] });
    await center.create({ title: "无关", blocks: [paragraph("什么都没有")] });

    expect(await center.search("electron")).toEqual([
      { path: "Electron 踩坑", title: "Electron 踩坑", snippet: "别的内容" },
      { path: "a/周会", title: "周会", snippet: "讨论了 Electron 打包的事 下周再看" },
    ]);
    expect(await center.search("  ")).toEqual([]);
    expect(await center.search("没有这个词")).toEqual([]);
  });

  it("搜索：几个词要都出现；表格、思维导图里的字也能搜到", async () => {
    const { center } = makeCenter();
    await center.create({
      title: "杂项",
      blocks: [
        { type: "mindmap", props: { outline: "- 路线图\n  - 笔记" } },
        {
          type: "table",
          content: { type: "tableContent", rows: [{ cells: [[{ type: "text", text: "预算" }]] }] },
        },
      ],
    });
    expect((await center.search("路线图 预算")).map((hit) => hit.path)).toEqual(["杂项"]);
    expect(await center.search("路线图 没有")).toEqual([]);
  });

  it("搜索：改了、删了以后结果跟着变", async () => {
    const { center } = makeCenter();
    await center.create({ title: "想法", blocks: [paragraph("旧内容")] });
    expect(await center.search("旧内容")).toHaveLength(1);

    await new Promise((resolve) => setTimeout(resolve, 10));
    await center.save("想法", [paragraph("新内容")]);
    expect(await center.search("旧内容")).toEqual([]);
    expect(await center.search("新内容")).toHaveLength(1);

    await center.remove("想法");
    expect(await center.search("新内容")).toEqual([]);
  });

  it("搜索：长正文只带命中处附近的一段", async () => {
    const { center } = makeCenter();
    const long = `${"前".repeat(200)}关键词${"后".repeat(200)}`;
    await center.create({ title: "长文", blocks: [paragraph(long)] });
    const [hit] = await center.search("关键词");
    expect(hit?.snippet.startsWith("…")).toBe(true);
    expect(hit?.snippet.endsWith("…")).toBe(true);
    expect(hit?.snippet).toContain("关键词");
    expect(hit?.snippet.length).toBeLessThan(140);
  });

  it("文件夹改名、移动的通知里带着从哪到哪", async () => {
    const { center } = makeCenter();
    await center.create({ folder: "a", title: "笔记" });
    const events: NotesEvent[] = [];
    center.subscribe((event) => events.push(event));
    await center.renameFolder("a", "b");
    expect(events).toEqual([{ kind: "tree", moved: { from: "a", to: "b", folder: true } }]);
  });

  it("清附件：没人引用、又放了一阵子的才清，正文里还在用的不动", async () => {
    const { root, center } = makeCenter();
    const note = await center.create({ title: "想法" });
    const used = await center.saveAsset("想法", "在用.png", new Uint8Array([1]));
    await center.saveAsset("想法", "不用了.png", new Uint8Array([2]));
    await center.save("想法", [
      { type: "image", props: { url: `asset:${encodeURIComponent(used)}` } },
    ]);

    // 刚存进来的不清：正文可能还没保存。
    expect(await center.cleanAssets("想法")).toBe(0);
    expect(readdirSync(join(root, "_assets", note.id)).sort()).toEqual(["不用了.png", "在用.png"]);

    expect(await center.cleanAssets("想法", 0)).toBe(1);
    expect(readdirSync(join(root, "_assets", note.id))).toEqual(["在用.png"]);
  });

  it("清附件：全清完了，空文件夹也去掉；没有附件的笔记不出错", async () => {
    const { root, center } = makeCenter();
    const note = await center.create({ title: "想法" });
    expect(await center.cleanAssets("想法", 0)).toBe(0);
    await center.saveAsset("想法", "不用了.png", new Uint8Array([2]));
    expect(await center.cleanAssets("想法", 0)).toBe(1);
    expect(existsSync(join(root, "_assets", note.id))).toBe(false);
  });

  describe("盯着文件夹", () => {
    /** 等到条件成立，最多等 3 秒。文件系统的通知不是马上到的。 */
    async function until(check: () => boolean) {
      for (let i = 0; i < 60 && !check(); i++) await new Promise((r) => setTimeout(r, 50));
    }

    it("外面改了一篇笔记：发 external 的 note；自己保存的不发", async () => {
      const { root, center } = makeCenter();
      await center.create({ title: "想法" });
      const stop = center.watch();
      const events: NotesEvent[] = [];
      center.subscribe((event) => events.push(event));
      try {
        await center.save("想法", [paragraph("自己存的")]);
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(events).toEqual([{ kind: "note", path: "想法" }]);

        // 模拟网盘同步下来一个新版本。
        const file = join(root, "想法.note.json");
        const content = JSON.parse(readFileSync(file, "utf8"));
        await new Promise((resolve) => setTimeout(resolve, 20));
        writeFileSync(file, JSON.stringify({ ...content, blocks: [paragraph("外面改的")] }));
        await until(() => events.some((event) => event.kind === "note" && event.external));
        // 只是内容变了，树没变，所以不发 tree。
        expect(events.slice(1)).toEqual([{ kind: "note", path: "想法", external: true }]);
      } finally {
        stop();
      }
    });

    it("外面新建、删除了笔记：发 tree", async () => {
      const { root, center } = makeCenter();
      const note = await center.create({ title: "想法" });
      const stop = center.watch();
      const events: NotesEvent[] = [];
      center.subscribe((event) => events.push(event));
      try {
        // 等它先看清楚树现在的样子。
        await new Promise((resolve) => setTimeout(resolve, 100));
        mkdirSync(join(root, "新文件夹"));
        await until(() => events.length >= 1);
        expect(events).toEqual([{ kind: "tree" }]);

        rmSync(join(root, "想法.note.json"));
        await until(() => events.length >= 2);
        expect(events).toEqual([{ kind: "tree" }, { kind: "tree" }]);
        expect(note.title).toBe("想法");
      } finally {
        stop();
      }
    });

    it("自己改名不会被当成外面改的", async () => {
      const { center } = makeCenter();
      await center.create({ title: "想法" });
      const stop = center.watch();
      const events: NotesEvent[] = [];
      center.subscribe((event) => events.push(event));
      try {
        await center.rename("想法", "新想法");
        await new Promise((resolve) => setTimeout(resolve, 600));
        expect(events.filter((event) => event.kind === "note")).toEqual([]);
      } finally {
        stop();
      }
    });
  });

  it("一个操作失败不会卡住后面的", async () => {
    const { center } = makeCenter();
    const failed = center.save("不存在", []);
    const ok = center.create({ title: "想法" });
    await expect(failed).rejects.toMatchObject({ code: "not-found" });
    expect((await ok).title).toBe("想法");
  });
});
