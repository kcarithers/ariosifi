// The Flowfield (spec: Flow Map, FM-01, FM-02): every track is a dot on a 2D plot of attention by energy,
// plus two labeled sliders that share one state. Steer mode moves the target (immediate visual feedback,
// `onCommit` on pointer up or a keyboard/slider change). Box and Draw modes outline an area of the sky:
// only the tracks inside it play, and the shape can be saved as a zone to play again later.

import { snap, toPercent, type MapPoint } from '../flow/map';
import type { Constellation, Constellations } from '../state/constellations';
import { FIELD_STYLES, StarSky, type FieldPoint, type FieldStyle } from './sky';

const LOOK_KEY = 'ariosifi.mapLook';
export function savedLook(): FieldStyle {
  try {
    const v = localStorage.getItem(LOOK_KEY) as FieldStyle | null;
    return v && FIELD_STYLES.includes(v) ? v : 'ripple';
  } catch {
    return 'ripple';
  }
}

/** The feature's name everywhere it is shown. One place to change it. */
export const MAP_NAME = 'Flowfield';
/** How long a finger must rest on the map before the music follows (Kyle 2026-12-11). */
export const HOLD_MS = 1000;

export type DrawMode = 'steer' | 'box' | 'lasso';
export interface Region {
  kind: 'box' | 'lasso';
  points: MapPoint[];
  /** Set when it came from (or was saved as) a constellation. */
  id?: string;
  name?: string;
}

export interface FlowMapOptions {
  root: HTMLElement;
  initial: MapPoint;
  onInput: (p: MapPoint) => void; // every move (visual only)
  onCommit: (p: MapPoint) => void; // committed selection
  /** Eligible tracks near a point; drives the thin-coverage note (FM-04). */
  coverage?: (p: MapPoint) => number;
  /** A shape was drawn, picked from the saved constellations, or cleared (null). */
  onRegion?: (r: Region | null) => void;
  /** "Play now" on the shape bar. */
  onPlayRegion?: () => void;
  /** Playable tracks inside a shape. */
  countIn?: (poly: MapPoint[]) => number;
  constellations?: Constellations;
  /** The look changed (Ripple or Sonar), so other maps can follow. */
  onLook?: (s: FieldStyle) => void;
}

const pathOf = (pts: MapPoint[], close = true) =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${(p.attention * 100).toFixed(2)} ${((1 - p.energy) * 100).toFixed(2)}`).join(' ') + (close ? ' Z' : '');
const escHtml = (x: string) => x.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** A small picture of a shape, for constellation chips and Home. */
export function shapeIcon(points: MapPoint[]) {
  return `<svg class="cst-icon" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${pathOf(points)}" /></svg>`;
}

export class FlowMap {
  private plot: HTMLDivElement;
  /** Inner box the dots, shapes and markers live in: inset from the edges so no dot sits on a border. */
  private frameEl: HTMLElement;
  private frame() { return this.frameEl.getBoundingClientRect(); }
  private target: HTMLDivElement;
  private actual: HTMLDivElement;
  private readout: HTMLElement;
  private live: HTMLElement;
  value: MapPoint;

