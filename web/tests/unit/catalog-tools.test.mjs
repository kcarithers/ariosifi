import { describe, expect, it } from 'vitest';
import { coverage, coverageMarkdown, level, quarantine, republish, setReview, unpublish, validateCatalog } from '../../scripts/lib/catalog-tools.mjs';

const tr = (id, extra = {}) => ({ id, title: id, station: 's1', genre: 'Jazz', energy: 0.5, attention: 0.5, durationSec: 200, url: `m/${id}.m4a`, tier: 'free', moods: ['Calm'], activities: ['Reading'], ...extra });
const reg = {
  stations: [{ id: 's1', name: 'One', status: 'live' }, { id: 's2', name: 'Two', status: 'live' }],
  environments: [{ id: 'e1', suggestedSounds: ['amb-a', 'amb-missing'] }],
  presets: [{ id: 'p1', environment: 'nope', sounds: [{ id: 'amb-a', volume: 0.2 }] }],
  themes: [{ id: 't1', stations: ['s1', 'ghost'] }],
};
const cat = (tracks) => ({ schemaVersion: 2, tracks, ambient: [{ id: 'amb-a', kind: 'loop', url: 'a.m4a', loopStart: 1, loopEnd: 9, tier: 'free' }] });

describe('validateCatalog', () => {
  it('passes a clean catalog', () => {
    const r = validateCatalog(cat([tr('a'), tr('b', { station: 's2' })]), { stations: reg.stations });
    expect(r.errors).toEqual([]);
    expect(r.stats.playable).toBe(2);
  });
  it('reports broken records and references', () => {
    const r = validateCatalog(
      cat([tr('a'), tr('a'), tr('b', { energy: 1.4, station: 'zzz', tier: 'gold', url: 'm/a.m4a' }), tr('v', { analysis: { vocalFrac: 0.3 } })]),
      reg,
    );
    const msgs = r.errors.map((e) => `${e.id}:${e.field}`);
    expect(msgs).toEqual(expect.arrayContaining(['a:id', 'b:energy', 'b:station', 'b:tier', 'b:url', 'v:vocals', 'p1:environment', 't1:stations']));
    expect(r.warnings.map((w) => `${w.id}:${w.field}`)).toEqual(expect.arrayContaining(['e1:suggestedSounds', 's2:station']));
  });
  it('does not flag vocals on a quarantined track as an error', () => {
    const r = validateCatalog(cat([tr('v', { review: 'quarantined', analysis: { vocalFrac: 0.3 } })]), {});
    expect(r.errors).toEqual([]);
    expect(r.stats.quarantined).toBe(1);
  });
});

describe('edits keep records (no dangling references)', () => {
  it('quarantines, approves, unpublishes and republishes idempotently', () => {
    const c = cat([tr('a'), tr('b')]);
    expect(quarantine(c, ['a', 'x'], 'hum at 1:20')).toEqual({ changed: ['a'], missing: ['x'] });
    expect(quarantine(c, ['a'], 'hum at 1:20').changed).toEqual([]);
    expect(c.tracks[0]).toMatchObject({ review: 'quarantined', reviewNote: 'hum at 1:20' });
    expect(setReview(c, ['a'], 'approved').changed).toEqual(['a']);
    expect(c.tracks[0].reviewNote).toBeUndefined();
    expect(unpublish(c, ['b']).changed).toEqual(['b']);
    expect(c.tracks).toHaveLength(2);
    expect(validateCatalog(c, {}).stats.playable).toBe(1);
    expect(republish(c, ['b', 'b']).changed).toEqual(['b']);
    expect(c.tracks[1].published).toBeUndefined();
  });
});

describe('coverage', () => {
  it('counts playable tracks per energy/attention third and lists empty cells', () => {
    expect([level(0), level(0.34), level(0.99)]).toEqual(['low', 'mid', 'high']);
    const c = cat([tr('a', { energy: 0.9, attention: 0.1 }), tr('b', { energy: 0.1, attention: 0.1 }), tr('q', { energy: 0.5, review: 'quarantined' })]);
    const cov = coverage(c, { stations: reg.stations });
    expect(cov.total).toBe(2);
    expect(cov.overall['high-low']).toBe(1);
    expect(cov.gaps).toContain('mid-mid');
    expect(cov.groups.s2.total).toBe(0);
    const md = coverageMarkdown(cov, { s1: 'One' });
    expect(md).toContain('| One | 2 |');
    expect(md).toContain('High energy / low attention');
  });
});

describe('rename', () => {
  it('renames, keeps the original title once, and restores it', async () => {
    const { rename, restoreTitles } = await import('../../scripts/lib/catalog-tools.mjs');
    const c = cat([tr('a', { title: 'The Drafting Table', provenance: { source: 'gemini-carbon' } }), tr('b')]);
    expect(rename(c, { a: 'Signal Lock', zz: 'Nope' })).toEqual({ changed: ['a'], missing: ['zz'] });
    rename(c, { a: 'Grid Runner' });
    expect(c.tracks[0].title).toBe('Grid Runner');
    expect(c.tracks[0].provenance.geminiTitle).toBe('The Drafting Table');
    expect(restoreTitles(c, ['a', 'b']).changed).toEqual(['a']);
    expect(c.tracks[0].title).toBe('The Drafting Table');
    expect(c.tracks[0].provenance.geminiTitle).toBeUndefined();
  });
  it('warns about repeated titles', () => {
    const r = validateCatalog(cat([tr('a', { title: 'Same' }), tr('b', { title: 'same ' })]), {});
    expect(r.warnings.map((w) => `${w.id}:${w.field}`)).toContain('b:title');
  });
});

describe('moveStation', () => {
  it('moves, remembers the first station, and restores it', async () => {
    const { moveStation, restoreStations } = await import('../../scripts/lib/catalog-tools.mjs');
    const c = cat([tr('a', { provenance: {} })]);
    expect(moveStation(c, { a: 's2' }).changed).toEqual(['a']);
    moveStation(c, { a: 's3' });
    expect(c.tracks[0].station).toBe('s3');
    expect(c.tracks[0].provenance.originalStation).toBe('s1');
    expect(restoreStations(c, ['a']).changed).toEqual(['a']);
    expect(c.tracks[0].station).toBe('s1');
    expect(c.tracks[0].provenance.originalStation).toBeUndefined();
  });
});
