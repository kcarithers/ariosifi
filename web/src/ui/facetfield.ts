// A live map for each Discover tab: the same field of tracks as the Flowfield, colored by that tab's
// choices (genre, mood, instrument...). Labels sit where each choice lives; pointing at a chip lights up
// its tracks and outlines its area; tapping a label picks it.

import { hullOf, type MapPoint } from '../flow/map';
import { StarSky, type FieldPoint } from './sky';

export interface FieldGroup {
  v: string;
  label: string;
  /** Indexes into `points` of the tracks in this choice. */
  members: number[];
  color?: string;
}

const PALETTE = ['#7cc6ff', '#ffb86b', '#9be37a', '#f58ad6', '#ffe066', '#b49bff', '#5ee0c8', '#ff8a7a'];
const OTHER = '#4a5561';
const MAX_LABELS = 8;
const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const pathOf = (pts: MapPoint[]) =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${(p.attention * 100).toFixed(2)} ${((1 - p.energy) * 100).toFixed(2)}`).join(' ') + ' Z';

export class FacetField {
  readonly sky: StarSky;
  private points: MapPoint[] = [];
  private groups: FieldGroup[] = [];
  private shown: FieldGroup[] = [];
  private selected = '';
  private focus: string | null = null;
  private hull: SVGPathElement;
  private labels: HTMLElement;
  private caption: HTMLElement;

  constructor(
    private root: HTMLElement,
    private onPick: (v: string) => void,
  ) {
    root.innerHTML = `
      <div class="ff-plot">
        <canvas class="fm-sky" aria-hidden="true"></canvas>
        <svg class="fm-shape" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="ff-hull" /></svg>
        <div class="ff-labels"></div>
        <span class="fm-axis-in y" aria-hidden="true">Energy ↑</span>
        <span class="fm-axis-in x" aria-hidden="true">Attention →</span>
      </div>
      <p class="ff-caption hint" aria-live="polite"></p>`;
    this.sky = new StarSky(root.querySelector('canvas')!, { small: true });
    this.hull = root.querySelector('.ff-hull')!;
    this.labels = root.querySelector('.ff-labels')!;
    this.caption = root.querySelector('.ff-caption')!;
    this.labels.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-v]');
      if (b) this.onPick(b.dataset.v!);
    });
  }

  /** Show a tab's choices. Groups keep their own color when given (stations); others get the palette by size. */
  render(points: MapPoint[], groups: FieldGroup[], selected: string) {
    this.points = points;
    this.groups = [...groups].sort((a, b) => b.members.length - a.members.length);
    let p = 0;
    for (const g of this.groups) g.color ??= p < PALETTE.length ? PALETTE[p++] : undefined;
    this.selected = selected;
    this.focus = null;
    this.paint();
  }

  /** Light up one choice while a chip is pointed at or focused; null returns to the picked one. */
  setFocus(v: string | null) {
    if (this.focus === v) return;
    this.focus = v;
    this.paint();
  }

  private paint() {
    const active = this.focus ?? this.selected;
    const act = this.groups.find((g) => g.v === active && g.members.length);
    // Each track takes the color of the biggest labeled choice it belongs to.
    const colorOf = new Array<string>(this.points.length).fill(OTHER);
    for (const g of [...this.groups].reverse()) if (g.color) for (const i of g.members) colorOf[i] = g.color;
    const inAct = new Set(act?.members ?? []);
    const pts: FieldPoint[] = this.points.map((q, i) => ({ ...q, color: act && inAct.has(i) ? act.color ?? '#fff' : colorOf[i], hi: !!act && inAct.has(i) }));
    this.sky.setPoints(pts);

    const hullPts = act ? hullOf(act.members.map((i) => this.points[i]), 0.02) : [];
    this.hull.setAttribute('d', hullPts.length >= 3 ? pathOf(hullPts) : '');
    this.hull.style.stroke = act?.color ?? '';

    // Labels: the biggest choices plus the active one, at the middle of their tracks, skipping overlaps.
    this.shown = this.groups.filter((g) => g.members.length).slice(0, MAX_LABELS);
    if (act && !this.shown.includes(act)) this.shown.push(act);
    const placed: { x: number; y: number }[] = [];
    const html: string[] = [];
    for (const g of act ? [act, ...this.shown.filter((x) => x !== act)] : this.shown) {
      const xs = g.members.map((i) => this.points[i].attention).sort((a, b) => a - b);
      const ys = g.members.map((i) => this.points[i].energy).sort((a, b) => a - b);
      const x = xs[xs.length >> 1];
      const y = 1 - ys[ys.length >> 1];
      if (g !== act && placed.some((q) => Math.abs(q.x - x) < 0.16 && Math.abs(q.y - y) < 0.09)) continue;
      placed.push({ x, y });
      const on = g === act;
      html.push(
        `<button type="button" class="ff-label${on ? ' on' : ''}" data-v="${esc(g.v)}" style="left:${(Math.min(0.88, Math.max(0.12, x)) * 100).toFixed(1)}%;top:${(Math.min(0.9, Math.max(0.1, y)) * 100).toFixed(1)}%;--c:${g.color ?? '#cfd6de'}" tabindex="-1">${esc(g.label)}</button>`,
      );
    }
    this.labels.innerHTML = html.join('');
    this.caption.textContent = act
      ? `${act.label}: ${act.members.length} track${act.members.length === 1 ? '' : 's'}, outlined on the map.`
      : 'Each color is a choice below. Point at one to see where it sits, or tap a label to play it.';
  }
}
