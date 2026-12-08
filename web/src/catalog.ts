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

export async function loadCatalog(url = 'catalog.json'): Promise<Catalog> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`catalog ${res.status}`);
  const c = (await res.json()) as Catalog;
  if (c.schemaVersion !== 1) throw new Error(`unsupported catalog schema ${c.schemaVersion}`);
  return c;
}
