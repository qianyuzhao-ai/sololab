const TARGET_SAMPLE_RATE = 16_000;
const PCM_STREAM_CHUNK_SAMPLES = 1600; // 100ms @ 16kHz
const VAD_FRAME_MS = 20;
const VAD_ONSET_MS = 100;
const VAD_TAIL_KEEP_MS = 200;
const VAD_MIN_FLUSH_SPEECH_MS = 200;
const MIN_RECORDING_MS = 250;

function mergeFloat32Chunks(chunks: readonly Float32Array[], maxSamples?: number): Float32Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const targetLength = maxSamples !== undefined ? Math.min(total, maxSamples) : total;
  const merged = new Float32Array(targetLength);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset >= targetLength) break;
    const take = Math.min(chunk.length, targetLength - offset);
    merged.set(take === chunk.length ? chunk : chunk.subarray(0, take), offset);
    offset += take;
  }
  return merged;
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i] ?? 0;
    sum += sample * sample;
  }
  return Math.sqrt(sum / samples.length);
}

/**
 * 将任意采样率的单声道 Float32 PCM 线性重采样为 16kHz 16-bit signed PCM。
 */
export function downsampleTo16k(
  samples: Float32Array,
  inputSampleRate: number,
  targetSampleRate = TARGET_SAMPLE_RATE,
): Int16Array {
  if (samples.length === 0) return new Int16Array(0);
  if (inputSampleRate === targetSampleRate) {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
      out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Int16Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const srcIndex = i * ratio;
    const low = Math.floor(srcIndex);
    const high = Math.min(low + 1, samples.length - 1);
    const weight = srcIndex - low;
    const interpolated = (samples[low] ?? 0) * (1 - weight) + (samples[high] ?? 0) * weight;
    const clamped = Math.max(-1, Math.min(1, interpolated));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

/**
 * 将 16-bit 单声道 PCM 封装为标准 44 字节 WAV 头并编码为 Base64。
 */
export function encodeWavBase64(pcm16: Int16Array, sampleRate = TARGET_SAMPLE_RATE): string {
  const dataByteLength = pcm16.byteLength;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate = sampleRate * channels * 2
  view.setUint16(32, 2, true); // block align = channels * 2
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, "data");
  view.setUint32(40, dataByteLength, true);

  const bytes = new Uint8Array(buffer);
  bytes.set(new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength), 44);

  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export type VadSegmenterOptions = {
  sampleRate: number;
  silenceMs?: number;
  minSpeechMs?: number;
  preRollMs?: number;
  maxUtteranceMs?: number;
};

/**
 * 本地自适应静音检测（VAD）分段器：
 * 说话停顿超过 silenceMs 时切出完整一句话（附带前置缓冲防止丢首字），继续说话则开启下一段。
 */
export class VadSegmenter {
  private readonly sampleRate: number;
  private readonly silenceMs: number;
  private readonly minSpeechMs: number;
  private readonly preRollMaxSamples: number;
  private readonly maxUtteranceMs: number;
  private readonly frameSamples: number;

  private noiseFloor = 0.008;
  private speaking = false;
  private hasEmittedAny = false;

  private remainder: Float32Array | null = null;
  private preRollChunks: Float32Array[] = [];
  private preRollSamples = 0;
  private onsetChunks: Float32Array[] = [];
  private onsetMs = 0;
  private utteranceChunks: Float32Array[] = [];
  private utteranceSamples = 0;
  private speechActiveSamples = 0;
  private silenceRunMs = 0;
  private utteranceTotalMs = 0;

  private rawFallbackChunks: Float32Array[] = [];
  private rawFallbackSamples = 0;

  constructor(options: VadSegmenterOptions) {
    this.sampleRate = Math.max(1, options.sampleRate);
    this.silenceMs = options.silenceMs ?? 750;
    this.minSpeechMs = options.minSpeechMs ?? 350;
    this.preRollMaxSamples = Math.round(this.sampleRate * ((options.preRollMs ?? 300) / 1000));
    this.maxUtteranceMs = options.maxUtteranceMs ?? 25_000;
    this.frameSamples = Math.max(1, Math.round(this.sampleRate * (VAD_FRAME_MS / 1000)));
  }

  push(samples: Float32Array): Float32Array[] {
    if (samples.length === 0) return [];
    if (!this.hasEmittedAny) {
      this.rawFallbackChunks.push(samples);
      this.rawFallbackSamples += samples.length;
    }

    const input = this.remainder ? mergeFloat32Chunks([this.remainder, samples]) : samples;
    this.remainder = null;

    const emitted: Float32Array[] = [];
    let offset = 0;
    while (offset + this.frameSamples <= input.length) {
      const frame = input.subarray(offset, offset + this.frameSamples);
      const segment = this.processFrame(frame);
      if (segment) emitted.push(segment);
      offset += this.frameSamples;
    }
    if (offset < input.length) {
      this.remainder = input.slice(offset);
    }
    return emitted;
  }

  flush(): Float32Array | null {
    if (this.remainder && this.remainder.length > 0) {
      const tail = this.remainder;
      this.remainder = null;
      const segment = this.processFrame(tail);
      if (segment) {
        this.resetState();
        return segment;
      }
    }

    if (this.speaking) {
      const speechMs = (this.speechActiveSamples / this.sampleRate) * 1000;
      if (speechMs >= VAD_MIN_FLUSH_SPEECH_MS) {
        const segment = this.takeUtterance(true);
        this.hasEmittedAny = true;
        this.rawFallbackChunks = [];
        this.rawFallbackSamples = 0;
        this.resetState();
        return segment;
      }
    }

    if (!this.hasEmittedAny) {
      const totalMs = (this.rawFallbackSamples / this.sampleRate) * 1000;
      if (totalMs >= MIN_RECORDING_MS) {
        const segment = mergeFloat32Chunks(this.rawFallbackChunks);
        this.rawFallbackChunks = [];
        this.rawFallbackSamples = 0;
        this.resetState();
        return segment;
      }
    }

    this.resetState();
    return null;
  }

  private processFrame(frame: Float32Array): Float32Array | null {
    const frameCopy = frame.slice();
    const frameMs = (frameCopy.length / this.sampleRate) * 1000;
    const rms = computeRms(frameCopy);

    const startThreshold = Math.max(0.015, this.noiseFloor * 2.8);
    const continueThreshold = Math.max(0.01, this.noiseFloor * 1.8);

    if (!this.speaking) {
      if (rms >= startThreshold) {
        this.onsetChunks.push(frameCopy);
        this.onsetMs += frameMs;
        if (this.onsetMs >= VAD_ONSET_MS) {
          this.speaking = true;
          this.utteranceChunks = [...this.preRollChunks, ...this.onsetChunks];
          this.utteranceSamples = this.preRollSamples;
          for (const chunk of this.onsetChunks) this.utteranceSamples += chunk.length;
          this.speechActiveSamples = this.utteranceSamples;
          this.silenceRunMs = 0;
          this.utteranceTotalMs = (this.utteranceSamples / this.sampleRate) * 1000;
          this.preRollChunks = [];
          this.preRollSamples = 0;
          this.onsetChunks = [];
          this.onsetMs = 0;
        }
        return null;
      }

      if (this.onsetChunks.length > 0) {
        for (const chunk of this.onsetChunks) this.pushPreRoll(chunk);
        this.onsetChunks = [];
        this.onsetMs = 0;
      }
      this.noiseFloor = Math.min(0.03, Math.max(0.003, this.noiseFloor * 0.95 + rms * 0.05));
      this.pushPreRoll(frameCopy);
      return null;
    }

    this.utteranceChunks.push(frameCopy);
    this.utteranceSamples += frameCopy.length;
    this.utteranceTotalMs += frameMs;

    if (rms >= continueThreshold) {
      this.silenceRunMs = 0;
      this.speechActiveSamples = this.utteranceSamples;
    } else {
      this.silenceRunMs += frameMs;
    }

    const speechMs = (this.speechActiveSamples / this.sampleRate) * 1000;
    const hitSilence = this.silenceRunMs >= this.silenceMs && speechMs >= this.minSpeechMs;
    const hitMaxLength = this.utteranceTotalMs >= this.maxUtteranceMs;
    if (!hitSilence && !hitMaxLength) return null;

    const segment = this.takeUtterance(hitSilence);
    this.hasEmittedAny = true;
    this.rawFallbackChunks = [];
    this.rawFallbackSamples = 0;
    this.resetUtterance();
    return segment;
  }

  private pushPreRoll(chunk: Float32Array): void {
    if (this.preRollMaxSamples <= 0) return;
    this.preRollChunks.push(chunk);
    this.preRollSamples += chunk.length;
    while (this.preRollSamples > this.preRollMaxSamples && this.preRollChunks.length > 0) {
      const dropped = this.preRollChunks.shift();
      if (dropped) this.preRollSamples -= dropped.length;
    }
  }

  private takeUtterance(trimTrailingSilence: boolean): Float32Array {
    if (!trimTrailingSilence) {
      return mergeFloat32Chunks(this.utteranceChunks);
    }
    const tailKeepSamples = Math.round(this.sampleRate * (VAD_TAIL_KEEP_MS / 1000));
    const maxSamples = Math.min(this.utteranceSamples, this.speechActiveSamples + tailKeepSamples);
    return mergeFloat32Chunks(this.utteranceChunks, maxSamples);
  }

  private resetUtterance(): void {
    this.speaking = false;
    this.utteranceChunks = [];
    this.utteranceSamples = 0;
    this.speechActiveSamples = 0;
    this.silenceRunMs = 0;
    this.utteranceTotalMs = 0;
  }

  private resetState(): void {
    this.resetUtterance();
    this.preRollChunks = [];
    this.preRollSamples = 0;
    this.onsetChunks = [];
    this.onsetMs = 0;
  }
}

export type VoiceRecorderSegment = {
  audioBase64: string;
  durationMs: number;
};

export type VoiceRecorderStartOptions = {
  onSegment?: (segment: VoiceRecorderSegment) => void;
  onPcmChunk?: (pcm16Bytes: Uint8Array) => void;
};

export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private muteGain: GainNode | null = null;

  private chunks: Float32Array[] = [];
  private totalSamples = 0;
  private sampleRate = TARGET_SAMPLE_RATE;

  private vad: VadSegmenter | null = null;
  private onSegmentCallback: ((segment: VoiceRecorderSegment) => void) | null = null;
  private onPcmChunkCallback: ((pcm16Bytes: Uint8Array) => void) | null = null;
  private pcmBuffer = new Int16Array(0);

  async start(options?: VoiceRecorderStartOptions): Promise<void> {
    this.cleanup();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("当前环境不支持麦克风录音");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    const context = new AudioContext();
    if (context.state === "suspended") await context.resume();

    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    const muteGain = context.createGain();
    muteGain.gain.value = 0;

    this.chunks = [];
    this.totalSamples = 0;
    this.sampleRate = context.sampleRate;
    this.pcmBuffer = new Int16Array(0);
    this.onSegmentCallback = options?.onSegment ?? null;
    this.onPcmChunkCallback = options?.onPcmChunk ?? null;
    this.vad = this.onSegmentCallback ? new VadSegmenter({ sampleRate: context.sampleRate }) : null;

    processor.onaudioprocess = (event) => {
      const channel = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(channel.length);
      copy.set(channel);
      this.totalSamples += copy.length;

      if (this.onPcmChunkCallback) {
        const resampled = downsampleTo16k(copy, this.sampleRate, TARGET_SAMPLE_RATE);
        this.pushPcmSamples(resampled);
        return;
      }

      if (this.vad && this.onSegmentCallback) {
        const segments = this.vad.push(copy);
        for (const segment of segments) {
          this.onSegmentCallback(this.encodeSegment(segment));
        }
        return;
      }

      this.chunks.push(copy);
    };

    source.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(context.destination);

    this.stream = stream;
    this.context = context;
    this.source = source;
    this.processor = processor;
    this.muteGain = muteGain;
  }

  stop(): { audioBase64: string; durationMs: number } {
    const sampleRate = this.sampleRate;
    const total = this.totalSamples;
    const durationMs = sampleRate > 0 ? Math.round((total / sampleRate) * 1000) : 0;

    if (this.onPcmChunkCallback) {
      if (this.pcmBuffer.length > 0) {
        this.emitPcmSlice(this.pcmBuffer);
        this.pcmBuffer = new Int16Array(0);
      }
      this.cleanup();
      return { audioBase64: "", durationMs };
    }

    if (this.vad) {
      const tail = this.vad.flush();
      this.cleanup();
      if (!tail || tail.length === 0) {
        return { audioBase64: "", durationMs };
      }
      return this.encodeSegment(tail);
    }

    const merged = mergeFloat32Chunks(this.chunks);
    this.cleanup();

    if (total === 0 || durationMs < MIN_RECORDING_MS) {
      return { audioBase64: "", durationMs };
    }
    return this.encodeSegment(merged);
  }

  cancel(): void {
    this.cleanup();
  }

  private encodeSegment(samples: Float32Array): VoiceRecorderSegment {
    const durationMs =
      this.sampleRate > 0 ? Math.round((samples.length / this.sampleRate) * 1000) : 0;
    const pcm16 = downsampleTo16k(samples, this.sampleRate, TARGET_SAMPLE_RATE);
    return {
      audioBase64: encodeWavBase64(pcm16, TARGET_SAMPLE_RATE),
      durationMs,
    };
  }

  private pushPcmSamples(samples: Int16Array): void {
    if (samples.length === 0) return;
    const combined = new Int16Array(this.pcmBuffer.length + samples.length);
    combined.set(this.pcmBuffer, 0);
    combined.set(samples, this.pcmBuffer.length);

    let offset = 0;
    while (offset + PCM_STREAM_CHUNK_SAMPLES <= combined.length) {
      this.emitPcmSlice(combined.subarray(offset, offset + PCM_STREAM_CHUNK_SAMPLES));
      offset += PCM_STREAM_CHUNK_SAMPLES;
    }
    this.pcmBuffer = combined.slice(offset);
  }

  private emitPcmSlice(slice: Int16Array): void {
    if (!this.onPcmChunkCallback || slice.length === 0) return;
    const bytes = new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength).slice();
    this.onPcmChunkCallback(bytes);
  }

  private cleanup(): void {
    if (this.processor) {
      this.processor.onaudioprocess = null;
      this.processor.disconnect();
      this.processor = null;
    }
    this.source?.disconnect();
    this.source = null;
    this.muteGain?.disconnect();
    this.muteGain = null;
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.context) {
      void this.context.close().catch(() => {});
      this.context = null;
    }
    this.chunks = [];
    this.totalSamples = 0;
    this.vad = null;
    this.onSegmentCallback = null;
    this.onPcmChunkCallback = null;
    this.pcmBuffer = new Int16Array(0);
  }
}
