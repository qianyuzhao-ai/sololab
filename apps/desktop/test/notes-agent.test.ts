import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  appendToNote,
  createNote,
  editNoteBlocks,
  listNotes,
  readNote,
  removeBlock,
  replaceBlock,
  searchNotes,
} from "../src/main/notes-agent.ts";
import { NotesStore } from "../src/main/notes-store.ts";
import type { PagesEvent } from "../src/shared/notes.ts";

const stores: NotesStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

function makeStore() {
  const store = new NotesStore(mkdtempSync(join(tmpdir(), "sololab-agent-")));
  stores.push(store);
  return store;
}

/** 从读出来的 Markdown 里把每个块的 id 按顺序拿出来。 */
function blockIds(markdown: string): string[] {
  return [...markdown.matchAll(/<!-- block:(.+?) -->/g)].map((match) => match[1] ?? "");
}

describe("agent 用笔记", () => {
  it("列出：一行一页，带 id，子页面缩进；空标题写成未命名", async () => {
    const store = makeStore();
    expect(listNotes(store)).toBe("（还没有页面）");
    const inbox = store.create({ title: "收件箱" });
    const weekly = store.create({ title: "周会", parentId: inbox.id });
    const blank = store.create();
    expect(listNotes(store)).toBe(
      [
        `- 收件箱 (id: ${inbox.id})`,
        `  - 周会 (id: ${weekly.id})`,
        `- 未命名 (id: ${blank.id})`,
      ].join("\n"),
    );
  });

  it("搜：一条一行，带 id 和命中处的一小段", async () => {
    const store = makeStore();
    const page = await createNote(store, { title: "周会", markdown: "讨论了进度" });
    expect(searchNotes(store, "进度")).toBe(`周会 (id: ${page.id}) — 讨论了进度`);
    expect(searchNotes(store, "没有这个词")).toBe("（没搜到）");
  });

  it("新建带正文，读出来是 Markdown：开头有标题、id、上级页面，每个块前面有 id", async () => {
    const store = makeStore();
    const inbox = store.create({ title: "收件箱" });
    const page = await createNote(store, {
      title: "周会",
      parentId: inbox.id,
      markdown: "# 议题\n\n- 进度\n- 风险",
    });
    expect(page.parentId).toBe(inbox.id);

    const markdown = await readNote(store, page.id);
    expect(markdown).toContain("标题：周会");
    expect(markdown).toContain(`id：${page.id}`);
    expect(markdown).toContain(`上级页面：收件箱 (id: ${inbox.id})`);
    expect(blockIds(markdown)).toEqual(page.blocks.map((block) => block.id));
    expect(markdown).toMatch(/<!-- block:.+ -->\n# 议题/);
    expect(markdown).toMatch(/<!-- block:.+ -->\n\* 进度/);
    expect(await readNote(store, inbox.id)).toContain("上级页面：（最外层）");
  });

  it("追加：默认加在最后，给了块 id 就加在那个块后面", async () => {
    const store = makeStore();
    const page = await createNote(store, { title: "想法", markdown: "第一段\n\n第二段" });
    const [first] = blockIds(await readNote(store, page.id));

    await appendToNote(store, page.id, "最后一段");
    await appendToNote(store, page.id, "插在第一段后面", first);

    const text = await readNote(store, page.id);
    const order = ["第一段", "插在第一段后面", "第二段", "最后一段"].map((s) => text.indexOf(s));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((index) => index >= 0)).toBe(true);
  });

  it("按块改：只换那一块，别的块原样不动（连 Markdown 表示不了的属性都在）", async () => {
    const store = makeStore();
    const colored = {
      id: "colored",
      type: "paragraph",
      props: { textColor: "red", backgroundColor: "default", textAlignment: "left" },
      content: [{ type: "text", text: "红色的字", styles: {} }],
      children: [],
    };
    const plain = { id: "plain", type: "paragraph", content: "要改的", children: [] };
    const page = store.create({ title: "想法", blocks: [colored, plain] });

    const saved = await replaceBlock(store, page.id, "plain", "## 改成标题\n\n再加一段");

    expect(saved.blocks[0]).toEqual(colored);
    expect(saved.blocks.slice(1).map((block) => block.type)).toEqual(["heading", "paragraph"]);
    expect(store.read(page.id).blocks).toEqual(saved.blocks);
  });

  it("按块删", async () => {
    const store = makeStore();
    const page = await createNote(store, { title: "想法", markdown: "留下\n\n删掉" });
    const [, second] = blockIds(await readNote(store, page.id));
    removeBlock(store, page.id, second ?? "");
    const text = await readNote(store, page.id);
    expect(text).toContain("留下");
    expect(text).not.toContain("删掉");
  });

  it("块 id 不对、内容是空的、页面在废纸篓里，都会报错，笔记不动", async () => {
    const store = makeStore();
    const page = await createNote(store, { title: "想法", markdown: "内容" });
    await expect(replaceBlock(store, page.id, "没有这个", "新的")).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(appendToNote(store, page.id, "新的", "没有这个")).rejects.toThrow("重新读一下");
    await expect(replaceBlock(store, page.id, page.blocks[0]?.id ?? "", "  ")).rejects.toThrow(
      "内容是空的",
    );
    expect(store.read(page.id).blocks).toEqual(page.blocks);

    store.remove(page.id);
    await expect(appendToNote(store, page.id, "新的")).rejects.toThrow("找不到页面");
    await expect(readNote(store, page.id)).rejects.toThrow("找不到页面");
  });

  it("改完发的通知里带着具体改了什么，界面能照着改", async () => {
    const store = makeStore();
    const page = await createNote(store, { title: "想法", markdown: "内容" });
    const events: PagesEvent[] = [];
    store.subscribe((event) => events.push(event));

    const saved = await appendToNote(store, page.id, "新的一段");

    expect(events).toEqual([
      {
        kind: "page",
        id: page.id,
        ops: [{ type: "insert", afterId: null, blocks: [saved.blocks[1]] }],
      },
    ]);
  });

  it("agent 改的时候，人刚保存的内容不会被盖掉", async () => {
    const store = makeStore();
    const page = await createNote(store, { title: "想法", markdown: "原来的" });
    const typed = { id: "typed", type: "paragraph", content: "人刚打的字", children: [] };

    // agent 的追加要先把 Markdown 转成块（要等一下），这期间人保存了一次。
    // 追加是基于保存之后的内容做的，不是基于它开始转换时的内容。
    const appending = appendToNote(store, page.id, "agent 加的");
    store.save(page.id, [...page.blocks, typed]);
    const afterAgent = await appending;

    expect(afterAgent.blocks.map((block) => block.id).slice(0, 2)).toEqual([
      page.blocks[0]?.id,
      "typed",
    ]);
    expect(afterAgent.blocks).toHaveLength(3);
  });

  it("agent 写的 [[标题|id]] 存成按 id 的链接；目标改名以后读出来是新标题", async () => {
    const store = makeStore();
    const target = await createNote(store, { title: "目标", markdown: "内容" });
    const page = await createNote(store, {
      title: "来源",
      markdown: `见 [[随便写的标题|${target.id}]] 和 [[${target.id}]]，还有 [[不存在|没有这个id]]`,
    });
    expect(page.blocks[0]?.content).toMatchObject([
      { type: "text", text: "见 " },
      { type: "noteLink", props: { id: target.id } },
      { type: "text", text: " 和 " },
      { type: "noteLink", props: { id: target.id } },
      { type: "text", text: "，还有 [[不存在|没有这个id]]" },
    ]);
    expect(store.backlinks(target.id)).toEqual([{ id: page.id, title: "来源", icon: null }]);

    store.rename(target.id, "新[目标]|2");
    // 标题里的方括号和竖线换成了空格，不然链接的写法会乱。
    expect(await readNote(store, page.id)).toContain(`见 [[新 目标  2|${target.id}]] 和`);

    store.remove(target.id);
    expect(await readNote(store, page.id)).toContain("见 （已删除的笔记） 和");
  });

  it("批量修改块：支持混合替换、中间插入、末尾追加、删除与顺手改标题，且仅推一次事件", async () => {
    const store = makeStore();
    const page = await createNote(store, {
      title: "旧标题",
      markdown: "第一段\n\n第二段\n\n第三段",
    });
    const [b1, b2, b3] = blockIds(await readNote(store, page.id));
    const events: PagesEvent[] = [];
    const off = store.subscribe((event) => events.push(event));

    const updated = await editNoteBlocks(
      store,
      page.id,
      [
        { op: "replace", blockId: b1 ?? "", markdown: "## 改后的标题" },
        { op: "insert", afterBlockId: b2, markdown: "插在第二段后" },
        { op: "delete", blockId: b3 ?? "" },
        { op: "insert", markdown: "追加到末尾" },
      ],
      { title: "新标题" },
    );
    off();

    expect(updated.title).toBe("新标题");
    const text = await readNote(store, page.id);
    expect(text).toContain("## 改后的标题");
    expect(text).toContain("第二段");
    expect(text).toContain("插在第二段后");
    expect(text).toContain("追加到末尾");
    expect(text).not.toContain("第三段");

    const pageEvents = events.filter((e) => e.kind === "page");
    expect(pageEvents).toHaveLength(1);
    expect(pageEvents[0]?.kind === "page" && pageEvents[0].ops).toHaveLength(4);
    expect(events.some((e) => e.kind === "tree")).toBe(true);
  });

  it("批量修改块遇到无效操作或不存在的块时原子回滚，内容与标题均不改", async () => {
    const store = makeStore();
    const page = await createNote(store, { title: "原标题", markdown: "第一段\n\n第二段" });
    const [b1] = blockIds(await readNote(store, page.id));

    await expect(editNoteBlocks(store, page.id, [], { title: "不应改名" })).rejects.toThrow(
      "至少提供一条修改操作",
    );

    await expect(
      editNoteBlocks(store, page.id, [{ op: "replace", blockId: "   ", markdown: "新的" }], {
        title: "不应改名",
      }),
    ).rejects.toThrow("缺少要操作的块 id");

    await expect(
      editNoteBlocks(
        store,
        page.id,
        [
          { op: "replace", blockId: b1 ?? "", markdown: "第一步改了" },
          { op: "delete", blockId: "不存在的块" },
        ],
        { title: "不应改名" },
      ),
    ).rejects.toMatchObject({ code: "not-found" });

    const current = store.read(page.id);
    expect(current.title).toBe("原标题");
    expect(current.blocks).toEqual(page.blocks);
  });
});
