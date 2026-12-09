import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  extractQuestionsFromToolCall,
  findOpenQuestionId,
  formatQuestionAnswers,
  isFallbackQuestionMessage,
  parseQuestionAnswersFromText,
} from "../src/lib/coding/question.ts";
import type { AgentTimelineItem } from "../src/lib/coding/session-reducer.ts";
import { CodingTimeline } from "../src/pages/coding/coding-timeline.tsx";

const AGY_QUESTIONS_RAW = {
  questions: [
    {
      question: "「已归档」会话想放在哪里查看？",
      is_multi_select: false,
      options: ["(Recommended) 左栏最底部折叠分区「已归档」", "左栏底部固定入口「已归档」"],
    },
    {
      question: "点开已归档会话并发送消息时怎么处理？",
      is_multi_select: true,
      options: ["(Recommended) 自动取消归档", "保持归档状态"],
    },
  ],
};

describe("coding question helpers", () => {
  it("从 agy 的 ask_question 工具调用提取结构化问题与推荐标记", () => {
    const questions = extractQuestionsFromToolCall({
      name: "ask_question",
      title: "Run ask_question",
      rawInput: AGY_QUESTIONS_RAW,
    });

    expect(questions).toHaveLength(2);
    expect(questions?.[0]).toEqual({
      id: "q-1",
      header: undefined,
      question: "「已归档」会话想放在哪里查看？",
      multiple: false,
      isOther: true,
      isSecret: false,
      options: [
        { label: "左栏最底部折叠分区「已归档」", recommended: true },
        { label: "左栏底部固定入口「已归档」", recommended: false },
      ],
    });
    expect(questions?.[1]?.multiple).toBe(true);
  });

  it("兼容 Claude / Codex 风格对象选项且忽略普通工具调用", () => {
    const questions = extractQuestionsFromToolCall({
      name: "AskUserQuestion",
      title: "AskUserQuestion",
      rawInput: {
        questions: [
          {
            id: "storage",
            header: "存储方式",
            question: "希望数据存在哪里？",
            multiSelect: false,
            options: [{ label: "本地 SQLite", description: "默认单文件存储" }],
          },
        ],
      },
    });
    expect(questions?.[0]?.header).toBe("存储方式");
    expect(questions?.[0]?.options[0]).toEqual({
      label: "本地 SQLite",
      description: "默认单文件存储",
      recommended: false,
    });

    expect(
      extractQuestionsFromToolCall({
        name: "read_file",
        title: "读取文件",
        rawInput: { Path: "/tmp/a.ts" },
      }),
    ).toBeUndefined();
  });

  it("识别 agy acp 紧随其后的纯文本回退列表，但保留真实正文说明", () => {
    const questions = extractQuestionsFromToolCall({
      name: "ask_question",
      title: "Run ask_question",
      rawInput: AGY_QUESTIONS_RAW,
    });
    expect(questions).toBeDefined();

    const fallbackText = [
      "「已归档」会话想放在哪里查看？",
      "",
      "- [1] (Recommended) 左栏最底部折叠分区「已归档」",
      "- [2] 左栏底部固定入口「已归档」",
      "",
      "点开已归档会话并发送消息时怎么处理？",
      "",
      "- [1] (Recommended) 自动取消归档",
      "- [2] 保持归档状态",
    ].join("\n");

    expect(isFallbackQuestionMessage(fallbackText, questions ?? [])).toBe(true);
    expect(
      isFallbackQuestionMessage(
        `${fallbackText}\n\n另外提醒：这个改动会影响主进程数据结构，请确认后再执行。`,
        questions ?? [],
      ),
    ).toBe(false);
    expect(isFallbackQuestionMessage("给你整理了一套归档方案。", questions ?? [])).toBe(false);
  });

  it("按问题顺序格式化提交文本", () => {
    const questions =
      extractQuestionsFromToolCall({
        name: "ask_question",
        title: "Run ask_question",
        rawInput: AGY_QUESTIONS_RAW,
      }) ?? [];
    const formatted = formatQuestionAnswers(questions, {
      "q-1": ["左栏最底部折叠分区「已归档」"],
      "q-2": ["自动取消归档", "保持归档状态"],
    });
    expect(formatted).toBe(
      "「已归档」会话想放在哪里查看？\n左栏最底部折叠分区「已归档」\n\n点开已归档会话并发送消息时怎么处理？\n自动取消归档、保持归档状态",
    );
    expect(parseQuestionAnswersFromText(questions, formatted)).toEqual({
      "q-1": ["左栏最底部折叠分区「已归档」"],
      "q-2": ["自动取消归档、保持归档状态"],
    });
    expect(parseQuestionAnswersFromText(questions, "随便聊两句无关的话")).toBeUndefined();
  });
});

