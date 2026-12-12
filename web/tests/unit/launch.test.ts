import { describe, expect, it } from 'vitest';
import type { Track } from '../../src/catalog';
import { eligible, energyBand, matchesFilters, nearCount, rank } from '../../src/flow/map';
import { Favorites, FAV_KEY, parseFavorites } from '../../src/state/favorites';
import { BACKOFF_MS, isSlowConnection, NetworkWatch, RetryPolicy } from '../../src/state/reliability';
import { normalizeStagePrefs, sceneBackground } from '../../src/ui/stage';
import { band, syntheticFrame } from '../../src/ui/visualizers';

const t = (id: string, attention: number, energy: number, extra: Partial<Track> = {}): Track => ({
  id, title: id, genre: 'jazz', station: 's', bpm: null, energy, attention, durationSec: 300, url: '', tier: 'free', ...extra,
});

describe('energy and favorites filters', () => {
  it('splits energy into thirds', () => {
    expect([energyBand(0), energyBand(0.33), energyBand(0.34), energyBand(0.66), energyBand(0.67), energyBand(1)]).toEqual(['Low', 'Low', 'Medium', 'Medium', 'High', 'High']);
  });
  it('filters by energy band and by exact ids', () => {
    expect(matchesFilters(t('a', 0.5, 0.9), { energy: ['High'] })).toBe(true);
    expect(matchesFilters(t('a', 0.5, 0.2), { energy: ['High'] })).toBe(false);
    expect(matchesFilters(t('a', 0.5, 0.2), { ids: ['a'] })).toBe(true);
    expect(matchesFilters(t('b', 0.5, 0.2), { ids: [] })).toBe(false);
  });
  it('never queues unpublished or quarantined tracks', () => {
    const ts = [t('ok', 0.5, 0.5), t('down', 0.5, 0.5, { published: false }), t('q', 0.5, 0.5, { review: 'quarantined' })];
    expect(eligible(ts, { entitledTiers: ['free'] }).map((x) => x.id)).toEqual(['ok']);
    expect(rank(ts, { attention: 0.5, energy: 0.5 }, { entitledTiers: ['free'] }).ranked).toHaveLength(1);
  });
  it('counts nearby tracks for the coverage note', () => {
    const ts = [t('a', 0.1, 0.1), t('b', 0.15, 0.1), t('c', 0.9, 0.9)];
    expect(nearCount(ts, { attention: 0.1, energy: 0.1 }, { entitledTiers: ['free'] })).toBe(2);
    expect(nearCount(ts, { attention: 0.5, energy: 0.5 }, { entitledTiers: ['free'] })).toBe(0);
  });
});

describe('favorites storage', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };
  it('toggles, keeps newest first, persists and notifies', () => {
    const s = mem();
    const f = new Favorites(s);
    let n = 0;
    f.onChange(() => n++);
    expect(f.toggle('tracks', 'a')).toBe(true);
    f.toggle('tracks', 'b');
    f.toggle('stations', 'velvet-room');
    expect(f.data.tracks).toEqual(['b', 'a']);
    expect(f.toggle('tracks', 'a')).toBe(false);
    expect(n).toBe(4);
    expect(new Favorites(s).data).toEqual({ v: 1, tracks: ['b'], stations: ['velvet-room'], blocked: [], offStations: [] });
    expect(JSON.parse(s.m.get(FAV_KEY)!).v).toBe(1);
  });
  it('survives corrupt or foreign data', () => {
    expect(parseFavorites('{nope')).toEqual({ v: 1, tracks: [], stations: [], blocked: [], offStations: [] });
    expect(parseFavorites('{"v":2,"tracks":["a"]}').tracks).toEqual([]);
    expect(parseFavorites('{"v":1,"tracks":["a","a",3,null],"stations":"x"}')).toEqual({ v: 1, tracks: ['a'], stations: [], blocked: [], offStations: [] });
    // "Not for me" takes a track out of the favorites and keeps it in its own list.
    const f2 = new Favorites(null);
    f2.toggle('tracks', 'x');
    f2.block('x');
    expect(f2.data).toEqual({ v: 1, tracks: [], stations: [], blocked: ['x'], offStations: [] });
    expect(f2.toggle('blocked', 'x')).toBe(false);
    expect(f2.data.blocked).toEqual([]);
  });
});

