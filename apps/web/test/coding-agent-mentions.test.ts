import { describe, expect, it } from "vitest";
import {
  type CodingMention,
  extractInjectedMentions,
  filterMentionEntries,
  findActiveMentionQuery,
  formatMentionsPromptBlock,
  removeMentionQueryFromDraft,
  stripInjectedMentionsText,
} from "../src/lib/coding/agent-mentions.ts";

describe("Coding @ 本地 MCP 与笔记引用", () => {
  it("准确识别句首、空白后和中文后的 @ 查询，忽略邮箱、包名与多行空白", () => {
    expect(findActiveMentionQuery("@")).toEqual({ start: 0, end: 1, query: "" });
    expect(findActiveMentionQuery("看看 @周会")).toEqual({ start: 3, end: 6, query: "周会" });
    expect(findActiveMentionQuery("帮我把结论整理到@笔记")).toEqual({
      start: 8,
      end: 11,
      query: "笔记",
    });
    // 光标停在句子中间的 @词 末尾时也能识别
    expect(findActiveMentionQuery("先看 @架构 再改代码", 6)).toEqual({
      start: 3,
      end: 6,
      query: "架构",
    });

    // 邮箱、引号内代码、带斜杠的 npm scope 包名、敲了空格后都不再拦截
    expect(findActiveMentionQuery("发给 user@example.com")).toBeUndefined();
    expect(findActiveMentionQuery("import '@sololab'")).toBeUndefined();
    expect(findActiveMentionQuery("安装 @sololab/agent-protocol")).toBeUndefined();
    expect(findActiveMentionQuery("@笔记 后面继续打字")).toBeUndefined();
    expect(findActiveMentionQuery("@笔记\n换行")).toBeUndefined();
  });

  it("选中菜单项后干净移除 @query 并折叠多余相邻空格", () => {
    const middle = "先看 @周会 再总结";
    const match = findActiveMentionQuery(middle, 6);
    expect(match).toBeDefined();
    expect(removeMentionQueryFromDraft(middle, match ?? { start: 3, end: 6 })).toEqual({
      text: "先看 再总结",
      cursor: 3,
    });

    const cjk = "把这段记进@个人记忆";
    const cjkMatch = findActiveMentionQuery(cjk);
    expect(removeMentionQueryFromDraft(cjk, cjkMatch ?? { start: 5, end: 10 })).toEqual({
      text: "把这段记进",
      cursor: 5,
    });
  });

  it("同时过滤本地 MCP 服务、笔记标题/路径和全文搜索命中，并标记未运行状态", () => {
    const pages = [
      { id: "n1", title: "v2.0 架构设计", icon: "📐", trail: "项目" },
      { id: "n2", title: "周会记录", icon: null, trail: "工作 / 2026" },
    ];

    const runningMcps = [
      { name: "sololab_notes", running: true, url: "http://127.0.0.1:47822/mcp" },
      { name: "sololab_memory", running: true, url: "http://127.0.0.1:47824/mcp" },
      { name: "sololab_canvas", running: true, url: "http://127.0.0.1:47826/mcp" },
      { name: "sololab_browser", running: true, url: "http://127.0.0.1:47828/mcp" },
    ];

    const all = filterMentionEntries({
      query: "",
      pages,
      isDesktop: true,
      localMcps: runningMcps,
    });
    expect(all.mcps.map((m) => m.mcp.server)).toEqual([
      "sololab_notes",
      "sololab_memory",
      "sololab_canvas",
      "sololab_browser",
    ]);
    expect(all.notes.map((n) => n.note.id)).toEqual(["n1", "n2"]);

    // 搜关键词既能命中笔记标题，也能追加正文 FTS 搜索命中且自动按 id 去重
    const byKeyword = filterMentionEntries({
      query: "架构",
      pages,
      searchHits: [
        { id: "n1", title: "v2.0 架构设计", icon: "📐", snippet: "已有标题命中时不重复" },
        { id: "n3", title: "后端踩坑", icon: "🐛", snippet: "调整了缓存架构与连接池" },
      ],
      isDesktop: true,
      localMcps: runningMcps,
    });
    expect(byKeyword.mcps).toEqual([]);
    expect(byKeyword.notes.map((n) => ({ id: n.note.id, snippet: n.note.snippet }))).toEqual([
      { id: "n1", snippet: undefined },
      { id: "n3", snippet: "调整了缓存架构与连接池" },
    ]);

    // 搜 memory 命中个人记忆 MCP，且当 MCP 未运行时给出原因提示
    const memoryStopped = filterMentionEntries({
      query: "memory",
      pages,
      isDesktop: true,
      localMcps: [
        { name: "sololab_notes", running: true, url: "http://127.0.0.1:47822/mcp" },
        { name: "sololab_memory", running: false, url: null },
        { name: "sololab_canvas", running: true, url: "http://127.0.0.1:47826/mcp" },
      ],
    });
    expect(memoryStopped.mcps).toHaveLength(1);
    expect(memoryStopped.mcps[0]?.mcp.server).toBe("sololab_memory");
    expect(memoryStopped.mcps[0]?.unavailable).toBe("记忆 MCP 未运行");

    // 搜画布或后端新增的自定义本地 MCP 都能通过统一列表命中
    const byCanvas = filterMentionEntries({
      query: "画布",
      pages,
      isDesktop: true,
      localMcps: runningMcps,
    });
    expect(byCanvas.mcps.map((m) => m.mcp.server)).toEqual(["sololab_canvas"]);

    const byBrowser = filterMentionEntries({
      query: "浏览器",
      pages,
      isDesktop: true,
      localMcps: runningMcps,
    });
    expect(byBrowser.mcps.map((m) => m.mcp.server)).toEqual(["sololab_browser"]);

    const withExtra = filterMentionEntries({
      query: "calendar",
      pages,
      isDesktop: true,
      localMcps: [
        ...runningMcps,
        { name: "sololab_calendar", running: true, url: "http://127.0.0.1:47828/mcp" },
      ],
    });
    expect(withExtra.mcps.map((m) => m.mcp.server)).toEqual(["sololab_calendar"]);
  });

  it("编码 <sololab_mentions> 指令块后可完整还原标签并干净剥离提示词正文", () => {
    const mentions: CodingMention[] = [
      { kind: "mcp", server: "sololab_memory", label: "个人记忆" },
      { kind: "mcp", server: "sololab_canvas", label: "画布" },
      { kind: "mcp", server: "sololab_browser", label: "浏览器" },
      { kind: "note", id: "page-42", title: "发布清单", icon: "🚀", trail: "SoloLab" },
      { kind: "canvas", id: "canvas-7", title: "系统架构图" },
    ];
    const block = formatMentionsPromptBlock(mentions);
    expect(block).toContain("sololab_memory");
    expect(block).toContain("sololab_canvas");
    expect(block).toContain("sololab_browser");
    expect(block).toContain("sololab_notes");
    expect(block).toContain('id: "page-42"');
    expect(block).toContain("canvas_read");
    expect(block).toContain('id: "canvas-7"');

    const combined = `请核对并记住我的发版习惯\n${block}`;
    expect(stripInjectedMentionsText(combined)).toBe("请核对并记住我的发版习惯");
    expect(extractInjectedMentions(combined)).toEqual(mentions);

    // 流式分片尚未闭合时也不把标签露在气泡里
    expect(stripInjectedMentionsText('正文\n<sololab_mentions>\n[{"kind":"mcp"')).toBe("正文");
  });
});
