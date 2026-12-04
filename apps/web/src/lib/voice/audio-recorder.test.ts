import { describe, expect, it } from "vitest";
import { downsampleTo16k, encodeWavBase64 } from "./audio-recorder.ts";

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
