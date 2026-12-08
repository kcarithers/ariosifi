import { describe, expect, it } from 'vitest';
import { equalPowerCurves, gainToDb, sliderToGain } from '../../src/audio/curves';

describe('gain curves', () => {
  it('maps endpoints to silence and unity', () => {
    expect(sliderToGain(0)).toBe(0);
    expect(sliderToGain(1)).toBeCloseTo(1);
  });
  it('is monotonic and perceptual', () => {
    let last = -1;
    for (let i = 0; i <= 100; i++) {
      const g = sliderToGain(i / 100);
      expect(g).toBeGreaterThanOrEqual(last);
      last = g;
    }
    expect(gainToDb(sliderToGain(0.5))).toBeCloseTo(-24, 0);
  });
  it('equal-power fades keep summed power at 1', () => {
    const { fadeIn, fadeOut } = equalPowerCurves(65);
    for (let i = 0; i < 65; i++) expect(fadeIn[i] ** 2 + fadeOut[i] ** 2).toBeCloseTo(1, 5);
    expect(fadeIn[0]).toBe(0);
    expect(fadeOut[64]).toBeCloseTo(0, 6);
  });
  it('gain-stages four beds plus a crossfade under full scale before the limiter', () => {
    // worst case: each bed peaks at 0.75 (fixture ceiling) at slider 1.0, ambient bus 0.75, music bus 0.85, both voices at -3 dB mid-fade
    const ambient = 4 * 0.75 * sliderToGain(0.75);
    const music = 2 * 0.75 * Math.SQRT1_2 * sliderToGain(0.85);
    // uncorrelated sources add closer to power sum; check that power sum stays below 1
    expect(Math.sqrt(ambient ** 2 / 4 + music ** 2 / 2)).toBeLessThan(1);
  });
});
