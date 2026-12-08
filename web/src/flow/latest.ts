// Latest-commit coordination (FM-03): drags give immediate feedback, queue updates are coalesced,
// and only the newest request is allowed to take effect when async work finishes out of order.

export class LatestCommit<T> {
  private gen = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: T | null = null;
  committed: T | null = null;
  commits = 0;

  constructor(
    private readonly apply: (value: T, isCurrent: () => boolean) => void | Promise<void>,
    private readonly delayMs = 250,
  ) {}

  /** Record a value during a drag. Commits after `delayMs` of quiet. */
  request(value: T): void {
    this.pending = value;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.delayMs);
  }

  /** Commit right away (pointer up, keyboard step, slider change end). */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.pending == null) return Promise.resolve();
    const v = this.pending;
    this.pending = null;
    const g = ++this.gen;
    this.committed = v;
    this.commits++;
    return Promise.resolve(this.apply(v, () => g === this.gen));
  }
}
