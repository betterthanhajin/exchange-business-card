// Batch mono samples off the main thread. Leave the output silent.
class WavecardInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(4096);
    this.offset = 0;
  }

  process(inputs) {
    const samples = inputs[0][0];
    if (!samples) return true;
    for (let start = 0; start < samples.length; ) {
      const count = Math.min(this.buffer.length - this.offset, samples.length - start);
      this.buffer.set(samples.subarray(start, start + count), this.offset);
      this.offset += count;
      start += count;
      if (this.offset === this.buffer.length) {
        this.port.postMessage(this.buffer, [this.buffer.buffer]);
        this.buffer = new Float32Array(4096);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor("wavecard-input", WavecardInput);
