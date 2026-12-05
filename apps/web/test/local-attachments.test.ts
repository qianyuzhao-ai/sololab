import { describe, expect, it } from "vitest";
import {
  extractLocalAttachments,
  formatLocalAttachmentsPromptBlock,
  stripLocalAttachmentsText,
} from "../src/lib/coding/local-attachments.ts";

describe("local-attachments 本地文件与文件夹附件编码与还原", () => {
  it("支持新格式 <sololab_attachments> 往返编码、提取与正文剥离", () => {
    const block = formatLocalAttachmentsPromptBlock([
      { path: "/Users/hugo/Videos/面试讲故事.mp4", name: "面试讲故事.mp4", kind: "file" },
      { path: "/Users/hugo/Developer/sololab", name: "sololab", kind: "folder" },
    ]);
    expect(block).toContain("<sololab_attachments>");
    expect(block).toContain('本地文件和文件夹：\n"/Users/hugo/Videos/面试讲故事.mp4"');
    expect(block).toContain('"/Users/hugo/Developer/sololab"');

    const joined = `帮我总结这个视频的核心要点\n${block}`;
    expect(extractLocalAttachments(joined)).toEqual([
      { path: "/Users/hugo/Videos/面试讲故事.mp4", name: "面试讲故事.mp4", kind: "file" },
      { path: "/Users/hugo/Developer/sololab", name: "sololab", kind: "folder" },
    ]);
    expect(stripLocalAttachmentsText(joined)).toBe("帮我总结这个视频的核心要点");
  });

  it("兼容重放拼接时无换行的 <sololab_attachments> 与未闭合半截流", () => {
    const block = formatLocalAttachmentsPromptBlock([
      { path: "/tmp/demo.mp4", name: "demo.mp4", kind: "file" },
    ]);
    const concatenated = `总结一下${block}`;
    expect(extractLocalAttachments(concatenated)).toEqual([
      { path: "/tmp/demo.mp4", name: "demo.mp4", kind: "file" },
    ]);
    expect(stripLocalAttachmentsText(concatenated)).toBe("总结一下");

    expect(stripLocalAttachmentsText('前半句\n<sololab_attachments>\n[{"path":"/tmp/a')).toBe(
      "前半句",
    );
  });

  it("兼容旧版纯文本『本地文件和文件夹：』格式，能提取视频路径并从正文剥离", () => {
    const videoPath = "/Users/hugo/我的云端硬盘/笔记/面试中讲故事的能力很重要！ #面....mp4";
    const legacy = `把这个视频总结出来。\n本地文件和文件夹：\n${JSON.stringify(videoPath)}`;
    expect(extractLocalAttachments(legacy)).toEqual([
      {
        path: videoPath,
        name: "面试中讲故事的能力很重要！ #面....mp4",
        kind: "file",
      },
    ]);
    expect(stripLocalAttachmentsText(legacy)).toBe("把这个视频总结出来。");

    // 历史重放时如果用户正文与旧附件块直接拼在一起（无换行）也能正常识别。
    const legacyNoNewline = `把这个视频总结出来。本地文件和文件夹：\n${JSON.stringify(videoPath)}`;
    expect(extractLocalAttachments(legacyNoNewline)).toHaveLength(1);
    expect(stripLocalAttachmentsText(legacyNoNewline)).toBe("把这个视频总结出来。");
  });

  it("不会误伤普通聊天里恰好提到『本地文件和文件夹：』的非路径文本", () => {
    const prose = '说明一下本地文件和文件夹：\n"不是路径的普通引用"';
    expect(extractLocalAttachments(prose)).toEqual([]);
    expect(stripLocalAttachmentsText(prose)).toBe(prose);
  });
});
