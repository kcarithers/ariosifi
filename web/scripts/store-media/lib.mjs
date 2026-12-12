// Shared helpers for store-media capture (screenshots + demo video).
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

export const web = resolve(import.meta.dirname, '../..');
export const BASE = process.env.BASE || 'http://localhost:4180';
const catalog = JSON.parse(readFileSync(join(web, 'media/catalog.json'), 'utf8'));

/** Believable listening history for My Sound: ~3 weeks, a few favourite stations, some skips. */
export function sampleListens(now = Date.now()) {
  const weights = { 'velvet-room': 9, 'ivory-hours': 8, 'quiet-groove': 7, 'bossa-breeze': 5, 'after-hours': 5, 'clear-skies': 4, 'nordic-stillness': 3, 'pacific-flow': 3, 'ancient-kingdoms': 2, 'unbroken': 2, 'orbital-silence': 2 };
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const tracks = {};
  const today = {};
  for (const t of catalog.tracks) {
    const w = weights[t.station] ?? 0.4;
    if (rnd() > w / 10) continue;
    const plays = 1 + Math.floor(rnd() * w * 1.6);
    tracks[t.id] = { plays, sec: Math.round(plays * (t.durationSec || 180) * (0.75 + rnd() * 0.25)), skips: rnd() < 0.15 ? 1 : 0, last: now - Math.floor(rnd() * 20) * 864e5 };
    if (rnd() < 0.18) today[t.id] = { plays: 1, sec: Math.round(t.durationSec || 180), skips: 0, last: now - Math.floor(rnd() * 5) * 36e5 };
  }
  const days = {};
  const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  for (let i = 0; i < 21; i++) days[dayOf(now - i * 864e5)] = Math.round(1800 + rnd() * 9000);
  return { v: 1, tracks, days, since: now - 21 * 864e5, today: { day: dayOf(now), tracks: today } };
}

/** A handful of hearted tracks and stations, so favourites twinkle on the map and count in My Sound. */
export function sampleFavorites() {
  const pickFrom = (st, n) => catalog.tracks.filter((t) => t.station === st).slice(0, n).map((t) => t.id);
  return { v: 1, tracks: [...pickFrom('velvet-room', 4), ...pickFrom('ivory-hours', 4), ...pickFrom('quiet-groove', 3), ...pickFrom('bossa-breeze', 2)], stations: ['velvet-room', 'ivory-hours'], blocked: [], offStations: [] };
}

/** extraArgs: e.g. --force-device-scale-factor for the video, whose screencast only keeps a real (not emulated) pixel ratio. */
export async function launch(extraArgs = []) {
  return chromium.launch({
    executablePath: process.env.PW_CHROMIUM || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',
    args: ['--autoplay-policy=no-user-gesture-required', ...extraArgs],
  });
}

/** A context that starts as a returning listener (tour seen) with sample history. */
export async function newContext(browser, opts) {
  const ctx = await browser.newContext({ ...opts, baseURL: BASE });
  const listens = JSON.stringify(sampleListens());
  const favs = JSON.stringify(sampleFavorites());
  await ctx.addInitScript(([listens, favs]) => {
    if (localStorage.getItem('ariosifi.store-media')) return;
    localStorage.setItem('ariosifi.store-media', '1');
    for (const k of ['onboarded', 'steered', 'played']) localStorage.setItem(`ariosifi.${k}.v1`, '1');
    localStorage.setItem('ariosifi.listens.v1', listens);
    localStorage.setItem('ariosifi.favorites.v1', favs);
  }, [listens, favs]);
  return ctx;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startMusic(page) {
  await page.goto('/');
  await page.waitForSelector('#play');
  await page.click('#play');
  await page.waitForFunction(() => window.__ariosifi?.engine?.current, null, { timeout: 20000 });
  // Wide screens open on the Home page; the store shots start on Music like phones do.
  if (!(await page.locator('#mu-mode').isVisible())) await view(page, 'music');
}

export async function pick(page, mode, value) {
  await page.selectOption('#mu-mode', mode);
  await page.selectOption('#mu-pick', value);
}

export async function view(page, name) {
  await page.click(`nav.views button[data-view="${name}"]`);
}
