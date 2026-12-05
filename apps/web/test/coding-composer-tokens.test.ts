import type { AvailableCommand, SkillEntry } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import { findActiveMentionQuery } from "../src/lib/coding/agent-mentions.ts";
import { filterAgentSlashQuery, findActiveSlashQuery } from "../src/lib/coding/agent-slash.ts";
import {
  type ComposerInlineToken,
  insertComposerToken,
  remapComposerTokensForTextEdit,
  removeComposerToken,
  resolveComposerSubmit,
} from "../src/lib/coding/composer-tokens.ts";
import { formatLocalAttachmentsPromptBlock } from "../src/lib/coding/local-attachments.ts";

const sampleSkill: SkillEntry = {
  id: "global:release-check",
  dirName: "release-check",
  name: "release-check",
  description: "发布前全量检查",
  dirPath: "~/.agents/skills/release-check",
  skillFilePath: "~/.agents/skills/release-check/SKILL.md",
  isSymlink: false,
  enabled: true,
  extraFileCount: 0,
  updatedAt: "2026-12-05T00:00:00.000Z",
};

const nativeSkill: SkillEntry = {
  id: "global:vercel-cli",
  dirName: "vercel-cli",
  name: "vercel-cli",
  description: "Vercel CLI skill",
  dirPath: "~/.agents/skills/vercel-cli",
  skillFilePath: "~/.agents/skills/vercel-cli/SKILL.md",
  isSymlink: false,
  enabled: true,
  extraFileCount: 0,
  updatedAt: "2026-12-05T00:00:00.000Z",
};

const agentCommands: AvailableCommand[] = [
  { name: "new", description: "重名命令应该去重" },
  { name: "plan", description: "先分析再修改" },
  { name: "vercel-cli", description: "Vercel CLI skill" },
  { name: "ai-sdk", description: "AI SDK" },
];

