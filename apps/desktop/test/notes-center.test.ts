import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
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

  it("改名和移动：id 不变，附件文件夹跟着走", async () => {
    const { root, center } = makeCenter();
    const created = await center.create({ folder: "a", title: "旧名" });
    mkdirSync(join(root, "a", "旧名.assets"));
    writeFileSync(join(root, "a", "旧名.assets", "图.png"), "x");

    const renamed = await center.rename("a/旧名", "新名");
    expect(renamed).toBe("a/新名");
    const moved = await center.move(renamed, "b/c");
    expect(moved).toBe("b/c/新名");

    expect((await center.read(moved)).id).toBe(created.id);
    expect(existsSync(join(root, "b", "c", "新名.assets", "图.png"))).toBe(true);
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
    await center.create({ title: "想法" });
    mkdirSync(join(root, "想法.assets"));

    await center.remove("想法");
    expect(readdirSync(root)).toEqual([]);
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
    mkdirSync(join(root, "根上的笔记.assets"));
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
    const { center } = makeCenter();
    await center.create({ folder: "a", title: "笔记" });
    await center.createFolder("b");

    expect(await center.renameFolder("a", "a2")).toBe("a2");
    expect(await center.moveFolder("a2", "b")).toBe("b/a2");
    expect((await center.read("b/a2/笔记")).title).toBe("笔记");

    await expect(center.moveFolder("b", "b/a2")).rejects.toMatchObject({ code: "invalid-name" });
    await expect(center.createFolder("b")).rejects.toMatchObject({ code: "exists" });

    await center.removeFolder("b");
    expect(await center.tree()).toEqual([]);
  });

  it("出不了笔记库：带 .. 或斜杠的名字都拒绝", async () => {
    const { center } = makeCenter();
    await center.create({ title: "想法" });
    for (const bad of ["..", "../外面", "a/../../外面", ".隐藏", "x.note.json", "x.assets"]) {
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
      { kind: "tree", moved: { from: "想法", to: "新想法" } },
    ]);
  });

  it("一个操作失败不会卡住后面的", async () => {
    const { center } = makeCenter();
    const failed = center.save("不存在", []);
    const ok = center.create({ title: "想法" });
    await expect(failed).rejects.toMatchObject({ code: "not-found" });
    expect((await ok).title).toBe("想法");
  });
});
