import { describe, expect, it } from "vitest";
import { downsampleTo16k } from "./audio-recorder.ts";
import {
  buildVoiceRestoreSnapshot,
  composeVoiceDraft,
  joinVoiceSegments,
} from "./use-voice-input.ts";

describe("audio-recorder", () => {
  it("downsamples 48kHz audio to 16kHz PCM16", () => {
    const input = new Float32Array(480);
    for (let i = 0; i < input.length; i++) {
      input[i] = Math.sin((2 * Math.PI * i) / 48);
    }
    const pcm = downsampleTo16k(input, 48_000, 16_000);
    expect(pcm.length).toBe(160);
  });

  it("clamps out-of-range samples when sample rate already matches 16kHz", () => {
    const pcm = downsampleTo16k(new Float32Array([-1.5, 0, 1.5]), 16_000, 16_000);
    expect(Array.from(pcm)).toEqual([-32768, 0, 32767]);
  });
});

describe("voice draft composition", () => {
  it("joins segments with smart spacing between English words and punctuation", () => {
    expect(joinVoiceSegments(["Hello", "world"])).toBe("Hello world");
    expect(joinVoiceSegments(["你好", "world"])).toBe("你好world");
    expect(joinVoiceSegments(["Hello", "世界"])).toBe("Hello世界");
    expect(joinVoiceSegments(["First sentence.", "Second"])).toBe("First sentence. Second");
    expect(joinVoiceSegments(["", "仅一句", ""])).toBe("仅一句");
  });

  it("keeps leading done segments white and remaining segments gray, even when polishing completes out of order", () => {
    // 第一句完成（白） + 第二句正在转写（灰）
    const step1 = composeVoiceDraft("开头：", "。", [
      { id: "1", text: "第一句", state: "done" },
      { id: "2", text: "第二句草稿", state: "asr" },
    ]);
    expect(step1).toEqual({
      text: "开头：第一句第二句草稿。",
      cursor: "开头：第一句第二句草稿".length,
      pendingRange: {
        start: "开头：第一句".length,
        end: "开头：第一句第二句草稿".length,
      },
    });

    // 第二句先完成整理（done），但第一句仍在整理（polishing），pendingRange 仍需从第一句覆盖到末尾
    const outOfOrder = composeVoiceDraft("", "", [
      { id: "1", text: "Hello", state: "polishing" },
      { id: "2", text: "world", state: "done" },
    ]);
    expect(outOfOrder).toEqual({
      text: "Hello world",
      cursor: 11,
      pendingRange: { start: 0, end: 11 },
    });

    // 第一句也 done 后，pendingRange 收敛为 null；若前句 done 后句未 done 且中间有空格，灰区从空格开始
    const withSpace = composeVoiceDraft("", "", [
      { id: "1", text: "Hello", state: "done" },
      { id: "2", text: "world", state: "polishing" },
    ]);
    expect(withSpace).toEqual({
      text: "Hello world",
      cursor: 11,
      pendingRange: { start: "Hello".length, end: "Hello world".length },
    });

    const allDone = composeVoiceDraft("", "", [
      { id: "1", text: "Hello", state: "done" },
      { id: "2", text: "world", state: "done" },
    ]);
    expect(allDone).toEqual({
      text: "Hello world",
      cursor: 11,
      pendingRange: null,
    });
  });

  it("builds restore snapshot only when polish changed the raw ASR transcript", () => {
    const unchanged = buildVoiceRestoreSnapshot("前缀：", "！", [
      { id: "1", text: "帮我修一下", rawText: "帮我修一下", state: "done" },
    ]);
    expect(unchanged).toBeNull();

    const changed = buildVoiceRestoreSnapshot("前缀：", "！", [
      { id: "1", text: "帮我修一下", rawText: "嗯那个帮我修一下", state: "done" },
      { id: "2", text: "这个报错。", rawText: "呃这个报错", state: "done" },
    ]);
    expect(changed).toEqual({
      polishedText: "前缀：帮我修一下这个报错。！",
      rawText: "前缀：嗯那个帮我修一下呃这个报错！",
      rawCursor: "前缀：嗯那个帮我修一下呃这个报错".length,
    });
  });
});
