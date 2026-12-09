// Playback reliability helpers: retry with backoff after failed loads, and slow-connection detection.
// Pure logic with an injectable clock so it can be unit tested.

export const BACKOFF_MS = [5000, 10000, 20000, 40000, 60000];
/** Failures in a row before playback backs off instead of trying the next track. */
export const FAILS_BEFORE_BACKOFF = 3;
/** A track that failed is skipped by the queue for this long. */
export const FAILED_TTL_MS = 10 * 60 * 1000;

export class RetryPolicy {
  private failedAt = new Map<string, number>();
  private consecutive = 0;
  private level = 0;
  private blockedUntil = 0;

  constructor(private now: () => number = Date.now) {}

  /** Record a failed load. Returns how long to wait before trying again (0 = try another track now). */
  failed(id: string, offline = false): { backoffMs: number } {
    this.failedAt.set(id, this.now());
    this.consecutive++;
    if (!offline && this.consecutive < FAILS_BEFORE_BACKOFF) return { backoffMs: 0 };
    const ms = BACKOFF_MS[Math.min(this.level, BACKOFF_MS.length - 1)];
    this.level++;
    this.blockedUntil = this.now() + ms;
    return { backoffMs: ms };
  }

  /** True while waiting out a backoff: the queue shouldn't start new loads. */
  blocked(): boolean {
    return this.now() < this.blockedUntil;
  }

  isFailed(id: string): boolean {
    const t = this.failedAt.get(id);
    return t != null && this.now() - t < FAILED_TTL_MS;
  }

  /** "Retry now" or the connection came back: give every track another chance. */
  allowNow() {
    this.blockedUntil = 0;
    this.failedAt.clear();
  }

  /** A track loaded. Returns true if this ended a run of failures (worth telling the listener). */
  succeeded(): boolean {
    const wasFailing = this.level > 0;
    this.consecutive = 0;
    this.level = 0;
    this.blockedUntil = 0;
    return wasFailing;
  }
}

interface ConnectionLike {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (t: 'change', fn: () => void) => void;
}

/** Stalls within this window that mark the connection as slow. */
export const STALL_WINDOW_MS = 5 * 60 * 1000;
export const STALLS_FOR_SLOW = 3;

export function isSlowConnection(c: ConnectionLike | undefined | null): boolean {
  if (!c) return false;
  return !!c.saveData || ['slow-2g', '2g', '3g'].includes(c.effectiveType ?? '');
}

/**
 * Low-bandwidth mode turns on when the browser reports Data Saver or a slow connection type, or when
 * music keeps stalling. It turns off when the browser reports a fast connection again.
 */
export class NetworkWatch {
  low = false;
  private stalls: number[] = [];
  private stallLow = false;

  constructor(
    private onChange: (low: boolean) => void,
    private conn: ConnectionLike | null = (globalThis.navigator as Navigator & { connection?: ConnectionLike })?.connection ?? null,
    private now: () => number = Date.now,
  ) {
    this.conn?.addEventListener?.('change', () => {
      if (!isSlowConnection(this.conn)) this.stallLow = false;
      this.update();
    });
    this.update();
  }

  noteStall() {
    const t = this.now();
    this.stalls = this.stalls.filter((s) => t - s < STALL_WINDOW_MS);
    this.stalls.push(t);
    if (this.stalls.length >= STALLS_FOR_SLOW) this.stallLow = true;
    this.update();
  }

  private update() {
    const low = this.stallLow || isSlowConnection(this.conn);
    if (low !== this.low) {
      this.low = low;
      this.onChange(low);
    }
  }
}
