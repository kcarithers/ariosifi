import { describe, expect, it } from 'vitest';
import { applyHandoff, handoffUrl, HANDOFF_PARAM, NEW_ORIGIN } from '../../src/handoff';

function mem(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    m,
  };
}

describe('domain handoff', () => {
  it('moves to the new origin, keeping path and query', () => {
    expect(handoffUrl({ pathname: '/', search: '?view=music' }, mem())).toBe(`${NEW_ORIGIN}/?view=music`);
    expect(handoffUrl({ pathname: '/', search: '' }, null)).toBe(`${NEW_ORIGIN}/`);
  });

  it('carries only Ariosifi keys and round-trips them', () => {
    const old = mem({ 'ariosifi.favorites.v1': '{"v":1,"tracks":["a"]}', 'ariosifi.listens.v1': '[1,2]', other: 'x' });
    const url = handoffUrl({ pathname: '/', search: '' }, old);
    expect(url).toContain(`#${HANDOFF_PARAM}`);
    const fresh = mem();
    expect(applyHandoff(new URL(url).hash, fresh)).toBe(2);
    expect(fresh.m.get('ariosifi.favorites.v1')).toBe('{"v":1,"tracks":["a"]}');
    expect(fresh.m.has('other')).toBe(false);
  });

  it('never overwrites data already saved at the new address', () => {
    const url = handoffUrl({ pathname: '/', search: '' }, mem({ 'ariosifi.mapLook': 'old' }));
    const fresh = mem({ 'ariosifi.mapLook': 'new' });
    expect(applyHandoff(new URL(url).hash, fresh)).toBe(0);
    expect(fresh.m.get('ariosifi.mapLook')).toBe('new');
  });

  it('ignores other fragments and damaged links', () => {
    expect(applyHandoff('#top', mem())).toBe(-1);
    expect(applyHandoff(`#${HANDOFF_PARAM}%7Bbroken`, mem())).toBe(0);
  });
});
