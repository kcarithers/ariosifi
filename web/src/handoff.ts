// Moving house: the app now lives at ariosifi.app (Kyle, 2026-12-12).
// Saved data (favorites, shapes, listening history, off stations, settings) sits in localStorage,
// which belongs to one web address, so it would not follow a plain redirect. Instead the old
// address packs its saved data into the URL fragment (never sent to any server) and moves to the
// new address, which unpacks it before the rest of the app reads storage. Imported first in main.ts.

export const OLD_HOST = 'ariosifi.vercel.app';
export const NEW_ORIGIN = 'https://ariosifi.app';
export const HANDOFF_PARAM = 'ariosifi-import=';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'key'> & { readonly length: number };

/** Only keys this app writes travel. */
const ours = (k: string) => k.startsWith('ariosifi');

/** The new-address URL for the page at `loc`, carrying `store`'s saved data when there is any. */
export function handoffUrl(loc: Pick<Location, 'pathname' | 'search'>, store: Store | null): string {
  const data: Record<string, string> = {};
  if (store) {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      const v = k !== null && ours(k) ? store.getItem(k) : null;
      if (k !== null && v !== null) data[k] = v;
    }
  }
  const base = NEW_ORIGIN + loc.pathname + loc.search;
  return Object.keys(data).length ? `${base}#${HANDOFF_PARAM}${encodeURIComponent(JSON.stringify(data))}` : base;
}

/**
 * Unpacks a handoff fragment into `store`. Keys already saved at the new address are kept, so a
 * stale link can never overwrite newer data. Returns how many keys were written, or -1 when the
 * fragment is not a handoff.
 */
export function applyHandoff(hash: string, store: Pick<Storage, 'getItem' | 'setItem'>): number {
  const at = hash.indexOf(HANDOFF_PARAM);
  if (at < 0) return -1;
  let n = 0;
  try {
    const data = JSON.parse(decodeURIComponent(hash.slice(at + HANDOFF_PARAM.length)));
    if (!data || typeof data !== 'object') return 0;
    for (const [k, v] of Object.entries(data)) {
      if (!ours(k) || typeof v !== 'string' || store.getItem(k) !== null) continue;
      store.setItem(k, v);
      n++;
    }
  } catch {
    // A damaged link just means nothing to import.
  }
  return n;
}

function run() {
  if (typeof window === 'undefined') return;
  let store: Storage | null = null;
  try {
    store = window.localStorage;
  } catch {
    store = null;
  }
  if (location.hostname === OLD_HOST) {
    location.replace(handoffUrl(location, store));
    // Stop the old copy from booting while the browser leaves.
    throw new Error('Ariosifi has moved to ariosifi.app');
  }
  if (store && location.hash.includes(HANDOFF_PARAM)) {
    applyHandoff(location.hash, store);
    history.replaceState(null, '', location.pathname + location.search);
  }
}

run();
