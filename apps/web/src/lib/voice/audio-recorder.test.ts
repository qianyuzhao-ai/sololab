import { describe, expect, it } from "vitest";
import { downsampleTo16k, encodeWavBase64, VadSegmenter } from "./audio-recorder.ts";
import { composeVoiceDraft, joinVoiceSegments } from "./use-voice-input.ts";

function makeChunk(sampleRate: number, durationMs: number, amplitude: number): Float32Array {
  const length = Math.round((sampleRate * durationMs) / 1000);
  const out = new Float32Array(length);
  if (amplitude === 0) return out;
  for (let i = 0; i < length; i++) {
    out[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude;
  }
  return out;
}

describe("audio-recorder", () => {
  it("downsamples 48kHz audio to 16kHz PCM16", () => {
    const input = new Float32Array(480);
    for (let i = 0; i < input.length; i++) {
      input[i] = Math.sin((2 * Math.PI * i) / 48);
    }
    const pcm = downsampleTo16k(input, 48_000, 16_000);
    expect(pcm.length).toBe(160);
  });

  it("encodes valid 16kHz mono PCM WAV header as base64", () => {
    const pcm = new Int16Array([0, 1000, -1000, 32767, -32768]);
    const base64 = encodeWavBase64(pcm, 16_000);
    const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    const view = new DataView(bytes.buffer);

    expect(bytes.length).toBe(44 + pcm.byteLength);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe("WAVE");
    expect(String.fromCharCode(...bytes.slice(12, 16))).toBe("fmt ");
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16_000); // sampleRate
    expect(view.getUint16(34, true)).toBe(16); // bitsPerSample
    expect(String.fromCharCode(...bytes.slice(36, 40))).toBe("data");
    expect(view.getUint32(40, true)).toBe(pcm.byteLength);
  });
});

describe("VadSegmenter", () => {
  const sampleRate = 16_000;

  it("splits utterances on silence pause with pre-roll and continues listening for subsequent speech", () => {
    const vad = new VadSegmenter({ sampleRate, silenceMs: 750, minSpeechMs: 350, preRollMs: 300 });
    const segments: Float32Array[] = [];

    // 400ms 环境底噪（用于提供前置缓冲）
    segments.push(...vad.push(makeChunk(sampleRate, 400, 0.002)));
    expect(segments).toHaveLength(0);

    // 第一句说话 600ms，停顿 800ms
    segments.push(...vad.push(makeChunk(sampleRate, 600, 0.12)));
    expect(segments).toHaveLength(0);
    segments.push(...vad.push(makeChunk(sampleRate, 800, 0.002)));
    expect(segments).toHaveLength(1);
    // 包含 300ms 前置缓冲 + 600ms 语音 + 200ms 尾缓冲（约 1100ms）
    expect(segments[0]?.length).toBeGreaterThanOrEqual(sampleRate * 0.9);

    // 停顿后再继续说第二句 500ms + 停顿 800ms
    segments.push(...vad.push(makeChunk(sampleRate, 500, 0.14)));
    segments.push(...vad.push(makeChunk(sampleRate, 800, 0.002)));
    expect(segments).toHaveLength(2);
    expect(vad.flush()).toBeNull();
  });

  it("does not emit during pure silence", () => {
    const vad = new VadSegmenter({ sampleRate });
    expect(vad.push(makeChunk(sampleRate, 2000, 0.001))).toHaveLength(0);
  });

  it("falls back to full buffer on flush when voice was too quiet to trigger auto-segmentation", () => {
    const vad = new VadSegmenter({ sampleRate });
    const quiet = makeChunk(sampleRate, 600, 0.009);
    expect(vad.push(quiet)).toHaveLength(0);
    const flushed = vad.flush();
    expect(flushed).not.toBeNull();
    expect(flushed?.length).toBe(quiet.length);
  });

  it("forces segment split when continuous speech hits maxUtteranceMs", () => {
    const vad = new VadSegmenter({
      sampleRate,
      maxUtteranceMs: 1000,
      preRollMs: 100,
      silenceMs: 750,
    });
    const segments = vad.push(makeChunk(sampleRate, 1300, 0.15));
    expect(segments).toHaveLength(1);
    expect(segments[0]?.length).toBeGreaterThanOrEqual(sampleRate);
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
});
