// Accessible Flow Map (FM-01, FM-02): a 2D plot plus two labeled sliders that share one state.
// Immediate visual feedback while dragging; `onCommit` fires on pointer up or a keyboard/slider change.

import { fromIndex, snap, toIndex, toPercent, type MapPoint } from '../flow/map';

export interface FlowMapOptions {
  root: HTMLElement;
  initial: MapPoint;
  onInput: (p: MapPoint) => void; // every move (visual only)
  onCommit: (p: MapPoint) => void; // committed selection
  /** Eligible tracks near a point; drives the thin-coverage note (FM-04). */
  coverage?: (p: MapPoint) => number;
}

export class FlowMap {
  private plot: HTMLDivElement;
  private target: HTMLDivElement;
  private actual: HTMLDivElement;
  private xs: HTMLInputElement;
  private ys: HTMLInputElement;
  private readout: HTMLElement;
  private live: HTMLElement;
  value: MapPoint;

  constructor(private o: FlowMapOptions) {
    this.value = { attention: snap(o.initial.attention), energy: snap(o.initial.energy) };
    o.root.innerHTML = `
      <div class="fm-wrap">
        <span class="fm-axis fm-y" aria-hidden="true">Energy ↑</span>
        <div class="fm-plot" role="group" tabindex="0" aria-label="Flow Map. Arrow keys move the target; the sliders below do the same.">
          <div class="fm-dots" aria-hidden="true"></div>
          <span class="fm-corner tl" aria-hidden="true">High energy, unobtrusive</span>
          <span class="fm-corner tr" aria-hidden="true">High energy, engaging</span>
          <span class="fm-corner bl" aria-hidden="true">Low energy, unobtrusive</span>
          <span class="fm-corner br" aria-hidden="true">Low energy, engaging</span>
          <div class="fm-actual" title="Now playing" aria-hidden="true"></div>
          <div class="fm-target" title="Your target" aria-hidden="true"></div>
        </div>
        <span class="fm-axis fm-x" aria-hidden="true">Attention demand →</span>
      </div>
      <div class="fm-sliders">
        <label>Attention demand <span class="hint">(unobtrusive to engaging)</span>
          <input type="range" class="fm-xs" min="0" max="99" step="1"></label>
        <label>Energy <span class="hint">(low to high)</span>
          <input type="range" class="fm-ys" min="0" max="99" step="1"></label>
      </div>
      <p class="fm-readout"></p>
      <p class="fm-coverage hint"></p>
      <p class="sr-only" aria-live="polite"></p>`;
    this.plot = o.root.querySelector('.fm-plot')!;
    this.target = o.root.querySelector('.fm-target')!;
    this.actual = o.root.querySelector('.fm-actual')!;
    this.xs = o.root.querySelector('.fm-xs')!;
    this.ys = o.root.querySelector('.fm-ys')!;
    this.readout = o.root.querySelector('.fm-readout')!;
    this.live = o.root.querySelector('[aria-live]')!;
    this.dots = o.root.querySelector('.fm-dots')!;
    this.cov = o.root.querySelector('.fm-coverage')!;
    this.bindPointer();
    this.bindKeys();
    for (const s of [this.xs, this.ys]) {
      s.addEventListener('input', () => this.fromSliders(false));
      s.addEventListener('change', () => this.fromSliders(true));
    }
    this.render(null);
  }

  private actualPoint: MapPoint | null = null;
  private dots: HTMLElement;
  private cov: HTMLElement;

  /** Faint dots for the tracks the current selection can play, so thin areas are visible. */
  setPoints(points: MapPoint[]) {
    this.dots.innerHTML = points
      .map((p) => `<i style="left:${(p.attention * 100).toFixed(1)}%;top:${((1 - p.energy) * 100).toFixed(1)}%"></i>`)
      .join('');
    this.render(null);
  }

  /** Arrow keys on the plot: 1 step, Shift = 10 steps. Commits after a short pause, like a slider. */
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
      this.value = { attention: snap(v.attention), energy: snap(v.energy) };
      this.render(null);
      this.o.onInput(this.value);
      if (t) clearTimeout(t);
      t = setTimeout(() => this.commit(), 600);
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

  private fromSliders(commit: boolean) {
    this.value = { attention: fromIndex(+this.xs.value), energy: fromIndex(+this.ys.value) };
    this.render(null);
    this.o.onInput(this.value);
    if (commit) this.commit();
  }

  private bindPointer() {
    let dragging = false;
    const at = (e: PointerEvent): MapPoint => {
      const r = this.plot.getBoundingClientRect();
      return {
        attention: snap((e.clientX - r.left) / r.width),
        energy: snap(1 - (e.clientY - r.top) / r.height),
      };
    };
    // touch-action: none is set on the plot only, so page scrolling outside it is untouched.
    this.plot.addEventListener('pointerdown', (e) => {
      dragging = true;
      this.plot.setPointerCapture(e.pointerId);
      this.value = at(e);
      this.render(null);
      this.o.onInput(this.value);
    });
    this.plot.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.value = at(e);
      this.render(null);
      this.o.onInput(this.value);
    });
    const end = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      this.value = at(e);
      this.render(null);
      this.commit();
    };
    this.plot.addEventListener('pointerup', end);
    this.plot.addEventListener('pointercancel', () => (dragging = false));
  }

  private commit() {
    this.live.textContent = `Target set: attention ${toPercent(this.value.attention)} percent, energy ${toPercent(this.value.energy)} percent.`;
    this.o.onCommit(this.value);
  }

  private render(_: unknown) {
    const v = this.value;
    this.xs.value = String(toIndex(v.attention));
    this.ys.value = String(toIndex(v.energy));
    this.xs.setAttribute('aria-valuetext', `${toPercent(v.attention)} percent`);
    this.ys.setAttribute('aria-valuetext', `${toPercent(v.energy)} percent`);
    this.target.style.left = `${v.attention * 100}%`;
    this.target.style.top = `${(1 - v.energy) * 100}%`;
    const a = this.actualPoint;
    this.actual.hidden = !a;
    if (a) {
      this.actual.style.left = `${a.attention * 100}%`;
      this.actual.style.top = `${(1 - a.energy) * 100}%`;
    }
    if (this.o.coverage) {
      const n = this.o.coverage(v);
      this.cov.textContent =
        n === 0 ? 'No tracks sit right here yet, so the closest available ones will play.' : n < 3 ? `Only ${n} track${n === 1 ? '' : 's'} near here so far; nearby tracks fill in.` : '';
    }
    this.readout.innerHTML =
      `<span class="tgt-key">●</span> Target: attention ${toPercent(v.attention)}%, energy ${toPercent(v.energy)}%` +
      (a ? ` &nbsp; <span class="act-key">◆</span> Now playing: attention ${toPercent(a.attention)}%, energy ${toPercent(a.energy)}%` : '');
  }
}
