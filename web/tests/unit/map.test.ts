import { describe, expect, it } from 'vitest';
import type { Track } from '../../src/catalog';
import { AXIS_STEPS, distance, fromIndex, rank, snap, toIndex, toPercent } from '../../src/flow/map';

const t = (id: string, attention: number, energy: number, extra: Partial<Track> = {}): Track => ({
  id, title: id, genre: 'jazz', station: 's', bpm: null, energy, attention, durationSec: 300, url: '', tier: 'free', ...extra,
});

describe('axis representation', () => {
  it('has 100 evenly spaced values including both endpoints', () => {
    expect(AXIS_STEPS).toBe(100);
    expect(fromIndex(0)).toBe(0);
    expect(fromIndex(99)).toBe(1);
    expect(toIndex(0.5)).toBe(50);
    expect(snap(-3)).toBe(0);
    expect(snap(7)).toBe(1);
    expect(toPercent(1)).toBe(100);
  });
  it('orients X as attention and Y as energy', () => {
    expect(distance(t('a', 1, 0), { attention: 1, energy: 0 })).toBe(0);
    expect(distance(t('a', 0, 0), { attention: 1, energy: 1 })).toBeCloseTo(1);
  });
});

describe('ranking', () => {
  it('ranks the nearest eligible candidate first with equal transition suitability', () => {
    const r = rank([t('far', 0.9, 0.9), t('near', 0.3, 0.3), t('mid', 0.5, 0.5)], { attention: 0.25, energy: 0.3 }, { entitledTiers: ['free'] });
    expect(r.ranked.map((x) => x.track.id)).toEqual(['near', 'mid', 'far']);
  });
  it('breaks exact ties deterministically by id', () => {
    const r = rank([t('b', 0.5, 0.5), t('a', 0.5, 0.5)], { attention: 0.5, energy: 0.5 }, { entitledTiers: ['free'] });
    expect(r.ranked[0].track.id).toBe('a');
  });
  it('keeps a jazz-only filter while the target moves far away and reports widening', () => {
    const tracks = [t('jazz1', 0.5, 0.4), t('techno', 0.1, 0.95, { genre: 'techno' })];
    const r = rank(tracks, { attention: 0.1, energy: 0.95 }, { entitledTiers: ['free'], filters: { genres: ['jazz'] } });
    expect(r.ranked.map((x) => x.track.id)).toEqual(['jazz1']);
    expect(r.widened).toBe(true);
  });
  it('excludes tracks the tier is not entitled to', () => {
    const r = rank([t('plus', 0.5, 0.5, { tier: 'plus' }), t('free', 0.9, 0.9)], { attention: 0.5, energy: 0.5 }, { entitledTiers: ['free'] });
    expect(r.ranked.map((x) => x.track.id)).toEqual(['free']);
  });
  it('reports zero matches instead of silently changing filters', () => {
    const r = rank([t('a', 0.5, 0.5)], { attention: 0.5, energy: 0.5 }, { entitledTiers: ['free'], filters: { genres: ['funk'] } });
    expect(r.ranked).toEqual([]);
    expect(r.reason).toBe('no-eligible-tracks');
  });
  it('pushes a recent repeat below a near-equal fresh track', () => {
    const r = rank([t('a', 0.5, 0.5), t('b', 0.52, 0.5)], { attention: 0.5, energy: 0.5 }, { entitledTiers: ['free'], recentIds: ['a'] });
    expect(r.ranked[0].track.id).toBe('b');
  });
  it('treats unknown BPM as neutral', () => {
    const cur = t('cur', 0.5, 0.5, { bpm: 120 });
    const r = rank([t('known', 0.5, 0.5, { bpm: 60 }), t('unknown', 0.5, 0.5)], { attention: 0.5, energy: 0.5 }, { entitledTiers: ['free'], current: cur });
    expect(r.ranked[0].track.id).toBe('unknown');
  });
});
