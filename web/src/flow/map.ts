// Flow Map coordinates and candidate ranking (FM-01, FM-04).

import { facet, type Track, type Tier } from '../catalog';

export const AXIS_STEPS = 100;

/** Snap a 0..1 value to one of 100 evenly spaced values including both endpoints. */
export function snap(v: number): number {
  const i = Math.round(Math.min(1, Math.max(0, v)) * (AXIS_STEPS - 1));
  return i / (AXIS_STEPS - 1);
}
export const toIndex = (v: number) => Math.round(snap(v) * (AXIS_STEPS - 1));
export const fromIndex = (i: number) => Math.min(AXIS_STEPS - 1, Math.max(0, Math.round(i))) / (AXIS_STEPS - 1);
export const toPercent = (v: number) => Math.round(snap(v) * 100);

export interface MapPoint {
  attention: number; // X
  energy: number; // Y
}

/** Explicit discovery constraints. Within a facet any value matches; across facets all must match. */
export interface HardFilters {
  stations?: string[];
  genres?: string[];
  moods?: string[];
  activities?: string[];
  instruments?: string[];
  /** Energy bands ('Low' | 'Medium' | 'High'), from the track's energy score. */
  energy?: string[];
  /** Exact track IDs (favorites). */
  ids?: string[];
  /** A shape drawn on the Starmap (polygon in map coordinates): only tracks inside it play. */
  region?: MapPoint[];
}

/** Ray-casting point-in-polygon test in map coordinates. Fewer than 3 points contains nothing. */
export function inRegion(p: MapPoint, poly: MapPoint[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.energy > p.energy !== b.energy > p.energy && p.attention < ((b.attention - a.attention) * (p.energy - a.energy)) / (b.energy - a.energy) + a.attention)
      inside = !inside;
  }
  return inside;
}

