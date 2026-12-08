// Catalog manifest types (schemaVersion 1). Spike subset of the CAT-03 interchange.

export type Tier = 'free' | 'plus';

export interface Track {
  id: string;
  title: string;
  genre: string;
  station: string;
  bpm: number | null;
  /** 0..1, Low to High (Y axis) */
  energy: number;
  /** 0..1, Unobtrusive to Engaging (X axis) */
  attention: number;
  durationSec: number;
  url: string;
  tier: Tier;
}

export type AmbientAsset =
  | { id: string; title: string; kind: 'loop'; url: string; loopStart: number; loopEnd: number; tier: Tier }
  | { id: string; title: string; kind: 'procedural'; color: 'brown' | 'pink'; tier: Tier };

export interface Catalog {
  schemaVersion: 1;
  tracks: Track[];
  ambient: AmbientAsset[];
}

/**
 * Media base URL. Empty = same origin (local fixtures). Set VITE_MEDIA_BASE to the public R2 / CDN URL,
 * e.g. https://media.example.com/spike/ , to serve the catalog and media from the bucket.
 * The bucket needs a CORS rule allowing GET from the app's origin (Web Audio requires CORS).
 */
export const MEDIA_BASE: string = (import.meta.env.VITE_MEDIA_BASE as string | undefined) ?? '';

export async function loadCatalog(base = MEDIA_BASE): Promise<Catalog> {
  const res = await fetch(base + 'catalog.json');
  if (!res.ok) throw new Error(`catalog ${res.status}`);
  const c = (await res.json()) as Catalog;
  if (c.schemaVersion !== 1) throw new Error(`unsupported catalog schema ${c.schemaVersion}`);
  if (base) {
    for (const t of c.tracks) t.url = base + t.url;
    for (const a of c.ambient) if (a.kind === 'loop') a.url = base + a.url;
  }
  return c;
}
