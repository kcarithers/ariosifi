import { describe, expect, it, vi } from 'vitest';
import { LatestCommit } from '../../src/flow/latest';

describe('latest commit', () => {
  it('coalesces a rapid drag into one commit of the final value', async () => {
    vi.useFakeTimers();
    const seen: number[] = [];
    const lc = new LatestCommit<number>((v) => void seen.push(v), 250);
    for (let i = 0; i < 50; i++) lc.request(i);
    await vi.advanceTimersByTimeAsync(300);
    expect(seen).toEqual([49]);
    vi.useRealTimers();
  });
  it('lets only the newest commit take effect when async work finishes out of order', async () => {
    const applied: number[] = [];
    const delays = [60, 10];
    const lc = new LatestCommit<number>(async (v, isCurrent) => {
      await new Promise((r) => setTimeout(r, delays[v]));
      if (isCurrent()) applied.push(v);
    }, 0);
    lc.request(0);
    const a = lc.flush();
    lc.request(1);
    const b = lc.flush();
    await Promise.all([a, b]);
    expect(applied).toEqual([1]);
  });
});
