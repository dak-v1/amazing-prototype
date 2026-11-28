class GuideMicrophone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(1600);
    this.index = 0;
    this.offset = 0;
    this.port.onmessage = () => {
      this.flush();
      this.port.postMessage({ type: "flushed" });
    };
  }
  flush() {
    if (!this.index) return;
    const audio = this.samples.slice(0, this.index).buffer;
    this.port.postMessage({ type: "audio", audio }, [audio]);
    this.index = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    const stride = sampleRate / 16000;
    while (this.offset < channel.length) {
      const sample = Math.max(-1, Math.min(1, channel[Math.floor(this.offset)]));
      this.samples[this.index++] = sample < 0 ? sample * 32768 : sample * 32767;
      if (this.index === this.samples.length) this.flush();
      this.offset += stride;
    }
    this.offset -= channel.length;
    return true;
  }
}
registerProcessor("guide-microphone", GuideMicrophone);
