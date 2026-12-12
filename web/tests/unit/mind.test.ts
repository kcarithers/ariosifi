import { describe, expect, it } from 'vitest';
import { mindPhrase, mindZone } from '../../src/state/mind';

describe('state of mind line', () => {
  it('reads energy and attention as a state of mind, stable per track', () => {
    expect(mindZone({ energy: 0.2, attention: 0.85 })).toBe('low-high');
    expect(['Locked in', 'Deep focus', 'Quietly absorbed']).toContain(mindPhrase({ id: 'a', energy: 0.2, attention: 0.85 }));
    expect(['In the zone', 'Flow state', 'Fully engaged']).toContain(mindPhrase({ id: 'b', energy: 0.9, attention: 0.9 }));
    expect(['Drifting', 'Unwinding', 'At ease', 'Letting go']).toContain(mindPhrase({ id: 'c', energy: 0.1, attention: 0.1 }));
    expect(mindPhrase({ id: 'x', energy: 0.5, attention: 0.5 })).toBe(mindPhrase({ id: 'x', energy: 0.5, attention: 0.5 }));
  });
});
