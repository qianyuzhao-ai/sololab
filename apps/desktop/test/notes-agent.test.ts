import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  appendToNote,
  createNote,
  listNotes,
  readNote,
  removeBlock,
  replaceBlock,
} from "../src/main/notes-agent.ts";
import { NotesCenter } from "../src/main/notes-center.ts";
import type { NotesEvent } from "../src/shared/notes.ts";

function makeCenter() {
  return new NotesCenter(mkdtempSync(join(tmpdir(), "sololab-agent-")));
}

/** 从读出来的 Markdown 里把每个块的 id 按顺序拿出来。 */
function blockIds(markdown: string): string[] {
  return [...markdown.matchAll(/<!-- block:(.+?) -->/g)].map((match) => match[1] ?? "");
}

describe("agent 用笔记", () => {
  it("列出：一行一个路径，文件夹以 / 结尾", async () => {
    const center = makeCenter();
    expect(await listNotes(center)).toBe("（笔记库是空的）");
    await center.create({ folder: "00-Inbox", title: "周会" });
    await center.create({ title: "随手记" });
    expect(await listNotes(center)).toBe("00-Inbox/\n00-Inbox/周会\n随手记");
  });

  it("新建带正文，读出来是 Markdown，每个块前面有 id", async () => {
    const center = makeCenter();
    const note = await createNote(center, {
      title: "周会",
      folder: "00-Inbox",
      markdown: "# 议题\n\n- 进度\n- 风险",
    });
    expect(note.path).toBe("00-Inbox/周会");

    const markdown = await readNote(center, "00-Inbox/周会");
    expect(markdown).toContain("标题：周会");
    expect(markdown).toContain("路径：00-Inbox/周会");
    expect(blockIds(markdown)).toEqual(note.blocks.map((block) => block.id));
    expect(markdown).toMatch(/<!-- block:.+ -->\n# 议题/);
    expect(markdown).toMatch(/<!-- block:.+ -->\n\* 进度/);
  });

  it("追加：默认加在最后，给了块 id 就加在那个块后面", async () => {
    const center = makeCenter();
    await createNote(center, { title: "想法", markdown: "第一段\n\n第二段" });
    const [first] = blockIds(await readNote(center, "想法"));

    await appendToNote(center, "想法", "最后一段");
    await appendToNote(center, "想法", "插在第一段后面", first);

    const text = await readNote(center, "想法");
    const order = ["第一段", "插在第一段后面", "第二段", "最后一段"].map((s) => text.indexOf(s));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((index) => index >= 0)).toBe(true);
  });

  it("按块改：只换那一块，别的块原样不动（连 Markdown 表示不了的属性都在）", async () => {
    const center = makeCenter();
    const colored = {
      id: "colored",
      type: "paragraph",
      props: { textColor: "red", backgroundColor: "default", textAlignment: "left" },
      content: [{ type: "text", text: "红色的字", styles: {} }],
      children: [],
    };
    const plain = { id: "plain", type: "paragraph", content: "要改的", children: [] };
    await center.create({ title: "想法", blocks: [colored, plain] });

    const saved = await replaceBlock(center, "想法", "plain", "## 改成标题\n\n再加一段");

    expect(saved.blocks[0]).toEqual(colored);
    expect(saved.blocks.slice(1).map((block) => block.type)).toEqual(["heading", "paragraph"]);
    expect((await center.read("想法")).blocks).toEqual(saved.blocks);
  });

  it("按块删", async () => {
    const center = makeCenter();
    await createNote(center, { title: "想法", markdown: "留下\n\n删掉" });
    const [, second] = blockIds(await readNote(center, "想法"));
    await removeBlock(center, "想法", second ?? "");
    const text = await readNote(center, "想法");
    expect(text).toContain("留下");
    expect(text).not.toContain("删掉");
  });

  it("块 id 不对会报错，笔记不动", async () => {
    const center = makeCenter();
    const note = await createNote(center, { title: "想法", markdown: "内容" });
    await expect(replaceBlock(center, "想法", "没有这个", "新的")).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(appendToNote(center, "想法", "新的", "没有这个")).rejects.toThrow("重新读一下");
    await expect(replaceBlock(center, "想法", note.blocks[0]?.id ?? "", "  ")).rejects.toThrow(
      "内容是空的",
    );
    expect((await center.read("想法")).blocks).toEqual(note.blocks);
  });

  it("改完发的通知里带着具体改了什么，界面能照着改", async () => {
    const center = makeCenter();
    await createNote(center, { title: "想法", markdown: "内容" });
    const events: NotesEvent[] = [];
    center.subscribe((event) => events.push(event));

    const saved = await appendToNote(center, "想法", "新的一段");

    expect(events).toEqual([
      {
        kind: "note",
        path: "想法",
        ops: [{ type: "insert", afterId: null, blocks: [saved.blocks[1]] }],
      },
    ]);
  });

  it("agent 改的时候，人刚保存的内容不会被盖掉", async () => {
    const center = makeCenter();
    const note = await createNote(center, { title: "想法", markdown: "原来的" });
    const typed = { id: "typed", type: "paragraph", content: "人刚打的字", children: [] };

    // 两个改动几乎同时到：人的保存先排上，agent 的追加基于保存之后的内容。
    const [, afterAgent] = await Promise.all([
      center.save("想法", [...note.blocks, typed]),
      appendToNote(center, "想法", "agent 加的"),
    ]);

    expect(afterAgent.blocks.map((block) => block.id).slice(0, 2)).toEqual([
      note.blocks[0]?.id,
      "typed",
    ]);
    expect(afterAgent.blocks).toHaveLength(3);
  });
});
