import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Station, Track } from '../../src/catalog';
import { matchesFilters, rank } from '../../src/flow/map';

// Discovery logic is tested against the hand-tagged local fixture catalog (public/catalog.json, used by
// `npm run dev` and the browser tests); the live bucket catalog (media/catalog.json) is checked separately.
const cat = JSON.parse(readFileSync(new URL('../../public/catalog.json', import.meta.url), 'utf8'));
const live = JSON.parse(readFileSync(new URL('../../media/catalog.json', import.meta.url), 'utf8'));
const stations: Station[] = JSON.parse(readFileSync(new URL('../../public/catalog/stations.json', import.meta.url), 'utf8'));
const tracks: Track[] = cat.tracks;
const ak = tracks.filter((t) => t.station === 'ancient-kingdoms');
const free = { entitledTiers: ['free' as const] };

describe('Ancient Kingdoms fits into discovery', () => {
  it('is a live, free station alongside the others, with Desert Mirage still future', () => {
    const liveIds = stations.filter((s) => s.status === 'live').map((s) => s.id);
    expect(liveIds).toHaveLength(20); // 11 original + 9 added 2026-12-08
    expect(liveIds).toContain('ancient-kingdoms');
    expect(stations.find((s) => s.id === 'desert-mirage')?.status).toBe('future');
    expect(stations.find((s) => s.id === 'ancient-kingdoms')?.tier).toBe('free');
  });

  it('scores every track on its own Map position, mostly in energy 25-80 / attention 10-40', () => {
    expect(new Set(ak.map((t) => `${t.energy},${t.attention}`)).size).toBe(ak.length);
    const core = ak.filter((t) => t.energy >= 0.25 && t.energy <= 0.8 && t.attention >= 0.1 && t.attention <= 0.4);
    expect(core.length / ak.length).toBeGreaterThanOrEqual(0.5);
  });

  it('tags genres, moods, activities and instruments per track, not blanket per station', () => {
    for (const k of ['genres', 'moods', 'activities', 'instruments'] as const) {
      const sets = new Set(ak.map((t) => JSON.stringify(t[k])));
      expect(sets.size).toBeGreaterThan(1);
    }
  });

  it('joins the global pool when no station or genre filter is set', () => {
    const r = rank(tracks, { attention: 0.2, energy: 0.75 }, free);
    expect(r.ranked[0].track.station).toBe('ancient-kingdoms'); // Quarry Rhythm sits there
    expect(new Set(r.ranked.map((x) => x.track.station)).size).toBeGreaterThan(2);
  });

  it('is found by station, genre, mood, activity and instrument independently', () => {
    const by = (f: object) => tracks.filter((t) => matchesFilters(t, f)).map((t) => t.station);
    expect(by({ stations: ['ancient-kingdoms'] })).toHaveLength(ak.length);
    expect(by({ genres: ['Medieval Folk'] })).toEqual(['ancient-kingdoms']);
    expect(by({ moods: ['Majestic'] }).every((s) => s === 'ancient-kingdoms')).toBe(true);
    expect(by({ activities: ['Strategic thinking'] }).length).toBeGreaterThan(0);
    expect(by({ instruments: ['Oud'] }).length).toBe(2);
    // facets combine with AND, values within a facet with OR
    expect(by({ instruments: ['Oud', 'Harp'] }).length).toBe(4);
    expect(by({ instruments: ['Oud'], moods: ['Mysterious'] }).length).toBe(1);
  });

  it('steers within the station on the Map and never leaves it, widening when sparse', () => {
    const f = { ...free, filters: { stations: ['ancient-kingdoms'] } };
    const low = rank(tracks, { attention: 0.1, energy: 0.1 }, f).ranked[0].track;
    const high = rank(tracks, { attention: 0.5, energy: 0.85 }, f).ranked[0].track;
    expect(low.id).toBe('trk-ak-01');
    expect(high.energy).toBeGreaterThan(0.7);
    // far corner with nothing near: still Ancient Kingdoms, reported as widened
    const far = rank(tracks, { attention: 1, energy: 0 }, f);
    expect(far.ranked.every((r) => r.track.station === 'ancient-kingdoms')).toBe(true);
    expect(far.widened).toBe(true);
  });

  it('ships real Gemini tracks for every live station that has any, each placed and screened', () => {
    const real: Track[] = live.tracks;
    expect(real.some((t) => t.provenance?.source?.startsWith('synthetic'))).toBe(false);
    for (const t of real) {
      expect(stations.find((s) => s.id === t.station)?.status).toBe('live');
      expect(t.energy).toBeGreaterThanOrEqual(0);
      expect(t.energy).toBeLessThanOrEqual(1);
      expect(t.attention).toBeGreaterThanOrEqual(0);
      expect(t.attention).toBeLessThanOrEqual(1);
      expect(['pending', 'approved', 'quarantined']).toContain(t.review);
      expect(t.analysis?.vocalFrac ?? 0).toBeLessThanOrEqual(0.05);
    }
    expect(new Set(real.map((t) => t.id)).size).toBe(real.length);
    expect(real.filter((t) => t.station === 'ancient-kingdoms').length).toBeGreaterThan(0);
  });

  it('keeps v1 single-genre tracks discoverable', () => {
    const v1: Track = { id: 'x', title: 'x', station: 's', genre: 'jazz', bpm: null, energy: 0, attention: 0, durationSec: 1, url: '', tier: 'free' };
    expect(matchesFilters(v1, { genres: ['jazz'] })).toBe(true);
    expect(matchesFilters(v1, { moods: ['Calm'] })).toBe(false);
  });
});
