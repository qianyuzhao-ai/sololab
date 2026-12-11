import type { ContentBlock } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import { transformMarkdownUrl } from "../../components/markdown.tsx";
import {
  extractToolCallSupplementaryImages,
  hasToolCallImages,
  imageMimeFromPath,
  isSafeDataImageUrl,
  isSafeImageSrc,
  normalizePosixPath,
  resolveContentBlockImage,
  resolveLocalFilePath,
} from "./media.ts";
import type { AgentToolCallItem } from "./session-reducer.ts";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2m8AAAAASUVORK5CYII=";

function makeToolCall(overrides: Partial<AgentToolCallItem> = {}): AgentToolCallItem {
  return {
    id: "tool-1",
    type: "toolCall",
    toolCallId: "call-1",
    title: "Read file",
    kind: "read",
    status: "completed",
    content: [],
    locations: [],
    ...overrides,
  };
}

describe("coding media 解析工具", () => {
  it("规范化路径与识别图片 MIME", () => {
    expect(normalizePosixPath("/tmp//vim_frames/./probe/../probe/p_01.jpg")).toBe(
      "/tmp/vim_frames/probe/p_01.jpg",
    );
    expect(imageMimeFromPath("/tmp/p_01_1.5s.jpg")).toBe("image/jpeg");
    expect(imageMimeFromPath("https://example.com/demo.PNG?w=800#top")).toBe("image/png");
    expect(imageMimeFromPath("/tmp/diagram.svg")).toBe("image/svg+xml");
    expect(imageMimeFromPath("/tmp/notes.md")).toBeUndefined();
  });

  it("安全图片地址校验放行合法图片协议并拦截危险协议", () => {
    expect(isSafeImageSrc(`data:image/png;base64,${TINY_PNG_BASE64}`)).toBe(true);
    expect(isSafeImageSrc("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).toBe(true);
    expect(isSafeImageSrc("blob:app://sololab/1234")).toBe(true);
    expect(isSafeImageSrc("https://example.com/a.webp")).toBe(true);
    expect(isSafeImageSrc("javascript:alert(1)")).toBe(false);
    expect(isSafeImageSrc("data:text/html;base64,PHNjcmlwdD4=")).toBe(false);
    expect(isSafeDataImageUrl("data:image/jpeg;base64,/9j/4AAQ")).toBe(true);
    expect(isSafeDataImageUrl("https://example.com/a.jpg")).toBe(false);
  });

  it("解析 file://、绝对路径与基于 baseDir 的相对路径", () => {
    expect(resolveLocalFilePath("file:///tmp/probe/%E5%9B%BE%201.png")).toBe("/tmp/probe/图 1.png");
    expect(resolveLocalFilePath("/tmp/vim_frames_rec3/probe/p_01_1.5s.jpg")).toBe(
      "/tmp/vim_frames_rec3/probe/p_01_1.5s.jpg",
    );
    expect(resolveLocalFilePath("./shots/frame.jpg", "/Users/hugo/repo")).toBe(
      "/Users/hugo/repo/shots/frame.jpg",
    );
    expect(resolveLocalFilePath("../shared/logo.svg", "/Users/hugo/repo/docs")).toBe(
      "/Users/hugo/repo/shared/logo.svg",
    );
    expect(resolveLocalFilePath("https://example.com/a.png", "/Users/hugo/repo")).toBeUndefined();
    expect(resolveLocalFilePath("relative.png")).toBeUndefined();
  });

  it("解析 ACP ContentBlock 中的 image、resource(blob/uri) 与 resource_link 图片", () => {
    const inlineBlock: ContentBlock = {
      type: "image",
      data: TINY_PNG_BASE64,
      mimeType: "image/png",
      uri: "/tmp/screenshot.png",
    };
    expect(resolveContentBlockImage(inlineBlock)).toEqual({
      kind: "src",
      src: `data:image/png;base64,${TINY_PNG_BASE64}`,
      title: "screenshot.png",
      description: "/tmp/screenshot.png",
    });

    const uriOnlyImage: ContentBlock = {
      type: "image",
      data: "",
      mimeType: "image/jpeg",
      uri: "file:///tmp/probe/p_01_1.5s.jpg",
    };
    expect(resolveContentBlockImage(uriOnlyImage)).toEqual({
      kind: "local",
      path: "/tmp/probe/p_01_1.5s.jpg",
      mimeType: "image/jpeg",
      title: "p_01_1.5s.jpg",
      description: "/tmp/probe/p_01_1.5s.jpg",
    });

    const blobResource: ContentBlock = {
      type: "resource",
      resource: {
        uri: "file:///tmp/chart.svg",
        mimeType: "image/svg+xml",
        blob: "PHN2Zz48L3N2Zz4=",
      },
    };
    expect(resolveContentBlockImage(blobResource)).toEqual({
      kind: "src",
      src: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      title: "chart.svg",
      description: "file:///tmp/chart.svg",
    });

    const linkBlock: ContentBlock = {
      type: "resource_link",
      name: "frame_01.jpg",
      uri: "/tmp/probe/frame_01.jpg",
    };
    expect(resolveContentBlockImage(linkBlock)).toEqual({
      kind: "local",
      path: "/tmp/probe/frame_01.jpg",
      mimeType: "image/jpeg",
      title: "frame_01.jpg",
      description: "/tmp/probe/frame_01.jpg",
    });

    const nonImageLink: ContentBlock = {
      type: "resource_link",
      name: "README.md",
      uri: "/tmp/README.md",
    };
    expect(resolveContentBlockImage(nonImageLink)).toBeUndefined();
  });

  it("复现截图场景：read_file 仅返回 Showing binary file 文本时，从 locations/rawInput 提取本地图片并去重", () => {
    const tool = makeToolCall({
      title: "File tmp/vim_frames_rec3/probe/p_01_1.5s.jpg",
      kind: "read",
      locations: [{ path: "/tmp/vim_frames_rec3/probe/p_01_1.5s.jpg" }],
      rawInput: { Path: "/tmp/vim_frames_rec3/probe/p_01_1.5s.jpg" },
      content: [
        {
          type: "content",
          content: {
            type: "text",
            text: "Showing binary file of type image/jpeg",
          },
        },
      ],
    });

    expect(hasToolCallImages(tool)).toBe(true);
    expect(extractToolCallSupplementaryImages(tool)).toEqual([
      {
        kind: "local",
        path: "/tmp/vim_frames_rec3/probe/p_01_1.5s.jpg",
        mimeType: "image/jpeg",
        title: "p_01_1.5s.jpg",
        description: "/tmp/vim_frames_rec3/probe/p_01_1.5s.jpg",
      },
    ]);
  });

  it("如果 content 已经显式下发了同路径图片，补充提取会自动去重", () => {
    const tool = makeToolCall({
      locations: [{ path: "/tmp/probe/p_01.jpg" }],
      content: [
        {
          type: "content",
          content: {
            type: "image",
            data: "",
            mimeType: "image/jpeg",
            uri: "/tmp/probe/p_01.jpg",
          },
        },
      ],
    });
    expect(extractToolCallSupplementaryImages(tool)).toEqual([]);
  });

  it("支持从 rawOutput 与 JSON 文本输出中提取内联图片和保存路径", () => {
    const tool = makeToolCall({
      kind: "other",
      rawOutput: {
        content: [{ type: "image", data: TINY_PNG_BASE64, mimeType: "image/png" }],
      },
      content: [
        {
          type: "content",
          content: {
            type: "text",
            text: JSON.stringify({ savedPath: "/tmp/out/preview.webp" }),
          },
        },
      ],
    });

    expect(extractToolCallSupplementaryImages(tool)).toEqual([
      {
        kind: "src",
        src: `data:image/png;base64,${TINY_PNG_BASE64}`,
        title: "Image",
        description: undefined,
      },
      {
        kind: "local",
        path: "/tmp/out/preview.webp",
        mimeType: "image/webp",
        title: "preview.webp",
        description: "/tmp/out/preview.webp",
      },
    ]);
  });

  it("跳过 delete 与 failed 工具，且对大段文件列表文本不做误报提取", () => {
    const deleted = makeToolCall({
      kind: "delete",
      locations: [{ path: "/tmp/old.png" }],
    });
    expect(extractToolCallSupplementaryImages(deleted)).toEqual([]);

    const failed = makeToolCall({
      status: "failed",
      rawInput: { path: "/tmp/missing.png" },
    });
    expect(extractToolCallSupplementaryImages(failed)).toEqual([]);

    const lsOutput = Array.from({ length: 10 }, (_, i) => `/tmp/frames/frame_${i}.png`).join("\n");
    const listTool = makeToolCall({
      kind: "execute",
      content: [{ type: "content", content: { type: "text", text: lsOutput } }],
    });
    expect(extractToolCallSupplementaryImages(listTool)).toEqual([]);
  });

  it("Markdown URL 过滤放行图片 src 的 file://、安全 data:image 与 blob:，拦截危险协议", () => {
    expect(transformMarkdownUrl("file:///tmp/probe/p_01.jpg", "src")).toBe(
      "file:///tmp/probe/p_01.jpg",
    );
    expect(transformMarkdownUrl("file:///etc/passwd", "src")).toBe("");
    expect(transformMarkdownUrl(`data:image/png;base64,${TINY_PNG_BASE64}`, "src")).toBe(
      `data:image/png;base64,${TINY_PNG_BASE64}`,
    );
    expect(transformMarkdownUrl("blob:app://sololab/abc", "src")).toBe("blob:app://sololab/abc");
    expect(transformMarkdownUrl("/tmp/probe/p_01.jpg", "src")).toBe("/tmp/probe/p_01.jpg");
    expect(transformMarkdownUrl("data:text/html;base64,PHNjcmlwdD4=", "src")).toBe("");
    expect(transformMarkdownUrl("javascript:alert(1)", "src")).toBe("");
    expect(transformMarkdownUrl("javascript:alert(1)", "href")).toBe("");
  });
});
