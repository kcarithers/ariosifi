// What you listen to, saved on this device for "My Sound". Kept as per-track totals (bounded by the
// catalog size) plus a per-day total, never a growing event log.

export interface ListenStats {
  /** Times played past the first 20 s. */
  plays: number;
  /** Seconds heard in total. */
  sec: number;
  /** Times left within the first 20 s (skipped). */
  skips: number;
  /** Last heard, epoch ms. */
  last: number;
}

export interface ListensData {
  v: 1;
  tracks: Record<string, ListenStats>;
  /** Seconds heard per local day, 'YYYY-MM-DD'. */
  days: Record<string, number>;
  since: number;
  /** Per-track totals for one local day only (replaced when the day changes), for My Sound "Today". */
  today?: { day: string; tracks: Record<string, ListenStats> };
}

export const LISTENS_KEY = 'ariosifi.listens.v1';
/** Heard this long, a track counts as played; less, it counts as skipped. */
export const PLAY_SEC = 20;

export function parseListens(raw: string | null, now = Date.now()): ListensData {
  const empty: ListensData = { v: 1, tracks: {}, days: {}, since: now };
  try {
    const d = JSON.parse(raw || 'null');
    if (d?.v !== 1 || typeof d.tracks !== 'object') return empty;
    return { v: 1, tracks: d.tracks ?? {}, days: d.days ?? {}, since: d.since ?? now, today: d.today?.day && typeof d.today.tracks === 'object' ? d.today : undefined };
  } catch {
    return empty;
  }
}

const dayOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export class Listens {
  data: ListensData;
  private cur: { id: string; sec: number } | null = null;
  private dirty = 0;

  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage) {
    this.data = parseListens(store?.getItem(LISTENS_KEY) ?? null);
  }

  private stat(id: string): ListenStats {
    return (this.data.tracks[id] ??= { plays: 0, sec: 0, skips: 0, last: 0 });
  }

  private todayStat(id: string, now = Date.now()): ListenStats {
    const day = dayOf(now);
    if (this.data.today?.day !== day) this.data.today = { day, tracks: {} };
    return (this.data.today.tracks[id] ??= { plays: 0, sec: 0, skips: 0, last: 0 });
  }

  /** Per-track totals for all time, or for today only. */
  tracksFor(range: 'all' | 'today', now = Date.now()): Record<string, ListenStats> {
    if (range === 'all') return this.data.tracks;
    return this.data.today?.day === dayOf(now) ? this.data.today.tracks : {};
  }

  /** A new track started (or null: nothing playing). Closes out the previous one as played or skipped. */
  start(id: string | null, now = Date.now()) {
    if (this.cur?.id === id) return;
    this.close();
    if (id) {
      this.cur = { id, sec: 0 };
      this.stat(id).last = now;
    }
  }

  private close() {
    const c = this.cur;
    this.cur = null;
    if (!c) return;
    // Today's row exists only if the track was heard today (ticks create it).
    const t = this.data.today?.tracks[c.id];
    for (const s of t ? [this.stat(c.id), t] : [this.stat(c.id)]) {
      if (c.sec >= PLAY_SEC) s.plays++;
      else if (c.sec > 0.5) s.skips++;
    }
    this.save();
  }

  /** Add listening time to the playing track. */
  tick(id: string, sec: number, now = Date.now()) {
    if (!(sec > 0) || sec > 5) return; // ignore gaps (a sleeping tab)
    if (this.cur?.id !== id) this.start(id, now);
    for (const s of [this.stat(id), this.todayStat(id, now)]) {
      s.sec += sec;
      s.last = now;
    }
    this.cur!.sec += sec;
    const d = dayOf(now);
    this.data.days[d] = (this.data.days[d] ?? 0) + sec;
    if ((this.dirty += sec) >= 10) this.save();
  }

  save() {
    this.dirty = 0;
    try {
      this.store?.setItem(LISTENS_KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or blocked: keep counting in memory */
    }
  }

  clear(now = Date.now()) {
    this.cur = null;
    this.data = { v: 1, tracks: {}, days: {}, since: now };
    this.save();
  }
}
