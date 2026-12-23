// Turns the microphone into 16 kHz, 16-bit sound in pieces of a tenth of a second.
registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / 16000; this.sum = 0; this.n = 0; this.at = 0; this.out = new Int16Array(1600); this.k = 0; }
  process(inputs) {
    const x = inputs[0][0], len = x ? x.length : 128;
    for (let i = 0; i < len; i++) {
      this.sum += x ? x[i] : 0; this.n++; this.at++;
      if (this.at >= this.step) { this.at -= this.step; const v = Math.max(-1, Math.min(1, this.sum / this.n)); this.out[this.k++] = v * 32767; this.sum = this.n = 0; if (this.k === 1600) { this.port.postMessage(this.out.slice().buffer); this.k = 0; } }
    }
    return true;
  }
});
