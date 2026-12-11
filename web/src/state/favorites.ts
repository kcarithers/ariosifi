// Favorites (PR-01): tracks and stations, saved on this device. Newest first.
// IDs that later disappear from the catalog (unpublished or removed) stay saved but are shown as
// unavailable instead of breaking anything, so a later re-publish brings them back.

export interface FavoritesData {
  v: 1;
  tracks: string[];
  stations: string[];
  /** Tracks marked "not for me": the radio never picks them. */
  blocked: string[];
  /** Stations switched off in My Sound: the radio never picks from them unless you choose one directly. */
  offStations: string[];
}

export type FavKind = 'tracks' | 'stations' | 'blocked' | 'offStations';

export const FAV_KEY = 'ariosifi.favorites.v1';

export function parseFavorites(raw: string | null): FavoritesData {
  const empty: FavoritesData = { v: 1, tracks: [], stations: [], blocked: [], offStations: [] };
  try {
    const d = JSON.parse(raw || 'null');
    if (d?.v !== 1) return empty;
    const ids = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((i) => typeof i === 'string'))] : []);
    return { v: 1, tracks: ids(d.tracks), stations: ids(d.stations), blocked: ids(d.blocked), offStations: ids(d.offStations) };
  } catch {
    return empty;
  }
}

export class Favorites {
  data: FavoritesData;
  private listeners = new Set<() => void>();

  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage) {
    this.data = parseFavorites(store?.getItem(FAV_KEY) ?? null);
  }

  has(kind: FavKind, id: string): boolean {
    return this.data[kind].includes(id);
  }

  /** Add or remove; returns the new state. */
  /** "Not for me": block a track and take it out of the favorites. */
  block(id: string) {
    if (!this.data.blocked.includes(id)) this.data.blocked.unshift(id);
    const i = this.data.tracks.indexOf(id);
    if (i >= 0) this.data.tracks.splice(i, 1);
    this.save();
  }

  toggle(kind: FavKind, id: string): boolean {
    const list = this.data[kind];
    const i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1);
    else list.unshift(id);
    this.save();
    return i < 0;
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
  }

  private save() {
    try {
      this.store?.setItem(FAV_KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or blocked: keep the in-memory list */
    }
    for (const fn of this.listeners) fn();
  }
}