describe("Coding 输入框 @ / 内联标签解析", () => {
  it("findActiveMentionQuery 在已有标签边界停住，不误重开；紧跟其后新敲 @ 仍可触发", () => {
    const first = insertComposerToken({
      text: "@笔记",
      tokens: [],
      replaceFrom: 0,
      replaceTo: 3,
      token: { kind: "mention", mention: { kind: "mcp", server: "sololab_notes", label: "笔记" } },
      appendSpace: false,
      id: "m1",
    });
    expect(findActiveMentionQuery(first.text, first.cursor, first.tokens)).toBeUndefined();
    expect(findActiveMentionQuery(first.text, 1, first.tokens)).toBeUndefined();

    const typedAfter = `${first.text}@mem`;
    expect(findActiveMentionQuery(typedAfter, typedAfter.length, first.tokens)).toEqual({
      start: 3,
      end: 7,
      query: "mem",
    });

    const spacedAfter = `${first.text} @笔`;
    expect(findActiveMentionQuery(spacedAfter, spacedAfter.length, first.tokens)).toEqual({
      start: 4,
      end: 6,
      query: "笔",
    });
  });

  it("findActiveSlashQuery 区分句首与句中空白后的 /，并排除路径、URL、比值与已有标签", () => {
    expect(findActiveSlashQuery("/", 1)).toEqual({ start: 0, end: 1, query: "", atStart: true });
    expect(findActiveSlashQuery("  /ver", 6)).toEqual({
      start: 2,
      end: 6,
      query: "ver",
      atStart: true,
    });
    expect(findActiveSlashQuery("先分析 /pl", 7)).toEqual({
      start: 4,
      end: 7,
      query: "pl",
      atStart: false,
    });

    const withMention = insertComposerToken({
      text: "@笔",
      tokens: [],
      replaceFrom: 0,
      replaceTo: 2,
      token: { kind: "mention", mention: { kind: "mcp", server: "sololab_notes", label: "笔记" } },
      appendSpace: false,
      id: "m1",
    });
    const afterMention = `${withMention.text} /ver`;
    expect(findActiveSlashQuery(afterMention, afterMention.length, withMention.tokens)).toEqual({
      start: 4,
      end: 8,
      query: "ver",
      atStart: false,
    });

    // 非命令语法都不应触发
    expect(findActiveSlashQuery("支持 读/写", 6)).toBeUndefined();
    expect(findActiveSlashQuery("方案 A/B", 6)).toBeUndefined();
    expect(findActiveSlashQuery("访问 https://a.com", 18)).toBeUndefined();
    expect(findActiveSlashQuery("访问 https://", 11)).toBeUndefined();
    expect(findActiveSlashQuery("打开 src/foo", 10)).toBeUndefined();
    expect(findActiveSlashQuery("路径 /Users/hugo", 14)).toBeUndefined();
    expect(findActiveSlashQuery("包 @sololab/api", 14)).toBeUndefined();

    // 已有 slash token 紧后面不再重新打开菜单
    const insertedSlash = insertComposerToken({
      text: "/pl",
      tokens: [],
      replaceFrom: 0,
      replaceTo: 3,
      token: { kind: "slash", slash: { kind: "agent", name: "plan" } },
      appendSpace: false,
      id: "s1",
    });
    expect(
      findActiveSlashQuery(insertedSlash.text, insertedSlash.cursor, insertedSlash.tokens),
    ).toBeUndefined();
  });

  it("filterAgentSlashQuery 在句中（includeLocal: false）隐藏本地工作台命令并保留 Skills", () => {
    const atStart = filterAgentSlashQuery("", agentCommands, {
      includeLocal: true,
      localSkills: [sampleSkill],
    });
    expect(atStart.local.some((c) => c.id === "new")).toBe(true);
    expect(atStart.localSkills.map((s) => s.dirName)).toEqual(["release-check"]);

    const midSentence = filterAgentSlashQuery("", agentCommands, {
      includeLocal: false,
      localSkills: [sampleSkill],
    });
    expect(midSentence.local).toEqual([]);
    expect(midSentence.core.map((c) => c.name)).toContain("plan");
    expect(midSentence.localSkills.map((s) => s.dirName)).toEqual(["release-check"]);
  });

  it("支持插在前后文中间、移除时折叠多余空格，并在语音/外部改字时重映射标签偏移", () => {
    // 已有尾部的 @画布 标签，前面替换 @笔 为 @个人记忆
    const base = insertComposerToken({
      text: "查 @笔 再看 @画布",
      tokens: [],
      replaceFrom: 8,
      replaceTo: 11,
      token: { kind: "mention", mention: { kind: "mcp", server: "sololab_canvas", label: "画布" } },
      appendSpace: false,
      id: "tok-canvas",
    });

    const inserted = insertComposerToken({
      text: base.text,
      tokens: base.tokens,
      replaceFrom: 2,
      replaceTo: 4,
      token: {
        kind: "mention",
        mention: { kind: "mcp", server: "sololab_memory", label: "个人记忆" },
      },
      appendSpace: true,
      id: "tok-memory",
    });
    expect(inserted.text).toBe("查 @个人记忆 再看 @画布");
    expect(inserted.cursor).toBe(8);
    expect(inserted.tokens.map((t) => [t.id, t.from, t.to])).toEqual([
      ["tok-memory", 2, 7],
      ["tok-canvas", 11, 14],
    ]);

    // 右侧面板点击「引用到对话」直接在中文字符后插入时自动补前置空格
    const rightPanelInsert = insertComposerToken({
      text: "把方案写入",
      tokens: [],
      replaceFrom: 5,
      replaceTo: 5,
      token: {
        kind: "mention",
        mention: { kind: "note", id: "n1", title: "功能开发方案", trail: "SoloLab" },
      },
      prependSpaceIfNeeded: true,
      appendSpace: true,
      id: "tok-note",
    });
    expect(rightPanelInsert.text).toBe("把方案写入 @功能开发方案 ");
    expect(rightPanelInsert.tokens.map((t) => [t.from, t.to])).toEqual([[6, 13]]);

    // 删除中间标签折叠前后双空格并左移后面标签
    const removed = removeComposerToken(inserted.text, inserted.tokens, "tok-memory");
    expect(removed.text).toBe("查 再看 @画布");
    expect(removed.cursor).toBe(2);
    expect(removed.tokens.map((t) => [t.id, t.from, t.to])).toEqual([["tok-canvas", 5, 8]]);

    // 语音在前头、尾部或两端包字插入时，正确重映射原有标签区间
    const prepended = `请先 ${inserted.text}`;
    const remappedPrepend = remapComposerTokensForTextEdit(
      inserted.text,
      inserted.tokens,
      prepended,
    );
    expect(remappedPrepend.map((t) => [t.id, prepended.slice(t.from, t.to)])).toEqual([
      ["tok-memory", "@个人记忆"],
      ["tok-canvas", "@画布"],
    ]);

    const appended = `${prepended} 并补充`;
    const remappedAppend = remapComposerTokensForTextEdit(prepended, remappedPrepend, appended);
    expect(remappedAppend.map((t) => [t.id, appended.slice(t.from, t.to)])).toEqual([
      ["tok-memory", "@个人记忆"],
      ["tok-canvas", "@画布"],
    ]);

    const wrapped = `请先 ${inserted.text} 并补充`;
    const remappedWrapped = remapComposerTokensForTextEdit(inserted.text, inserted.tokens, wrapped);
    expect(remappedWrapped.map((t) => [t.id, wrapped.slice(t.from, t.to)])).toEqual([
      ["tok-memory", "@个人记忆"],
      ["tok-canvas", "@画布"],
    ]);

    // 损坏中间某一个标签文本时只丢掉被改坏的那一个，保留另一个完好标签
    const corrupted = `查 @个人 再看 @画布`;
    const remappedPartial = remapComposerTokensForTextEdit(
      inserted.text,
      inserted.tokens,
      corrupted,
    );
    expect(remappedPartial.map((t) => [t.id, corrupted.slice(t.from, t.to)])).toEqual([
      ["tok-canvas", "@画布"],
    ]);
  });

  it("resolveComposerSubmit 正确区分独占工作台命令、原生 Skill、局部 Skill 与混排消息", () => {
    expect(
      resolveComposerSubmit({ text: "   ", tokens: [], attachments: [], supportsImage: true }),
    ).toEqual({ kind: "empty" });

    // 独占输入区的 /status 内联标签才作为本地命令执行
    const statusOnly = insertComposerToken({
      text: "/",
      tokens: [],
      replaceFrom: 0,
      replaceTo: 1,
      token: {
        kind: "slash",
        slash: { kind: "local", commandId: "status", name: "status", description: "查看状态" },
      },
      appendSpace: false,
      id: "s-status",
    });
    const statusRes = resolveComposerSubmit({
      text: statusOnly.text,
      tokens: statusOnly.tokens,
      attachments: [],
      supportsImage: true,
    });
    expect(statusRes.kind).toBe("localSlash");
    if (statusRes.kind === "localSlash") expect(statusRes.command.id).toBe("status");

    // 句首原生 CLI Skill 不重复注入 <sololab_skill_invoke>
    const nativeStart = insertComposerToken({
      text: "/",
      tokens: [],
      replaceFrom: 0,
      replaceTo: 1,
      token: {
        kind: "slash",
        slash: { kind: "localSkill", skill: nativeSkill, nativeCommandName: "vercel-cli" },
      },
      id: "s-native",
    });
    const nativeRes = resolveComposerSubmit({
      text: `${nativeStart.text}查一下最近日志`,
      tokens: nativeStart.tokens,
      attachments: [],
      supportsImage: true,
    });
    expect(nativeRes).toEqual({
      kind: "prompt",
      label: "/vercel-cli 查一下最近日志",
      blocks: [{ type: "text", text: "/vercel-cli 查一下最近日志" }],
    });

    // 句中出现同名 Skill、叠加自定义 Skill、@MCP、@笔记与图片/文件附件一起发出
    let tokens: ComposerInlineToken[] = [];
    const s1 = insertComposerToken({
      text: "请用 ",
      tokens,
      replaceFrom: 3,
      replaceTo: 3,
      token: {
        kind: "slash",
        slash: { kind: "localSkill", skill: nativeSkill, nativeCommandName: "vercel-cli" },
      },
      id: "t1",
    });
    const s2 = insertComposerToken({
      text: `${s1.text}与 `,
      tokens: s1.tokens,
      replaceFrom: s1.text.length + 2,
      replaceTo: s1.text.length + 2,
      token: { kind: "slash", slash: { kind: "localSkill", skill: sampleSkill } },
      id: "t2",
    });
    const s3 = insertComposerToken({
      text: `${s2.text}把结果通过 `,
      tokens: s2.tokens,
      replaceFrom: s2.text.length + 6,
      replaceTo: s2.text.length + 6,
      token: {
        kind: "mention",
        mention: { kind: "mcp", server: "sololab_notes", label: "笔记" },
      },
      id: "t3",
    });
    const s4 = insertComposerToken({
      text: `${s3.text}记到 `,
      tokens: s3.tokens,
      replaceFrom: s3.text.length + 3,
      replaceTo: s3.text.length + 3,
      token: {
        kind: "mention",
        mention: { kind: "note", id: "p-1", title: "功能开发方案", icon: "📝" },
      },
      id: "t4",
    });
    tokens = s4.tokens;

    const mixedRes = resolveComposerSubmit({
      text: `${s4.text}里`,
      tokens,
      attachments: [
        { path: "/tmp/memory.md", name: "memory.md", kind: "file" },
        { path: "/tmp/screen.png", name: "screen.png", kind: "image" },
      ],
      supportsImage: true,
    });
    expect(mixedRes.kind).toBe("prompt");
    if (mixedRes.kind !== "prompt") return;
    expect(mixedRes.blocks[0]).toEqual({
      type: "text",
      text: "请用 /vercel-cli 与 /release-check 把结果通过 @笔记 记到 @功能开发方案 里",
    });
    const skillBlocks = mixedRes.blocks.filter(
      (b): b is { type: "text"; text: string } =>
        b.type === "text" && b.text.includes("<sololab_skill_invoke>"),
    );
    expect(skillBlocks).toHaveLength(2);
    const mentionBlocks = mixedRes.blocks.filter(
      (b): b is { type: "text"; text: string } =>
        b.type === "text" && b.text.includes("<sololab_mentions>"),
    );
    expect(mentionBlocks).toHaveLength(1);
    expect(mentionBlocks[0]?.text).toContain("sololab_notes");
    expect(mentionBlocks[0]?.text).toContain("p-1");
    expect(mixedRes.blocks).toContainEqual({
      type: "text",
      text: formatLocalAttachmentsPromptBlock([
        { path: "/tmp/memory.md", name: "memory.md", kind: "file" },
      ]),
    });
    expect(mixedRes.blocks).toContainEqual({ type: "localImage", path: "/tmp/screen.png" });
  });
});
