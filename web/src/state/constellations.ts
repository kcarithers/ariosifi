// Constellations: shapes drawn on the Starmap and saved on this device to play again later. Newest first.

import type { MapPoint } from '../flow/map';

export interface Constellation {
  id: string;
  name: string;
  kind: 'box' | 'lasso';
  points: MapPoint[];
  created: number;
}

export const CONSTELLATIONS_KEY = 'ariosifi.constellations.v1';
const MAX = 40;

const clamp = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);

/** Keep only well-formed points (3 or more, each inside the map). */
export function cleanPoints(raw: unknown): MapPoint[] | null {
  if (!Array.isArray(raw)) return null;
  const pts: MapPoint[] = [];
  for (const p of raw) {
    const a = clamp(p?.attention);
    const e = clamp(p?.energy);
    if (a == null || e == null) return null;
    pts.push({ attention: a, energy: e });
  }
  return pts.length >= 3 ? pts : null;
}

export function parseConstellations(raw: string | null): Constellation[] {
  try {
    const d = JSON.parse(raw || 'null');
    if (!Array.isArray(d)) return [];
    const out: Constellation[] = [];
    for (const c of d) {
      const points = cleanPoints(c?.points);
      if (!points || typeof c.id !== 'string' || typeof c.name !== 'string') continue;
      out.push({ id: c.id, name: c.name.slice(0, 40), kind: c.kind === 'box' ? 'box' : 'lasso', points, created: +c.created || 0 });
    }
    return out.slice(0, MAX);
  } catch {
    return [];
  }
}

export class Constellations {
  list: Constellation[];
  private listeners = new Set<() => void>();

  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage) {
    this.list = parseConstellations(store?.getItem(CONSTELLATIONS_KEY) ?? null);
  }

  add(name: string, kind: Constellation['kind'], points: MapPoint[]): Constellation {
    const c: Constellation = {
      id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim().slice(0, 40) || this.defaultName(),
      kind,
      points: points.map((p) => ({ attention: +p.attention.toFixed(4), energy: +p.energy.toFixed(4) })),
      created: Date.now(),
    };
    this.list = [c, ...this.list].slice(0, MAX);
    this.persist();
    return c;
  }

  rename(id: string, name: string) {
    const c = this.list.find((x) => x.id === id);
    if (!c || !name.trim()) return;
    c.name = name.trim().slice(0, 40);
    this.persist();
  }

  remove(id: string) {
    this.list = this.list.filter((c) => c.id !== id);
    this.persist();
  }

  get(id: string) {
    return this.list.find((c) => c.id === id) ?? null;
  }

  defaultName() {
    return `Shape ${this.list.length + 1}`;
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
  }

  private persist() {
    try {
      this.store?.setItem(CONSTELLATIONS_KEY, JSON.stringify(this.list));
    } catch {
      /* storage full or blocked: keep working in memory */
    }
    for (const fn of this.listeners) fn();
  }
}