describe("CodingTimeline ask_question rendering", () => {
  const items: AgentTimelineItem[] = [
    {
      id: "u-1",
      type: "userMessage",
      blocks: [{ type: "text", text: "开始设计会话归档方案" }],
    },
    {
      id: "t-1",
      type: "thought",
      text: "先整理方案再确认细节。",
    },
    {
      id: "m-1",
      type: "agentMessage",
      text: "给你整理了一套会话归档与删除方案。",
      blocks: [{ type: "text", text: "给你整理了一套会话归档与删除方案。" }],
    },
    {
      id: "tool-ask",
      type: "toolCall",
      toolCallId: "ask-1",
      name: "ask_question",
      title: "Run ask_question",
      kind: "other",
      status: "completed",
      content: [],
      locations: [],
      rawInput: AGY_QUESTIONS_RAW,
    },
    {
      id: "m-fallback",
      type: "agentMessage",
      text: [
        "「已归档」会话想放在哪里查看？",
        "- [1] (Recommended) 左栏最底部折叠分区「已归档」",
        "- [2] 左栏底部固定入口「已归档」",
        "点开已归档会话并发送消息时怎么处理？",
        "- [1] (Recommended) 自动取消归档",
        "- [2] 保持归档状态",
      ].join("\n"),
      blocks: [
        {
          type: "text",
          text: [
            "「已归档」会话想放在哪里查看？",
            "- [1] (Recommended) 左栏最底部折叠分区「已归档」",
            "- [2] 左栏底部固定入口「已归档」",
            "点开已归档会话并发送消息时怎么处理？",
            "- [1] (Recommended) 自动取消归档",
            "- [2] 保持归档状态",
          ].join("\n"),
        },
      ],
    },
  ];

  it("可回答轮次渲染交互问卷，隐藏重复纯文本回退并保留前置正文", () => {
    expect(findOpenQuestionId(items, true)).toBe("tool-ask");

    const html = renderToStaticMarkup(
      <CodingTimeline items={items} answerable onResend={async () => true} />,
    );

    expect(html).toContain("给你整理了一套会话归档与删除方案。");
    expect(html).toContain('aria-label="交互提问"');
    expect(html).toContain('aria-label="上一题预览"');
    expect(html).toContain('aria-label="下一题预览"');
    expect(html).toContain("第 1 / 2 题");
    expect(html).toContain("左栏最底部折叠分区「已归档」");
    expect(html).toContain("推荐");
    expect(html).toContain("提交答案");
    expect(html).not.toContain("[1] (Recommended)");
  });

  it("提问之后若同轮已继续执行工具或输出实质回复，不再展示可回答面板", () => {
    const continuedItems: AgentTimelineItem[] = [
      ...items,
      {
        id: "tool-edit",
        type: "toolCall",
        toolCallId: "edit-1",
        name: "edit_file",
        title: "编辑文件",
        kind: "edit",
        status: "completed",
        content: [],
        locations: [],
      },
      {
        id: "m-done",
        type: "agentMessage",
        text: "已完成修改并提交。",
        blocks: [{ type: "text", text: "已完成修改并提交。" }],
      },
    ];

    expect(findOpenQuestionId(continuedItems, true)).toBeUndefined();

    const html = renderToStaticMarkup(
      <CodingTimeline
        items={continuedItems}
        answerable
        nextTurnUserText={
          "「已归档」会话想放在哪里查看？\n左栏最底部折叠分区「已归档」\n\n点开已归档会话并发送消息时怎么处理？\n自动取消归档"
        }
        onResend={async () => true}
      />,
    );

    expect(html).toContain('data-slot="coding-question-summary"');
    expect(html).toContain("2 个问题");
    expect(html).toContain("左栏最底部折叠分区「已归档」");
    expect(html).toContain("自动取消归档");
    expect(html).toContain("已完成修改并提交。");
    expect(html).not.toContain('aria-label="交互提问"');
    expect(html).not.toContain("提交答案");
  });

  it("提问之后仅有实质回复或思考内容时也不再视为待回答", () => {
    const repliedItems: AgentTimelineItem[] = [
      ...items.slice(0, 4),
      {
        id: "m-reply",
        type: "agentMessage",
        text: "收到你的选择，我马上开始实现。",
        blocks: [{ type: "text", text: "收到你的选择，我马上开始实现。" }],
      },
    ];
    expect(findOpenQuestionId(repliedItems, true)).toBeUndefined();

    const thoughtItems: AgentTimelineItem[] = [
      ...items.slice(0, 4),
      {
        id: "t-after",
        type: "thought",
        text: "用户已经选了方案一。",
      },
    ];
    expect(findOpenQuestionId(thoughtItems, true)).toBeUndefined();
  });

  it("单题提问不展示多题切换预览按钮", () => {
    const singleQuestionItems: AgentTimelineItem[] = [
      {
        id: "tool-ask-single",
        type: "toolCall",
        toolCallId: "ask-single",
        name: "ask_question",
        title: "Run ask_question",
        kind: "other",
        status: "completed",
        content: [],
        locations: [],
        rawInput: {
          questions: [AGY_QUESTIONS_RAW.questions[0]],
        },
      },
    ];

    const html = renderToStaticMarkup(
      <CodingTimeline items={singleQuestionItems} answerable onResend={async () => true} />,
    );

    expect(html).toContain('aria-label="交互提问"');
    expect(html).not.toContain('aria-label="上一题预览"');
    expect(html).not.toContain('aria-label="下一题预览"');
  });

  it("历史轮次仅渲染只读提问摘要，不展示可提交按钮", () => {
    const html = renderToStaticMarkup(
      <CodingTimeline items={items} answerable={false} onResend={async () => true} />,
    );

    expect(html).toContain('data-slot="coding-question-summary"');
    expect(html).toContain("2 个问题");
    expect(html).not.toContain('aria-label="交互提问"');
    expect(html).not.toContain("[1] (Recommended)");
  });
});
