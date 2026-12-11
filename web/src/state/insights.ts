// "My Sound": turns listening totals, favorites and "not for me" into breakdowns by station, genre,
// mood, instrument, activity and energy, plus where your taste sits on the energy/attention map.

import { facet, type Track } from '../catalog';
import type { ListenStats } from './listens';

export type Dimension = 'stations' | 'genres' | 'moods' | 'instruments' | 'activities' | 'energy';

export interface Row {
  value: string;
  /** Seconds heard. */
  sec: number;
  plays: number;
  skips: number;
  fav: number;
  nope: number;
  /** Share of all listening time, 0..1. */
  share: number;
}

export interface Taste {
  /** Time-weighted center of what you hear, favorites, and "not for me" (null when there's none). */
  heard: { attention: number; energy: number } | null;
  fav: { attention: number; energy: number } | null;
  nope: { attention: number; energy: number } | null;
}

export const energyBandOf = (e: number) => (e < 1 / 3 ? 'low' : e < 2 / 3 ? 'medium' : 'high');

export function valuesOf(t: Track, d: Dimension): string[] {
  if (d === 'energy') return [energyBandOf(t.energy)];
  return facet(t, d).filter(Boolean);
}

export function breakdown(
  tracks: Track[],
  stats: Record<string, ListenStats>,
  fav: Set<string>,
  nope: Set<string>,
  d: Dimension,
): Row[] {
  const rows = new Map<string, Row>();
  let total = 0;
  for (const t of tracks) {
    const s = stats[t.id];
    const f = fav.has(t.id);
    const n = nope.has(t.id);
    if (!s && !f && !n) continue;
    total += s?.sec ?? 0;
    for (const v of valuesOf(t, d)) {
      const r = rows.get(v) ?? { value: v, sec: 0, plays: 0, skips: 0, fav: 0, nope: 0, share: 0 };
      r.sec += s?.sec ?? 0;
      r.plays += s?.plays ?? 0;
      r.skips += s?.skips ?? 0;
      if (f) r.fav++;
      if (n) r.nope++;
      rows.set(v, r);
    }
  }
  const out = [...rows.values()];
  for (const r of out) r.share = total ? r.sec / total : 0;
  return out.sort((a, b) => b.sec - a.sec || b.fav - a.fav || a.nope - b.nope);
}

export function taste(tracks: Track[], stats: Record<string, ListenStats>, fav: Set<string>, nope: Set<string>): Taste {
  const center = (pick: (t: Track) => number) => {
    let w = 0;
    let a = 0;
    let e = 0;
    for (const t of tracks) {
      const k = pick(t);
      if (!k) continue;
      w += k;
      a += t.attention * k;
      e += t.energy * k;
    }
    return w ? { attention: a / w, energy: e / w } : null;
  };
  return {
    heard: center((t) => stats[t.id]?.sec ?? 0),
    fav: center((t) => (fav.has(t.id) ? 1 : 0)),
    nope: center((t) => (nope.has(t.id) ? 1 : 0)),
  };
}
