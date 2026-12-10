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

export function eligible(tracks: Track[], ctx: RankContext): Track[] {
  const f = ctx.filters ?? {};
  return tracks.filter((t) => ctx.entitledTiers.includes(t.tier) && isPlayable(t) && !blocked.has(t.id) && matchesFilters(t, f));
}

/** Rank eligible candidates: hard filters first, then distance, then transition suitability among near ties. */
export function rank(tracks: Track[], target: MapPoint, ctx: RankContext): RankResult {
  const pool = eligible(tracks, ctx);
  if (pool.length === 0) return { ranked: [], widened: false, reason: 'no-eligible-tracks' };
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