/** Convex hull (counter-clockwise), pushed out by `pad` from its center so edge stars sit inside the line. */
export function hullOf(points: MapPoint[], pad = 0): MapPoint[] {
  const pts = [...points].sort((a, b) => a.attention - b.attention || a.energy - b.energy);
  if (pts.length < 3) return pts;
  const cross = (o: MapPoint, a: MapPoint, b: MapPoint) => (a.attention - o.attention) * (b.energy - o.energy) - (a.energy - o.energy) * (b.attention - o.attention);
  const lower: MapPoint[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: MapPoint[] = [];
  for (const p of pts.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  if (!pad) return hull;
  const cx = hull.reduce((s, p) => s + p.attention, 0) / hull.length;
  const cy = hull.reduce((s, p) => s + p.energy, 0) / hull.length;
  const c = (v: number) => Math.min(1, Math.max(0, v));
  return hull.map((p) => {
    const dx = p.attention - cx;
    const dy = p.energy - cy;
    const d = Math.hypot(dx, dy) || 1;
    return { attention: c(p.attention + (dx / d) * pad), energy: c(p.energy + (dy / d) * pad) };
  });
}

/** Center of a shape's bounding box (where the target sits while a shape plays). */
export function regionCenter(poly: MapPoint[]): MapPoint {
  const xs = poly.map((p) => p.attention);
  const ys = poly.map((p) => p.energy);
  return { attention: snap((Math.min(...xs) + Math.max(...xs)) / 2), energy: snap((Math.min(...ys) + Math.max(...ys)) / 2) };
}

export const ENERGY_BANDS = ['Low', 'Medium', 'High'] as const;
export type EnergyBand = (typeof ENERGY_BANDS)[number];
/** Low / Medium / High thirds of the 0..1 energy axis. */
export function energyBand(energy: number): EnergyBand {
  return energy < 1 / 3 ? 'Low' : energy < 2 / 3 ? 'Medium' : 'High';
}

const FACETS = ['stations', 'genres', 'moods', 'activities', 'instruments'] as const;

export function matchesFilters(t: Track, f: HardFilters): boolean {
  if (f.ids && !f.ids.includes(t.id)) return false;
  if (f.energy?.length && !f.energy.includes(energyBand(t.energy))) return false;
  if (f.region && !inRegion(t, f.region)) return false;
  return FACETS.every((k) => {
    const want = f[k];
    if (!want?.length) return true;
    const have = facet(t, k);
    return want.some((w) => have.includes(w));
  });
}

export interface RankContext {
  filters?: HardFilters;
  entitledTiers: Tier[];
  recentIds?: string[]; // most recent first
  current?: Track | null;
  /** Distance radius treated as a good match before reporting widened coverage. */
  radius?: number;
  /** Candidates within best + window are re-ranked by transition suitability. */
  rerankWindow?: number;
  /** 0..1 random source for shuffling inside a drawn shape (tests pass a fixed one). */
  random?: () => number;
}

export interface Ranked {
  track: Track;
  distance: number;
  score: number;
}

export interface RankResult {
  ranked: Ranked[];
  widened: boolean;
  reason?: 'no-eligible-tracks';
}

/** Equally weighted, normalized Euclidean distance in 0..1. */
export function distance(t: Pick<Track, 'energy' | 'attention'>, p: MapPoint): number {
  const dx = t.attention - p.attention;
  const dy = t.energy - p.energy;
  return Math.sqrt((dx * dx + dy * dy) / 2);
}

export function transitionPenalty(t: Track, ctx: RankContext): number {
  let pen = 0;
  const recent = ctx.recentIds ?? [];
  const r = recent.indexOf(t.id);
  if (r >= 0) pen += 0.3 * (1 - r / Math.max(recent.length, 1)) + 0.05; // recent repeats push down hardest
  const cur = ctx.current;
  if (cur && cur.bpm != null && t.bpm != null) pen += Math.min(0.1, Math.abs(cur.bpm - t.bpm) / 600); // unknown BPM is neutral
  return pen;
}

/** Published and not quarantined. Unpublished or quarantined tracks never reach a queue. */
export function isPlayable(t: Track): boolean {
  return t.review !== 'quarantined' && t.published !== false;
}

/** How many eligible tracks sit within `radius` of a point (Flow Map coverage note). */
export function nearCount(tracks: Track[], p: MapPoint, ctx: RankContext, radius = ctx.radius ?? 0.15): number {
  return eligible(tracks, ctx).filter((t) => distance(t, p) <= radius).length;
}

const blocked = new Set<string>();
/** Tracks the listener marked "not for me": never ranked, counted or queued (they can be brought back). */
export function setBlocked(ids: Iterable<string>) {
  blocked.clear();
  for (const id of ids) blocked.add(id);
}

const offStations = new Set<string>();
/** Stations switched off in My Sound: skipped everywhere, except when that station is picked directly. */
export function setOffStations(ids: Iterable<string>) {
  offStations.clear();
  for (const id of ids) offStations.add(id);
}

export function eligible(tracks: Track[], ctx: RankContext): Track[] {
  const f = ctx.filters ?? {};
  return tracks.filter(
    (t) => ctx.entitledTiers.includes(t.tier) && isPlayable(t) && !blocked.has(t.id) && (!offStations.has(t.station) || (f.stations?.length === 1 && f.stations[0] === t.station)) && matchesFilters(t, f),
  );
}

/** Rank eligible candidates: hard filters first, then distance, then transition suitability among near ties. */
export function rank(tracks: Track[], target: MapPoint, ctx: RankContext): RankResult {
  const pool = eligible(tracks, ctx);
  if (pool.length === 0) return { ranked: [], widened: false, reason: 'no-eligible-tracks' };
  if (ctx.filters?.region) {
    // Inside a drawn shape every star is a good match: shuffle, keeping recent tracks and big tempo jumps back.
    const rnd = ctx.random ?? Math.random;
    const out = pool
      .map((track) => ({ track, distance: distance(track, target), score: transitionPenalty(track, ctx) + rnd() * 0.25 }))
      .sort((a, b) => a.score - b.score || a.track.id.localeCompare(b.track.id));
    return { ranked: out, widened: false };
  }
  const radius = ctx.radius ?? 0.15;
  const win = ctx.rerankWindow ?? 0.08;
  const byDist = pool
    .map((track) => ({ track, distance: distance(track, target), score: 0 }))
    .sort((a, b) => a.distance - b.distance || a.track.id.localeCompare(b.track.id));
  const best = byDist[0].distance;
  for (const r of byDist) {
    r.score = r.distance <= best + win ? r.distance + transitionPenalty(r.track, ctx) : 10 + r.distance;
  }
  byDist.sort((a, b) => a.score - b.score || a.distance - b.distance || a.track.id.localeCompare(b.track.id));
  return { ranked: byDist, widened: best > radius };
}