describe('retry policy', () => {
  it('tries other tracks twice, then backs off with growing delays, and resets on success', () => {
    let now = 0;
    const r = new RetryPolicy(() => now);
    expect(r.failed('a').backoffMs).toBe(0);
    expect(r.isFailed('a')).toBe(true);
    expect(r.failed('b').backoffMs).toBe(0);
    expect(r.failed('c').backoffMs).toBe(BACKOFF_MS[0]);
    expect(r.blocked()).toBe(true);
    now += BACKOFF_MS[0];
    expect(r.blocked()).toBe(false);
    expect(r.failed('d').backoffMs).toBe(BACKOFF_MS[1]);
    r.allowNow();
    expect(r.blocked()).toBe(false);
    expect(r.isFailed('a')).toBe(false);
    expect(r.succeeded()).toBe(true);
    expect(r.succeeded()).toBe(false);
    expect(r.failed('e').backoffMs).toBe(0);
  });
  it('backs off at once when offline and caps the delay', () => {
    const r = new RetryPolicy(() => 0);
    expect(r.failed('a', true).backoffMs).toBe(BACKOFF_MS[0]);
    for (let i = 0; i < 10; i++) r.failed('x', true);
    expect(r.failed('y', true).backoffMs).toBe(BACKOFF_MS[BACKOFF_MS.length - 1]);
  });
  it('forgets a failed track after a while', () => {
    let now = 0;
    const r = new RetryPolicy(() => now);
    r.failed('a');
    now += 11 * 60 * 1000;
    expect(r.isFailed('a')).toBe(false);
  });
});

describe('slow connection detection', () => {
  it('uses Data Saver, slow connection types, or repeated stalls', () => {
    expect(isSlowConnection({ saveData: true })).toBe(true);
    expect(isSlowConnection({ effectiveType: '3g' })).toBe(true);
    expect(isSlowConnection({ effectiveType: '4g' })).toBe(false);
    expect(isSlowConnection(null)).toBe(false);
    let now = 0;
    const seen: boolean[] = [];
    const w = new NetworkWatch((low) => seen.push(low), { effectiveType: '4g' }, () => now);
    w.noteStall();
    now += 6 * 60 * 1000; // outside the window
    w.noteStall();
    w.noteStall();
    expect(w.low).toBe(false);
    w.noteStall();
    expect(w.low).toBe(true);
    expect(seen).toEqual([true]);
  });
});

describe('full-screen prefs and visuals', () => {
  it('normalizes saved display prefs', () => {
    expect(normalizeStagePrefs(undefined)).toEqual({ mode: 'scene', visualizer: 'aurora', clock: true, nowPlaying: true });
    expect(normalizeStagePrefs({ mode: 'audio', visualizer: 'bogus' as any, clock: false })).toMatchObject({ mode: 'audio', visualizer: 'aurora', clock: false });
  });
  it('uses artwork crops when present and the gradient otherwise', () => {
    const env = { id: 'x', name: 'X', description: '', collection: '', color: '#111', gradient: 'linear-gradient(red,blue)', tier: 'free' as const };
    expect(sceneBackground(env)).toEqual({ color: '#111', landscape: env.gradient, portrait: env.gradient });
    expect(sceneBackground({ ...env, artwork: { landscape: 'l.jpg', portrait: 'p.jpg' } })).toMatchObject({ landscape: 'url("l.jpg")', portrait: 'url("p.jpg")' });
  });
  it('band averages a log-spaced slice and the synthetic feed pulses with the tempo', () => {
    const f = new Uint8Array(1024).fill(255);
    expect(band(f, 0, 8)).toBe(1);
    const w = new Uint8Array(2048);
    syntheticFrame(f, w, 0, 120, 1); // on the beat
    const onBeat = band(f, 0, 8);
    syntheticFrame(f, w, 0.4, 120, 1); // late in the beat
    expect(onBeat).toBeGreaterThan(band(f, 0, 8));
    syntheticFrame(f, w, 0, 120, 0);
    expect(Math.max(...f)).toBe(0);
  });
});
