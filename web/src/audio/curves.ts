// Gain curves and safe automation helpers. Pure functions are unit tested in tests/curves.test.ts.

/** Slider position (0..1) to linear gain on a perceptual curve: 0 is silence, 1 is unity, 0.5 is about -18 dB. */
export function sliderToGain(pos: number, rangeDb = 48): number {
  const p = Math.min(1, Math.max(0, pos));
  if (p === 0) return 0;
  // dB-linear over the upper range, blended toward zero at the very bottom so 0 is true silence.
  const db = -rangeDb * (1 - p);
  const g = Math.pow(10, db / 20);
  const tail = Math.min(1, p / 0.05); // fade the last 5% of travel to silence
  return g * tail;
}

export function gainToDb(g: number): number {
  return g <= 0 ? -Infinity : 20 * Math.log10(g);
}

/** Equal-power crossfade curves with `n` points. Sum of squares stays at 1 so perceived level holds. */
export function equalPowerCurves(n: number): { fadeIn: Float32Array; fadeOut: Float32Array } {
  const fadeIn = new Float32Array(n);
  const fadeOut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 1 : i / (n - 1);
    fadeIn[i] = Math.sin((x * Math.PI) / 2);
    fadeOut[i] = Math.cos((x * Math.PI) / 2);
  }
  return { fadeIn, fadeOut };
}

/**
 * Move an AudioParam to `value` over `seconds` without a click, even if other automation is pending.
 * Avoids cancelAndHoldAtTime, which Firefox lacks.
 */
export function rampParam(ctx: BaseAudioContext, param: AudioParam, value: number, seconds = 0.08): void {
  const now = ctx.currentTime;
  const current = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
  param.linearRampToValueAtTime(value, now + Math.max(0.005, seconds));
}

/**
 * Heal a loop seam after decoding. Lossy codecs (AAC, Opus) code the end of the loop and the copy of it
 * in the lead-in slightly differently, so jumping from loopEnd back to loopStart can click on smooth
 * sounds such as fans and brown noise. Because the file's lead-in holds the same content as the end of
 * the loop, crossfading the last few ms before loopEnd into the lead-in makes the jump land on the
 * sample that really follows it. Needs lead-in >= fadeSec. Mutates and returns `buf`.
 */
export function healLoopSeam(buf: AudioBuffer, loopStart: number, loopEnd: number, fadeSec = 0.01): AudioBuffer {
  const sr = buf.sampleRate;
  const s = Math.round(loopStart * sr);
  const e = Math.round(loopEnd * sr);
  const f = Math.min(Math.round(fadeSec * sr), s);
  if (f < 2 || e > buf.length) return buf;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < f; i++) {
      const w = (i + 1) / f;
      d[e - f + i] = d[e - f + i] * (1 - w) + d[s - f + i] * w;
    }
  }
  return buf;
}
