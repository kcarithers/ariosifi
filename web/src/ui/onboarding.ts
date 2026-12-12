// First-run help (Kyle 2026-12-11: a first-time listener didn't know where to start).
// 1. Until music has played once, the play button pulses and a small tip points at it.
// 2. A three-step tour, shown once on the Music screen and skippable: play, hold the map, dropdowns.
// 3. A "Hold a spot to steer" chip sits on the map until the first hold.
// A "?" in the logo bar replays the tour. Everything is plain DOM + CSS (cheap on phones).

const SEEN_KEY = 'ariosifi.onboarded.v1';
const STEERED_KEY = 'ariosifi.steered.v1';
const PLAYED_KEY = 'ariosifi.played.v1';

const get = (k: string) => {
  try {
    return localStorage.getItem(k) === '1';
  } catch {
    return false;
  }
};
const set = (k: string) => {
  try {
    localStorage.setItem(k, '1');
  } catch {
    /* private mode: help just shows again next time */
  }
};

interface Step {
  target: () => Element | null;
  title: string;
  text: string;
}

const STEPS: Step[] = [
  { target: () => document.querySelector('#play'), title: 'Press play', text: 'Music starts right away and keeps going, one calm track after another.' },
  {
    target: () => document.querySelector('#flowmap .fm-plot'),
    title: 'Hold a spot on the map',
    text: 'Each dot is a song. Up is more energy, right is deeper focus. Hold a spot for a second and the music moves there.',
  },
  {
    target: () => document.querySelector('#view-discover > .mu-bar'),
    title: 'Pick from the dropdowns',
    text: 'Choose a station, mood or activity, change how the map looks, or draw an area to play from.',
  },
];

export class Onboarding {
  private card: HTMLElement;
  private chip: HTMLElement | null = null;
  private step = -1;
  private lit: Element | null = null;

  constructor(private isMusicView: () => boolean) {
    this.card = document.createElement('div');
    this.card.className = 'ob-card';
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-live', 'polite');
    this.card.hidden = true;
    document.body.append(this.card);
    this.card.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ob]');
      if (!b) return;
      if (b.dataset.ob === 'skip') this.end();
      else if (b.dataset.ob === 'next') this.show(this.step + 1);
    });
    // The "?" in the logo bar replays the tour.
    const top = document.querySelector('header.top');
    if (top) {
      const q = document.createElement('button');
      q.className = 'ob-help';
      q.type = 'button';
      q.textContent = '?';
      q.setAttribute('aria-label', 'How to use Ariosifi');
      q.title = 'How it works';
      q.addEventListener('click', () => this.start());
      top.append(q);
    }
    if (!get(PLAYED_KEY)) document.body.classList.add('ob-unplayed');
    if (!get(STEERED_KEY)) {
      this.addChip();
      document.body.classList.add('ob-unsteered');
    }
  }

  /** Call once the page is laid out, and again whenever the Music screen opens. */
  maybeStart() {
    if (!get(SEEN_KEY) && this.isMusicView() && this.step < 0) this.start();
  }

  start() {
    if (!this.isMusicView()) return;
    this.show(0);
  }

  /** Music played: stop pulsing the play button. */
  played() {
    if (get(PLAYED_KEY)) return;
    set(PLAYED_KEY);
    document.body.classList.remove('ob-unplayed');
    if (this.step === 0) this.show(1); // the tour moves on by itself
  }

  /** The first hold on the map: the steer hint goes away. */
  steered() {
    set(STEERED_KEY);
    document.body.classList.remove('ob-unsteered');
    this.chip?.remove();
    this.chip = null;
    if (this.step === 1) this.show(2);
  }

  private addChip() {
    const plot = document.querySelector('#flowmap .fm-plot');
    if (!plot) return;
    this.chip = document.createElement('p');
    this.chip.className = 'ob-chip';
    this.chip.setAttribute('aria-hidden', 'true');
    this.chip.textContent = 'Hold a spot or a name for a second';
    plot.append(this.chip);
  }

  private show(i: number) {
    this.lit?.classList.remove('ob-lit');
    if (i >= STEPS.length) return this.end();
    this.step = i;
    const s = STEPS[i];
    this.lit = s.target();
    this.lit?.classList.add('ob-lit');
    const last = i === STEPS.length - 1;
    this.card.innerHTML = `
      <p class="ob-n">${i + 1} of ${STEPS.length}</p>
      <h2>${s.title}</h2>
      <p>${s.text}</p>
      <div class="ob-actions">
        ${last ? '' : '<button data-ob="skip" type="button">Skip</button>'}
        <button data-ob="next" class="primary" type="button">${last ? 'Got it' : 'Next'}</button>
      </div>`;
    // Steps about the map and dropdowns sit at the top, out of their way; the play step sits above the player.
    this.card.dataset.at = i === 0 ? 'low' : 'high';
    this.card.hidden = false;
    document.body.classList.add('ob-touring');
  }

  private end() {
    this.lit?.classList.remove('ob-lit');
    this.lit = null;
    this.step = -1;
    this.card.hidden = true;
    document.body.classList.remove('ob-touring');
    set(SEEN_KEY);
  }
}
