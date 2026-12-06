import { describe, expect, it } from "vitest";
import { blocksToMarkdown, markdownToBlocks } from "../src/main/notes-markdown.ts";

describe("Markdown 和块互转", () => {
  it("基础写法转成对应的块，每个块都有 id", async () => {
    const blocks = await markdownToBlocks(
      ["# 标题", "", "一段**加粗**。", "", "- 列表", "- [x] 做完的", "", "> 引用"].join("\n"),
    );
    expect(blocks.map((block) => block.type)).toEqual([
      "heading",
      "paragraph",
      "bulletListItem",
      "checkListItem",
      "quote",
    ]);
    expect(blocks.every((block) => typeof block.id === "string" && block.id !== "")).toBe(true);
    expect(blocks[3]?.props).toMatchObject({ checked: true });
  });

  it("转过去再转回来，文字和结构都在", async () => {
    const markdown = await blocksToMarkdown(
      await markdownToBlocks(
        "# 标题\n\n一段**加粗**。\n\n| 步骤 | 做什么 |\n| --- | --- |\n| 1 | 任务卡 |\n",
      ),
    );
    expect(markdown).toContain("# 标题");
    expect(markdown).toContain("一段**加粗**。");
    expect(markdown).toMatch(/\|\s*1\s*\|\s*任务卡\s*\|/);
  });

  it("能只转一个块", async () => {
    const blocks = await markdownToBlocks("# 标题\n\n正文");
    expect((await blocksToMarkdown(blocks.slice(1))).trim()).toBe("正文");
  });

  it("```mindmap 代码块变成思维导图块，转回去还是代码块", async () => {
    const source = "```mindmap\n- 中心\n  - 分支\n```";
    const blocks = await markdownToBlocks(source);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: "mindmap", props: { outline: "- 中心\n  - 分支" } });
    expect((await blocksToMarkdown(blocks)).trim()).toBe(source);
  });

  it("本地图片：agent 读到的是 asset: 地址，原样写回来还是同一张图", async () => {
    const image = {
      id: "img",
      type: "image",
      props: { url: "asset:%E6%88%AA%E5%9B%BE.png", caption: "架构图", name: "截图.png" },
      children: [],
    };
    const markdown = await blocksToMarkdown([image]);
    expect(markdown).toContain("asset:%E6%88%AA%E5%9B%BE.png");

    const [back] = await markdownToBlocks(markdown);
    expect(back).toMatchObject({ type: "image", props: { url: "asset:%E6%88%AA%E5%9B%BE.png" } });
  });

  it("普通代码块不受影响", async () => {
    const blocks = await markdownToBlocks("```ts\nconst a = 1;\n```");
    expect(blocks[0]).toMatchObject({ type: "codeBlock", props: { language: "ts" } });
  });

  it("嵌套在列表里的自定义块也能认出来", async () => {
    const blocks = await markdownToBlocks("- 父\n\n  ```mindmap\n  - 根\n  ```\n");
    expect(blocks[0]?.children?.[0]).toMatchObject({ type: "mindmap", props: { outline: "- 根" } });
  });

  it("[[…]] 变成笔记链接，对不上的和代码里的原样留着", async () => {
    const ids: Record<string, string> = { "00-Inbox/周 会": "id-1", 计划: "id-2" };
    const blocks = await markdownToBlocks(
      [
        "见 [[00-Inbox/周 会]] 和 **[[计划]]**，还有 [[不存在]] 和 `[[计划]]`。",
        "",
        "| 名字 | 链接 |",
        "| --- | --- |",
        "| 甲 | [[计划]] |",
        "",
        "```",
        "[[计划]]",
        "```",
      ].join("\n"),
      (path) => ids[path],
    );
    expect(blocks[0]?.content).toMatchObject([
      { type: "text", text: "见 " },
      { type: "noteLink", props: { id: "id-1" } },
      { type: "text", text: " 和 " },
      { type: "noteLink", props: { id: "id-2" } },
      { type: "text", text: "，还有 [[不存在]] 和 " },
      { type: "text", text: "[[计划]]", styles: { code: true } },
      { type: "text", text: "。" },
    ]);
    expect(JSON.stringify(blocks[1]?.content)).toContain(
      '{"type":"noteLink","props":{"id":"id-2"}}',
    );
    expect(JSON.stringify(blocks[2])).not.toContain("noteLink");
  });

  it("笔记链接转成 [[…]]，里面的字不会被转义；目标不在了的写成一句说明", async () => {
    const markdown = await blocksToMarkdown(
      [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "见 ", styles: {} },
            { type: "noteLink", props: { id: "id-1" } },
            { type: "text", text: " 和 ", styles: {} },
            { type: "noteLink", props: { id: "没了" } },
          ],
        },
      ],
      (id) => (id === "id-1" ? "归档/a_b*c" : undefined),
    );
    expect(markdown.trim()).toBe("见 [[归档/a_b*c]] 和 （已删除的笔记）");
  });

  it("高亮块及其子段落转成 Markdown 时保留全部文字与笔记链接", async () => {
    const markdown = await blocksToMarkdown(
      [
        {
          id: "callout-1",
          type: "callout",
          props: { backgroundColor: "brown" },
          content: [
            { type: "text", text: "重点说明，见 ", styles: {} },
            { type: "noteLink", props: { id: "id-1" } },
          ],
          children: [
            {
              id: "child-1",
              type: "paragraph",
              content: [{ type: "text", text: "补充第二段", styles: {} }],
            },
          ],
        },
      ],
      (id) => (id === "id-1" ? "架构笔记" : undefined),
    );
    expect(markdown).toContain("重点说明，见 [[架构笔记]]");
    expect(markdown).toContain("补充第二段");
  });
});
