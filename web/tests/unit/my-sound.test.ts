import { describe, expect, it } from 'vitest';
import { Listens, PLAY_SEC } from '../../src/state/listens';
import { breakdown, taste } from '../../src/state/insights';
import type { Track } from '../../src/catalog';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const T = (id: string, station: string, energy: number, attention: number, instruments: string[] = []): Track =>
  ({ id, title: id, station, genre: 'ambient', energy, attention, instruments, bpm: 80, durationSec: 120, url: '', tier: 'free' }) as Track;

describe('My Sound', () => {
  it('counts a play after 20 s and a skip before', () => {
    const store = mem();
    const l = new Listens(store);
    l.start('a');
    for (let i = 0; i < PLAY_SEC + 2; i++) l.tick('a', 1);
    l.start('b');
    l.tick('b', 3);
    l.start(null);
    expect(l.data.tracks.a).toMatchObject({ plays: 1, skips: 0 });
    expect(l.data.tracks.a.sec).toBeCloseTo(PLAY_SEC + 2);
    expect(l.data.tracks.b).toMatchObject({ plays: 0, skips: 1 });
    expect(new Listens(store).data.tracks.a.plays).toBe(1); // saved
    l.tick('a', 60); // a sleeping tab's gap is ignored
    expect(l.data.tracks.a.sec).toBeCloseTo(PLAY_SEC + 2);
  });

  it('keeps today separate from all time and starts today fresh on a new day', () => {
    const l = new Listens(mem());
    const yesterday = new Date(2026, 11, 10, 12).getTime();
    const today = new Date(2026, 11, 11, 12).getTime();
    l.start('a', yesterday);
    l.tick('a', 4, yesterday);
    l.tick('b', 3, today);
    expect(Object.keys(l.tracksFor('all', today)).sort()).toEqual(['a', 'b']);
    expect(Object.keys(l.tracksFor('today', today))).toEqual(['b']);
    expect(l.tracksFor('today', new Date(2026, 11, 12, 12).getTime())).toEqual({});
  });

  it('breaks listening, favorites and dislikes down by station and instrument, and finds where taste sits', () => {
    const tracks = [T('a', 'velvet', 0.2, 0.3, ['piano']), T('b', 'velvet', 0.4, 0.5, ['piano', 'sax']), T('c', 'neural', 0.9, 0.9, ['synth'])];
    const stats = { a: { plays: 2, sec: 300, skips: 0, last: 0 }, b: { plays: 1, sec: 100, skips: 1, last: 0 } };
    const fav = new Set(['a']);
    const nope = new Set(['c']);
    const st = breakdown(tracks, stats, fav, nope, 'stations');
    expect(st.map((r) => [r.value, r.sec, r.fav, r.nope])).toEqual([
      ['velvet', 400, 1, 0],
      ['neural', 0, 0, 1],
    ]);
    expect(st[0].share).toBe(1);
    const ins = breakdown(tracks, stats, fav, nope, 'instruments');
    expect(ins.find((r) => r.value === 'piano')!.sec).toBe(400);
    expect(breakdown(tracks, stats, fav, nope, 'energy').map((r) => r.value)).toEqual(['low', 'medium', 'high']);
    const tz = taste(tracks, stats, fav, nope);
    expect(tz.heard!.energy).toBeCloseTo(0.25);
    expect(tz.fav).toEqual({ attention: 0.3, energy: 0.2 });
    expect(tz.nope).toEqual({ attention: 0.9, energy: 0.9 });
  });
});
