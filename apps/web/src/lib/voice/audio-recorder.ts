import { t } from "../i18n/index.ts";

const TARGET_SAMPLE_RATE = 16_000;
const PCM_STREAM_CHUNK_SAMPLES = 1600; // 100ms @ 16kHz
const WORKLET_PROCESSOR_NAME = "voice-pcm-processor";
const WORKLET_MODULE_PATH = "/voice-pcm-worklet.js";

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

export type VoiceRecorderStartOptions = {
  onPcmChunk: (pcm16Bytes: Uint8Array) => void;
};

/**
 * 麦克风实时 PCM 流采集器：
 * 优先使用独立音频线程的 AudioWorkletNode，避免界面渲染卡顿时丢帧；
 * 若运行环境不支持 AudioWorklet，再自动回退到 ScriptProcessorNode。
 */
export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private fallbackProcessor: ScriptProcessorNode | null = null;
  private muteGain: GainNode | null = null;

  private totalSamples = 0;
  private sampleRate = TARGET_SAMPLE_RATE;
  private onPcmChunkCallback: ((pcm16Bytes: Uint8Array) => void) | null = null;
  private pcmBuffer = new Int16Array(0);

  async start(options: VoiceRecorderStartOptions): Promise<void> {
    this.cleanup();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(t("voice.error.unsupportedEnv"));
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
    try {
      if (context.state === "suspended") await context.resume();

      const source = context.createMediaStreamSource(stream);
      const muteGain = context.createGain();
      muteGain.gain.value = 0;

      this.totalSamples = 0;
      this.sampleRate = context.sampleRate;
      this.pcmBuffer = new Int16Array(0);
      this.onPcmChunkCallback = options.onPcmChunk;

      const handleFloatChunk = (samples: Float32Array) => {
        if (!this.onPcmChunkCallback || samples.length === 0) return;
        this.totalSamples += samples.length;
        const resampled = downsampleTo16k(samples, this.sampleRate, TARGET_SAMPLE_RATE);
        this.pushPcmSamples(resampled);
      };

      const workletNode = await this.tryCreateWorkletNode(context, handleFloatChunk);
      if (workletNode) {
        source.connect(workletNode);
        workletNode.connect(muteGain);
        this.workletNode = workletNode;
      } else {
        const processor = context.createScriptProcessor(4096, 1, 1);
        processor.onaudioprocess = (event) => {
          const channel = event.inputBuffer.getChannelData(0);
          handleFloatChunk(new Float32Array(channel));
        };
        source.connect(processor);
        processor.connect(muteGain);
        this.fallbackProcessor = processor;
      }

      muteGain.connect(context.destination);

      this.stream = stream;
      this.context = context;
      this.source = source;
      this.muteGain = muteGain;
    } catch (error) {
      for (const track of stream.getTracks()) track.stop();
      void context.close().catch(() => {});
      this.cleanup();
      throw error;
    }
  }

  stop(): { durationMs: number } {
    const durationMs =
      this.sampleRate > 0 ? Math.round((this.totalSamples / this.sampleRate) * 1000) : 0;

    if (this.pcmBuffer.length > 0) {
      this.emitPcmSlice(this.pcmBuffer);
      this.pcmBuffer = new Int16Array(0);
    }
    this.cleanup();
    return { durationMs };
  }

  cancel(): void {
    this.cleanup();
  }

  private async tryCreateWorkletNode(
    context: AudioContext,
    onSamples: (samples: Float32Array) => void,
  ): Promise<AudioWorkletNode | null> {
    if (typeof AudioWorkletNode === "undefined" || !context.audioWorklet?.addModule) {
      return null;
    }
    try {
      const moduleUrl = new URL(WORKLET_MODULE_PATH, window.location.origin).href;
      await context.audioWorklet.addModule(moduleUrl);
      const node = new AudioWorkletNode(context, WORKLET_PROCESSOR_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
      });
      node.port.onmessage = (event) => {
        if (event.data instanceof Float32Array) {
          onSamples(event.data);
        }
      };
      return node;
    } catch {
      return null;
    }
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
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.fallbackProcessor) {
      this.fallbackProcessor.onaudioprocess = null;
      this.fallbackProcessor.disconnect();
      this.fallbackProcessor = null;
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
    this.totalSamples = 0;
    this.onPcmChunkCallback = null;
    this.pcmBuffer = new Int16Array(0);
  }
}
