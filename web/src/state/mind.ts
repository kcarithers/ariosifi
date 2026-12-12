// "State of mind" line under the logo: a few words for how the current music is meant to leave you
// (not a description of the music), from its energy (calm to lively) and attention (background to
// engaging). Several phrasings per zone, picked stably per track, so it doesn't read robotic.

const PHRASES: Record<string, string[]> = {
  'low-low': ['Drifting', 'Unwinding', 'At ease', 'Letting go'],
  'low-mid': ['Calm and present', 'Quiet focus', 'Softly centered'],
  'low-high': ['Locked in', 'Deep focus', 'Quietly absorbed'],
  'mid-low': ['Relaxed but awake', 'Easygoing', 'Loose and light'],
  'mid-mid': ['Steady', 'Settling in', 'Balanced', 'Even keel'],
  'mid-high': ['Focused', 'Dialed in', 'Clear-headed'],
  'high-low': ['Light and lifted', 'Easy momentum', 'Upbeat and loose'],
  'high-mid': ['Energized', 'Moving forward', 'Up and running'],
  'high-high': ['In the zone', 'Flow state', 'Fully engaged'],
};

const band = (v: number) => (v < 0.38 ? 'low' : v > 0.62 ? 'high' : 'mid');

export function mindZone(t: { energy: number; attention: number }): string {
  return `${band(t.energy)}-${band(t.attention)}`;
}

/** A short state-of-mind phrase for a track; the same track always gets the same phrase. */
export function mindPhrase(t: { id: string; energy: number; attention: number }): string {
  const list = PHRASES[mindZone(t)];
  let h = 0;
  for (const c of t.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}