  constructor(private o: FlowMapOptions) {
    this.value = { attention: snap(o.initial.attention), energy: snap(o.initial.energy) };
    o.root.innerHTML = `
      <div class="fm-tools">
        <div class="fm-modes" role="group" aria-label="What dragging on the ${MAP_NAME} does">
          <button type="button" data-mode="steer" aria-pressed="true" title="Point at the music you want"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>Point</button>
          <button type="button" data-mode="box" aria-pressed="false" title="Drag a box around the music you want"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="1.5" stroke-dasharray="3 2.5"/></svg>Box</button>
          <button type="button" data-mode="lasso" aria-pressed="false" title="Draw any shape around the music you want"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 14c-2-4 1-9 7-9s9 3 8 7-6 5-9 4-5 1-4 4"/></svg>Draw</button>
        </div>
        <p class="fm-tip hint"></p>
        <div class="fm-looks" role="tablist" aria-label="Look">
          <button type="button" role="tab" data-look="ripple" aria-selected="false">Ripple</button>
          <button type="button" role="tab" data-look="sonar" aria-selected="false">Sonar</button>
          <button type="button" role="tab" data-look="atoms" aria-selected="false">Atoms</button>
          <button type="button" role="tab" data-look="constellation" aria-selected="false">Constellation</button>
          <button type="button" role="tab" data-look="tide" aria-selected="false">Tide</button>
          <button type="button" role="tab" data-look="fireflies" aria-selected="false">Fireflies</button>
          <button type="button" role="tab" data-look="weave" aria-selected="false">Weave</button>
          <button type="button" role="tab" data-look="rain" aria-selected="false">Rain</button>
        </div>
      </div>
      <div class="fm-wrap">
        <span class="fm-axis fm-y" aria-hidden="true">Energy →</span>
        <div class="fm-plot" role="group" tabindex="0" aria-label="${MAP_NAME}: every dot is a track. Arrow keys move the target; the sliders below do the same.">
          <canvas class="fm-sky" aria-hidden="true"></canvas>
          <span class="fm-corner tl" aria-hidden="true">Lively background</span>
          <span class="fm-corner tr" aria-hidden="true">Active focus</span>
          <span class="fm-corner bl" aria-hidden="true">Quiet background</span>
          <span class="fm-corner br" aria-hidden="true">Immersive</span>
          <span class="fm-in-axis y" aria-hidden="true">Energy →</span>
          <span class="fm-in-axis x" aria-hidden="true">Attention →</span>
          <span class="fm-in-read" aria-hidden="true"></span>
          <div class="fm-frame">
            <svg class="fm-shape" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="fm-station-path" /><path class="fm-region-path" /><path class="fm-draft" /></svg>
            <span class="fm-station-label" hidden></span>
            <div class="fm-actual" title="Now playing" aria-hidden="true"></div>
            <div class="fm-target" title="Your target" aria-hidden="true"></div>
          </div>
        </div>
        <span class="fm-axis fm-x" aria-hidden="true">Attention →</span>
      </div>
      <div class="fm-region" hidden>
        <p class="fm-region-text"></p>
        <div class="fm-region-actions">
          <button type="button" class="primary fm-play">Play now</button>
          <form class="fm-save"><input class="fm-name" maxlength="40" aria-label="Zone name" placeholder="Name this zone" /><button type="submit">Save</button></form>
          <button type="button" class="fm-clear">Clear shape</button>
        </div>
      </div>
      <div class="fm-saved" hidden>
        <h3>Your zones</h3>
        <div class="fm-saved-list"></div>
      </div>
      <p class="fm-readout"></p>
      <p class="fm-coverage hint"></p>
      <p class="sr-only" aria-live="polite"></p>`;
    this.plot = o.root.querySelector('.fm-plot')!;
    this.frameEl = o.root.querySelector('.fm-frame')!;
    this.target = o.root.querySelector('.fm-target')!;
    this.actual = o.root.querySelector('.fm-actual')!;
    this.readout = o.root.querySelector('.fm-readout')!;
    this.live = o.root.querySelector('[aria-live]')!;
    this.cov = o.root.querySelector('.fm-coverage')!;
    this.sky = new StarSky(o.root.querySelector<HTMLCanvasElement>('.fm-sky')!, { style: savedLook() });
    const looks = o.root.querySelectorAll<HTMLButtonElement>('.fm-looks [data-look]');
    const markLook = () => looks.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.look === this.sky.style)));
    markLook();
    looks.forEach((b) =>
      b.addEventListener('click', () => {
        const s = b.dataset.look as FieldStyle;
        this.sky.setStyle(s);
        try {
          localStorage.setItem(LOOK_KEY, s);
        } catch {
          /* fine */
        }
        markLook();
        o.onLook?.(s);
      }),
    );
    this.regionPath = o.root.querySelector('.fm-region-path')!;
    this.draft = o.root.querySelector('.fm-draft')!;
    this.regionBar = o.root.querySelector('.fm-region')!;
    this.savedBox = o.root.querySelector('.fm-saved')!;
    this.bindModes();
    this.bindRegionBar();
    o.constellations?.onChange(() => this.renderSaved());
    this.renderSaved();
    this.setMode('steer');
    this.bindPointer();
    this.bindKeys();
    this.render(null);
  }

  private actualPoint: MapPoint | null = null;
  private cov: HTMLElement;
  readonly sky: StarSky;
  private regionPath: SVGPathElement;
  private draft: SVGPathElement;
  private regionBar: HTMLElement;
  private savedBox: HTMLElement;
  mode: DrawMode = 'steer';
  region: Region | null = null;

  /** Outline a station's part of the sky (the hull around its tracks), or none. */
  setStationArea(area: { name: string; points: MapPoint[]; color?: string } | null) {
    const path = this.o.root.querySelector('.fm-station-path')!;
    const label = this.o.root.querySelector<HTMLElement>('.fm-station-label')!;
    const ok = !!area && area.points.length >= 3;
    path.setAttribute('d', ok ? pathOf(area!.points) : '');
    label.hidden = !ok;
    if (!ok) return;
    const top = area!.points.reduce((m, p) => (p.energy > m.energy ? p : m));
    label.textContent = area!.name;
    (path as SVGPathElement).style.stroke = area!.color ?? '';
    (path as SVGPathElement).style.fill = area!.color ? `color-mix(in srgb, ${area!.color} 10%, transparent)` : '';
    label.style.color = area!.color ?? '';
    label.style.borderColor = area!.color ?? '';
    label.style.left = `${Math.min(85, Math.max(15, top.attention * 100))}%`;
    label.style.top = `${(1 - top.energy) * 100}%`;
    label.classList.toggle('below', top.energy > 0.9);
  }

  /** One star per track the current selection can play, so thin areas of the sky are visible. */
  setPoints(points: FieldPoint[]) {
    this.sky.setPoints(points);
    this.render(null);
  }

  get starCount() {
    return this.sky.count;
  }

  setMode(m: DrawMode) {
    this.mode = m;
    for (const b of this.o.root.querySelectorAll<HTMLButtonElement>('.fm-modes [data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
    this.plot.dataset.mode = m;
    this.o.root.querySelector('.fm-tip')!.textContent =
      m === 'steer'
        ? 'Hold a spot for a second to steer there. Or pick Box or Draw to outline the music you want.'
        : m === 'box'
          ? 'Drag a box over the dots you want to hear.'
          : 'Draw a loop around the dots you want to hear.';
  }

  /** Show a shape (or none) without telling the app; used on load and when the app clears it. */
  setRegion(r: Region | null) {
    this.region = r;
    this.sky.setRegion(r?.points ?? null);
    this.regionPath.setAttribute('d', r ? pathOf(r.points) : '');
    this.plot.classList.toggle('has-region', !!r);
    this.renderRegionBar();
    this.renderSaved();
    this.render(null);
  }

  /** Pick a saved constellation: it becomes the playing shape. */
  selectConstellation(id: string) {
    const c = this.o.constellations?.get(id);
    if (!c) return;
    this.applyRegion({ kind: c.kind, points: c.points, id: c.id, name: c.name });
  }

  private applyRegion(r: Region | null) {
    this.setRegion(r);
    this.live.textContent = r ? `${r.name ?? 'Shape'} selected: ${this.countText(r.points)}.` : 'Shape cleared.';
    this.o.onRegion?.(r);
  }

  private countText(points: MapPoint[]) {
    const n = this.o.countIn?.(points) ?? 0;
    return n === 0 ? 'no tracks inside yet' : `${n} track${n === 1 ? '' : 's'} inside`;
  }

  private bindModes() {
    for (const b of this.o.root.querySelectorAll<HTMLButtonElement>('.fm-modes [data-mode]')) b.addEventListener('click', () => this.setMode(b.dataset.mode as DrawMode));
  }

  private bindRegionBar() {
    const bar = this.regionBar;
    bar.querySelector('.fm-play')!.addEventListener('click', () => this.o.onPlayRegion?.());
    bar.querySelector('.fm-clear')!.addEventListener('click', () => this.applyRegion(null));
    bar.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const r = this.region;
      const store = this.o.constellations;
      if (!r || !store) return;
      const input = bar.querySelector<HTMLInputElement>('.fm-name')!;
      const c = store.add(input.value, r.kind, r.points);
      input.value = '';
      this.region = { ...r, id: c.id, name: c.name };
      this.o.onRegion?.(this.region);
      this.live.textContent = `Saved ${c.name}.`;
      this.renderRegionBar();
      this.renderSaved();
    });
    this.savedBox.addEventListener('click', (e) => {
      const del = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-del]');
      if (del) {
        const id = del.dataset.del!;
        const name = this.o.constellations?.get(id)?.name;
        this.o.constellations?.remove(id);
        if (this.region?.id === id) {
          this.region = { ...this.region, id: undefined, name: undefined };
          this.o.onRegion?.(this.region);
          this.renderRegionBar();
        }
        this.live.textContent = `Removed ${name ?? 'zone'}.`;
        return;
      }
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-cst]');
      if (b) {
        this.selectConstellation(b.dataset.cst!);
        this.o.onPlayRegion?.();
      }
    });
  }

  private renderRegionBar() {
    const r = this.region;
    this.regionBar.hidden = !r;
    if (!r) return;
    this.regionBar.querySelector('.fm-region-text')!.innerHTML =
      `<strong>${escHtml(r.name ?? (r.kind === 'box' ? 'Your box' : 'Your shape'))}</strong> · ${this.countText(r.points)}. The radio shuffles through them.`;
    this.regionBar.querySelector<HTMLFormElement>('.fm-save')!.hidden = !!r.id || !this.o.constellations;
  }

  private renderSaved() {
    const list: Constellation[] = this.o.constellations?.list ?? [];
    this.savedBox.hidden = !list.length;
    this.savedBox.querySelector('.fm-saved-list')!.innerHTML = list
      .map(
        (c) =>
          `<span class="cst-pair"><button type="button" class="cst${this.region?.id === c.id ? ' active' : ''}" data-cst="${c.id}" aria-pressed="${this.region?.id === c.id}">${shapeIcon(c.points)}<span>${escHtml(c.name)}</span></button>` +
          `<button type="button" class="cst-del" data-del="${c.id}" aria-label="Delete ${escHtml(c.name)}" title="Delete">×</button></span>`,
      )
      .join('');
  }

  /** Arrow keys on the plot: 1 step, Shift = 10 steps. Commits after a 1 s pause, like the hold. */
  private bindKeys() {
    let t: ReturnType<typeof setTimeout> | null = null;
    this.plot.addEventListener('keydown', (e) => {
      const step = (e.shiftKey ? 10 : 1) / 99;
      const v = { ...this.value };
      if (e.key === 'ArrowLeft') v.attention -= step;
      else if (e.key === 'ArrowRight') v.attention += step;
      else if (e.key === 'ArrowUp') v.energy += step;
      else if (e.key === 'ArrowDown') v.energy -= step;
      else return;
      e.preventDefault();
      if (this.region) this.applyRegion(null);
      this.value = { attention: snap(v.attention), energy: snap(v.energy) };
      this.render(null);
      this.o.onInput(this.value);
      if (t) clearTimeout(t);
      t = setTimeout(() => this.commit(), HOLD_MS);
    });
  }

  setActual(p: MapPoint | null) {
    this.actualPoint = p;
    this.render(null);
  }

  /** Move the target without committing (e.g. a preset's music configuration). */
  setValue(p: MapPoint) {
    this.value = { attention: snap(p.attention), energy: snap(p.energy) };
    this.render(null);
  }

  private bindPointer() {
    let dragging = false;
    // Kyle 2026-12-11: nothing changes until the finger rests on a spot for 1 s. Moving restarts the hold;
    // letting go early puts the ring back where the music is aimed.
    let hold: ReturnType<typeof setTimeout> | null = null;
    let anchor: MapPoint | null = null;
    let held = false;
    let committed = this.value;
    const stopHold = () => {
      if (hold) clearTimeout(hold);
      hold = null;
      this.target.classList.remove('holding');
    };
    const startHold = () => {
      stopHold();
      anchor = this.value;
      held = false;
      void this.target.offsetWidth; // restart the ring animation
      this.target.classList.add('holding');
      hold = setTimeout(() => {
        hold = null;
        held = true;
        this.target.classList.remove('holding');
        this.target.classList.add('set');
        setTimeout(() => this.target.classList.remove('set'), 450);
        committed = this.value;
        this.o.onInput(this.value);
        this.commit();
      }, HOLD_MS);
    };
    let drawing: MapPoint[] | null = null;
    const at = (e: PointerEvent): MapPoint => {
      const r = this.frame();
      return {
        attention: snap(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))),
        energy: snap(Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))),
      };
    };
    const raw = (e: PointerEvent): MapPoint => {
      const r = this.frame();
      const c = (v: number) => Math.min(1, Math.max(0, v));
      return { attention: c((e.clientX - r.left) / r.width), energy: c(1 - (e.clientY - r.top) / r.height) };
    };
    const boxOf = (a: MapPoint, b: MapPoint): MapPoint[] => [
      a,
      { attention: b.attention, energy: a.energy },
      b,
      { attention: a.attention, energy: b.energy },
    ];
    // touch-action: none is set on the plot only, so page scrolling outside it is untouched.
    this.plot.addEventListener('pointerdown', (e) => {
      this.plot.setPointerCapture(e.pointerId);
      if (this.mode !== 'steer') {
        drawing = [raw(e)];
        this.draft.setAttribute('d', '');
        return;
      }
      dragging = true;
      committed = this.value;
      this.value = at(e);
      this.target.hidden = false;
      this.render(null);
      this.target.hidden = false;
      startHold();
    });
    this.plot.addEventListener('pointermove', (e) => {
      if (drawing) {
        const p = raw(e);
        if (this.mode === 'box') {
          drawing = [drawing[0], p];
          this.draft.setAttribute('d', pathOf(boxOf(drawing[0], p)));
        } else {
          const l = drawing[drawing.length - 1];
          if (Math.hypot(p.attention - l.attention, p.energy - l.energy) < 0.008) return;
          drawing.push(p);
          this.draft.setAttribute('d', pathOf(drawing, false));
        }
        return;
      }
      if (!dragging) return;
      this.value = at(e);
      this.render(null);
      this.target.hidden = false;
      if (anchor && Math.hypot(this.value.attention - anchor.attention, this.value.energy - anchor.energy) > 0.025) startHold();
    });
    const end = (e: PointerEvent) => {
      if (drawing) {
        const pts = drawing;
        drawing = null;
        this.draft.setAttribute('d', '');
        if (this.mode === 'box') {
          const b = pts[1] ?? pts[0];
          if (Math.abs(b.attention - pts[0].attention) < 0.03 || Math.abs(b.energy - pts[0].energy) < 0.03) return; // a tap, not a box
          this.applyRegion({ kind: 'box', points: boxOf(pts[0], b) });
        } else {
          const xs = pts.map((p) => p.attention);
          const ys = pts.map((p) => p.energy);
          if (pts.length < 5 || (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) < 0.002) return;
          const step = Math.ceil(pts.length / 120); // keep saved shapes small
          this.applyRegion({ kind: 'lasso', points: pts.filter((_, i) => i % step === 0) });
        }
        return;
      }
      if (!dragging) return;
      dragging = false;
      const pending = !!hold;
      stopHold();
      if (pending || !held) {
        this.value = committed; // let go too soon: nothing changes
        this.render(null);
      }
    };
    this.plot.addEventListener('pointerup', end);
    this.plot.addEventListener('pointercancel', () => {
      if (dragging) {
        stopHold();
        this.value = committed;
        this.render(null);
      }
      dragging = false;
      drawing = null;
      this.draft.setAttribute('d', '');
    });
  }

  private commit() {
    if (this.region) this.applyRegion(null);
    this.live.textContent = `Target set: attention ${toPercent(this.value.attention)} percent, energy ${toPercent(this.value.energy)} percent.`;
    this.o.onCommit(this.value);
  }

  private render(_: unknown) {
    const v = this.value;
    this.target.hidden = !!this.region;
    this.target.style.left = `${v.attention * 100}%`;
    this.target.style.top = `${(1 - v.energy) * 100}%`;
    const a = this.actualPoint;
    this.actual.hidden = !a;
    if (a) {
      this.actual.style.left = `${a.attention * 100}%`;
      this.actual.style.top = `${(1 - a.energy) * 100}%`;
    }
    if (this.region) this.cov.textContent = '';
    else if (this.o.coverage) {
      const n = this.o.coverage(v);
      this.cov.textContent =
        n === 0 ? 'No tracks sit right here yet, so the closest available ones will play.' : n < 3 ? `Only ${n} track${n === 1 ? '' : 's'} near here so far; nearby tracks fill in.` : '';
    }
    const area = this.region ? `<span class="tgt-key">◌</span> Playing from ${escHtml(this.region.name ?? 'your shape')}` : '';
    const inRead = this.plot.querySelector<HTMLElement>('.fm-in-read');
    if (inRead) {
      const p = this.target.classList.contains('holding') || !a ? v : a;
      inRead.textContent = this.region ? (this.region.name ?? 'Your shape') : `${a && p === a ? 'Playing' : 'Target'} · energy ${toPercent(p.energy)}% · attention ${toPercent(p.attention)}%`;
    }
    this.readout.innerHTML =
      (area ||
      `<span class="tgt-key">○</span> Your target: attention ${toPercent(v.attention)}%, energy ${toPercent(v.energy)}%`) +
      (a ? ` &nbsp; <span class="act-key">●</span> Now playing: attention ${toPercent(a.attention)}%, energy ${toPercent(a.energy)}%` : '');
  }
}
