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
});
