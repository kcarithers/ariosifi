// AudioWorklet processors. Loaded once per AudioContext via audioWorklet.addModule().

// Continuous DC-free colored noise (SND-01): no loop, so no seam and no repetition.
class NoiseProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.color = (options.processorOptions && options.processorOptions.color) || 'brown';
    this.state = [0, 0].map(() => ({ b: [0, 0, 0, 0, 0, 0, 0], brown: 0, dcx: 0, dcy: 0 }));
  }
  process(_inputs, outputs) {
    const out = outputs[0];
    for (let c = 0; c < out.length; c++) {
      const ch = out[c];
      const s = this.state[c] || this.state[0];
      for (let i = 0; i < ch.length; i++) {
        const w = Math.random() * 2 - 1;
        let y;
        if (this.color === 'pink') {
          // Paul Kellet's refined pink filter
          const b = s.b;
          b[0] = 0.99886 * b[0] + w * 0.0555179;
          b[1] = 0.99332 * b[1] + w * 0.0750759;
          b[2] = 0.969 * b[2] + w * 0.153852;
          b[3] = 0.8665 * b[3] + w * 0.3104856;
          b[4] = 0.55 * b[4] + w * 0.5329522;
          b[5] = -0.7616 * b[5] - w * 0.016898;
          y = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362) * 0.11;
          b[6] = w * 0.115926;
        } else {
          // leaky integrator keeps brown noise bounded
          s.brown = (s.brown + 0.02 * w) / 1.02;
          y = s.brown * 3.5;
        }
        // one-pole DC blocker
        const dc = y - s.dcx + 0.9995 * s.dcy;
        s.dcx = y;
        s.dcy = dc;
        ch[i] = dc;
      }
    }
    return true;
  }
}
registerProcessor('stillwave-noise', NoiseProcessor);

// Output meter for tests and status: peak, clipped samples, and silent stretches while audio is expected.
class MeterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.reset();
    this.port.onmessage = (e) => {
      if (e.data === 'reset') this.reset();
      if (e.data === 'read') this.port.postMessage(this.stats());
    };
  }
  reset() {
    this.peak = 0;
    this.clipped = 0;
    this.blocks = 0;
    this.silentBlocks = 0;
    this.longestSilenceBlocks = 0;
    this.run = 0;
    this.maxStep = 0;
    this.last = 0;
  }
  stats() {
    const blockSec = 128 / sampleRate;
    return {
      peak: this.peak,
      clipped: this.clipped,
      seconds: this.blocks * blockSec,
      silentSeconds: this.silentBlocks * blockSec,
      longestSilenceSec: this.longestSilenceBlocks * blockSec,
      maxStep: this.maxStep,
    };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let sum = 0;
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      const a = Math.abs(v);
      if (a > this.peak) this.peak = a;
      if (a >= 0.999) this.clipped++;
      const step = Math.abs(v - this.last);
      if (step > this.maxStep) this.maxStep = step;
      this.last = v;
      sum += v * v;
    }
    this.blocks++;
    const rms = Math.sqrt(sum / ch.length);
    if (rms < 1e-4) {
      this.silentBlocks++;
      this.run++;
      if (this.run > this.longestSilenceBlocks) this.longestSilenceBlocks = this.run;
    } else this.run = 0;
    return true;
  }
}
registerProcessor('stillwave-meter', MeterProcessor);
