// Catalog manifest types. schemaVersion 2 adds per-track discovery tags and the station,
// environment and preset registries; v1 manifests still load (tags default to empty).

export type Tier = 'free' | 'plus';

export interface Track {
  id: string;
  title: string;
  /** Primary station. A track may also be listed in more stations via `stations`. */
  station: string;
  stations?: string[];
  /** Primary genre (kept for v1 compatibility). */
  genre: string;
  genres?: string[];
  moods?: string[];
  activities?: string[];
  instruments?: string[];
  bpm: number | null;
  key?: string | null;
  /** 0..1, Low to High (Y axis) */
  energy: number;
  /** 0..1, Unobtrusive to Engaging (X axis) */
  attention: number;
  melodicComplexity?: number;
  rhythmicComplexity?: number;
  percussion?: number;
  variation?: number;
  atmosphericDepth?: number;
  brightness?: number;
  warmth?: number;
  durationSec: number;
  url: string;
  tier: Tier;
  /** Optional history-inspired metadata (Ancient Kingdoms and future stations). */
  /** Station sub-collection from the generation spec, e.g. "Quiet Elegance". */
  category?: string;
  civilization?: string;
  period?: string;
  provenance?: { source: string; prompt?: string; rightsId?: string; file?: string; sha256?: string; tags?: string };
  /** Raw audio measurements behind the measured tags (scripts/analyze_audio.py). */
  analysis?: Record<string, number>;
  review?: 'pending' | 'approved' | 'quarantined';
  /** Why a track was quarantined (catalog tools). */
  reviewNote?: string;
  /** false = taken down. Kept in the manifest so favorites and history resolve without dangling IDs. */
  published?: boolean;
  /** Smaller rendition for slow connections (optional; same audio at a lower bitrate). */
  urlLow?: string;
}

export type AmbientAsset =
  | { id: string; title: string; kind: 'loop'; url: string; loopStart: number; loopEnd: number; tier: Tier }
  | { id: string; title: string; kind: 'procedural'; color: 'brown' | 'pink'; tier: Tier };

export interface Station {
  id: string;
  name: string;
  identity: string;
  shortDescription?: string;
  description?: string;
  primaryGenre?: string;
  secondaryGenres?: string[];
  tier: Tier;
  status: 'live' | 'future';
  artwork?: { square?: string; landscape?: string; portrait?: string; thumb?: string };
}

export interface Environment {
  id: string;
  name: string;
  description: string;
  collection: string;
  /** Background colour while artwork loads, and the placeholder until real art exists. */
  color: string;
  gradient: string;
  artwork?: { landscape?: string; portrait?: string; thumb?: string };
  /** Suggested sounds; never applied unless the user loads a complete environment. */
  suggestedSounds?: string[];
  tier: Tier;
}

export interface Preset {
  id: string;
  name: string;
  description?: string;
  music?: { station?: string; energy: number; attention: number; volume: number };
  sounds?: { id: string; volume: number }[];
  environment?: string;
  acoustics?: string;
}

/** A music theme from an environment (UX-02): filters music without changing the scenery. */
export interface Theme {
  id: string;
  name: string;
  description?: string;
  /** Stations whose music fits the theme. */
  stations: string[];
  /** Scenes that share the theme (for display only). */
  environments?: string[];
}

export interface Catalog {
  schemaVersion: 1 | 2;
  tracks: Track[];
  ambient: AmbientAsset[];
  stations: Station[];
  environments: Environment[];
  presets: Preset[];
  themes: Theme[];
}

/** All values of a facet for a track, folding v1 single-genre tracks into the list. */
export function facet(t: Track, f: 'genres' | 'moods' | 'activities' | 'instruments' | 'stations'): string[] {
  if (f === 'genres') return t.genres?.length ? t.genres : [t.genre];
  if (f === 'stations') return t.stations?.length ? t.stations : [t.station];
  return t[f] ?? [];
}

/**
 * Media base URL. Empty = same origin (local fixtures). Set VITE_MEDIA_BASE to the public R2 / CDN URL,
 * e.g. https://media.example.com/spike/ , to serve the catalog and media from the bucket.
 * In the browser the app reads it through the same-origin /r2 path, so the bucket needs no CORS rule.
 */
export const MEDIA_BASE: string = (import.meta.env.VITE_MEDIA_BASE as string | undefined) ?? '';

async function getJson<T>(url: string, fallback?: T): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    if (fallback !== undefined) return fallback;
    throw new Error(`${url} ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function loadCatalog(base = MEDIA_BASE): Promise<Catalog> {
  const c = await getJson<Partial<Catalog> & { schemaVersion: number }>(base + 'catalog.json');
  if (c.schemaVersion !== 1 && c.schemaVersion !== 2) throw new Error(`unsupported catalog schema ${c.schemaVersion}`);
  // Registries ship with the app (they change with code); media and track lists come from the bucket.
  const [stations, environments, presets, themes] = await Promise.all([
    getJson<Station[]>('catalog/stations.json', []),
    getJson<Environment[]>('catalog/environments.json', []),
    getJson<Preset[]>('catalog/presets.json', []),
    getJson<Theme[]>('catalog/themes.json', []),
  ]);
  const tracks = c.tracks ?? [];
  const ambient = c.ambient ?? [];
  if (base) {
    for (const t of tracks) {
      t.url = base + t.url;
      if (t.urlLow) t.urlLow = base + t.urlLow;
    }
    for (const a of ambient) if (a.kind === 'loop') a.url = base + a.url;
  }
  return { schemaVersion: c.schemaVersion as 1 | 2, tracks, ambient, stations, environments, presets, themes };
}
