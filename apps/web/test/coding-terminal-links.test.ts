import { describe, expect, it } from "vitest";
import {
  extractBufferLineHttpLinks,
  extractTerminalHttpLinks,
  type TerminalBufferLineLike,
} from "../src/lib/coding/terminal-links.ts";

describe("extractTerminalHttpLinks", () => {
  it("识别终端输出里的本地与外网网址，自动剥离行尾标点", () => {
    const viteLine = "  ➜  Local:   http://localhost:5173/";
    expect(extractTerminalHttpLinks(viteLine)).toEqual([
      {
        url: "http://localhost:5173/",
        startIndex: viteLine.indexOf("http://"),
        endIndex: viteLine.length,
      },
    ]);

    const wrapped = "Ready on (http://127.0.0.1:3000/dashboard), press Ctrl+C to stop.";
    expect(extractTerminalHttpLinks(wrapped)).toEqual([
      {
        url: "http://127.0.0.1:3000/dashboard",
        startIndex: wrapped.indexOf("http://"),
        endIndex: wrapped.indexOf("),"),
      },
    ]);

    const balancedParen = "See https://en.wikipedia.org/wiki/URI_(scheme).";
    expect(extractTerminalHttpLinks(balancedParen)[0]?.url).toBe(
      "https://en.wikipedia.org/wiki/URI_(scheme)",
    );
  });

  it("含中文双宽字符时计算出的 xterm 列坐标不偏移", () => {
    // 模拟一行：「本地: http://localhost:5173」
    // 「本」(col 0-1, w=2)、「地」(col 2-3, w=2)、「:」(col 4, w=1)、「 」(col 5, w=1)，从 col 6 (1-based 为 7) 开始是 http...
    const url = "http://localhost:5173";
    const cells: { chars: string; width: number }[] = [
      { chars: "本", width: 2 },
      { chars: "", width: 0 },
      { chars: "地", width: 2 },
      { chars: "", width: 0 },
      { chars: ":", width: 1 },
      { chars: " ", width: 1 },
      ...[...url].map((ch) => ({ chars: ch, width: 1 })),
      { chars: " ", width: 1 },
    ];
    const fakeLine: TerminalBufferLineLike = {
      length: cells.length,
      getCell: (x) => {
        const item = cells[x];
        return item ? { getChars: () => item.chars, getWidth: () => item.width } : undefined;
      },
    };
    expect(extractBufferLineHttpLinks(fakeLine)).toEqual([
      {
        url,
        startCol: 7,
        endCol: 7 + url.length - 1,
      },
    ]);
  });
});
