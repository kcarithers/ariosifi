// Favorites (PR-01): tracks and stations, saved on this device. Newest first.
// IDs that later disappear from the catalog (unpublished or removed) stay saved but are shown as
// unavailable instead of breaking anything, so a later re-publish brings them back.

export interface FavoritesData {
  v: 1;
  tracks: string[];
  stations: string[];
}

export type FavKind = 'tracks' | 'stations';

export const FAV_KEY = 'ariosifi.favorites.v1';

export function parseFavorites(raw: string | null): FavoritesData {
  const empty: FavoritesData = { v: 1, tracks: [], stations: [] };
  try {
    const d = JSON.parse(raw || 'null');
    if (d?.v !== 1) return empty;
    const ids = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((i) => typeof i === 'string'))] : []);
    return { v: 1, tracks: ids(d.tracks), stations: ids(d.stations) }; // a short-lived "blocked" list is dropped here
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
