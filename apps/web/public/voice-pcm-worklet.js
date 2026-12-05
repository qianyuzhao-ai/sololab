/**
 * 独立音频线程里的 PCM 采集器：把 128 帧一次的音频块攒到约 2048 采样再发回主线程，
 * 避免主线程渲染页面时丢帧，也减少线程间 postMessage 频率。
 */
const CHUNK_SAMPLES = 2048;

class VoicePcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(CHUNK_SAMPLES);
    this.offset = 0;
    this.port.onmessage = (event) => {
      if (event.data === "flush") {
        this.flush();
      }
    };
  }

  flush() {
    if (this.offset === 0) return;
    const slice = this.buffer.slice(0, this.offset);
    this.offset = 0;
    this.port.postMessage(slice, [slice.buffer]);
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel || channel.length === 0) return true;

    let read = 0;
    while (read < channel.length) {
      const copyCount = Math.min(channel.length - read, CHUNK_SAMPLES - this.offset);
      this.buffer.set(channel.subarray(read, read + copyCount), this.offset);
      this.offset += copyCount;
      read += copyCount;
      if (this.offset >= CHUNK_SAMPLES) {
        this.flush();
      }
    }
    return true;
  }
}

registerProcessor("voice-pcm-processor", VoicePcmProcessor);
