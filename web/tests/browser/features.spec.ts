import { expect, test, type Page } from '@playwright/test';
import { pick } from './helpers';

import { SCENES_ENABLED } from '../../src/features';

const A = (page: Page, fn: string) => page.evaluate(`(() => { const sw = window.__ariosifi; return ${fn}; })()`) as Promise<any>;
const current = (page: Page) => A(page, 'sw.engine?.current?.id ?? null');
const waitPlaying = (page: Page) => page.waitForFunction(() => (window as any).__ariosifi?.engine?.current, null, { timeout: 15000 });

test('Home: Continue Listening, station cards ask first, then play', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#cl-resume')).toHaveText('Start listening');
  await expect(page.locator('#home-stations .card')).not.toHaveCount(0);

  await page.click('#home-stations [data-station="ancient-kingdoms"]');
  await expect(page.locator('#confirm-msg')).toHaveText('Switch to Ancient Kingdoms?');
  await page.click('#confirm-ok');
  await page.waitForFunction(() => (window as any).__ariosifi.engine?.current?.station === 'ancient-kingdoms', null, { timeout: 15000 });
  await expect(page.locator('#home-stations .card.active [data-station="ancient-kingdoms"]')).toBeVisible();
  await expect(page.locator('#cl-title')).toContainText('Now playing');
  await expect(page.locator('#cl-resume')).toHaveText('Pause');

  // Resume after a reload picks up the same selection and the last track.
  const last = await current(page);
  await page.reload();
  await expect(page.locator('#cl-title')).toHaveText('Ancient Kingdoms');
  await expect(page.locator('#cl-sub')).toContainText('Picks up with');
  await page.click('#cl-resume');
  await waitPlaying(page);
  expect(await current(page)).toBe(last);
});

test('Favorites: save a track and a station, keep them after reload, play favorites', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#fav-track')).toBeDisabled();
  await page.click('#play');
  await waitPlaying(page);
  const id = await current(page);
  await page.click('#fav-track');
  await expect(page.locator('#fav-track')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#home-stations [data-fav-station="velvet-room"]');

  await page.reload();
  await expect(page.locator(`#home-favs [data-play-track="${id}"]`)).toBeVisible();
  // Favorite stations move to the front.
  await expect(page.locator('#home-stations .card').first().locator('[data-station]')).toHaveAttribute('data-station', 'velvet-room');
  await page.click('#fav-play');
  await expect(page.locator('#confirm-msg')).toHaveText('Play your favorite tracks?');
  await page.click('#confirm-ok');
  await waitPlaying(page);
  expect(await current(page)).toBe(id);
  expect(await A(page, 'sw.saved.filters.favorites')).toBe('tracks');

  // Removing it leaves an explained empty selection, not a crash.
  await page.click(`#home-favs [data-unfav-track="${id}"]`);
  await expect(page.locator(`#home-favs [data-play-track]`)).toHaveCount(0);
  await expect(page.locator('#fav-track')).toHaveAttribute('aria-pressed', 'false');
  await page.click('#home-stations [data-fav-station="velvet-room"]');
  await expect(page.locator('#home-favs')).toContainText('Tap ♡');
});

test('Discover: Energy and Environment tabs, and the no-matches message', async ({ page }) => {
  await page.goto('/?view=discover');
  await page.selectOption('#mu-mode', 'energy');
  await expect(page.locator('#mu-pick option')).toHaveCount(4); // Any + Low/Medium/High
  await pick(page, 'energy', 'High');
  await waitPlaying(page);
  expect(await A(page, 'sw.engine.current.energy')).toBeGreaterThanOrEqual(2 / 3);

  await pick(page, 'environments', 'desert');
  await page.waitForFunction(() => ['amber-meridian', 'ancient-kingdoms'].includes((window as any).__ariosifi.engine.current?.station), null, { timeout: 15000 });
  expect(await A(page, 'sw.saved.scene')).toBe(''); // a music theme never changes the scenery
  expect(await A(page, 'sw.saved.filters.energy')).toBe(''); // one option at a time

  // The test catalog has no seaside music: that choice can't be picked.
  await expect(page.locator('#mu-pick option[value="seaside"]')).toHaveAttribute('disabled', '');
});

test('Starmap: shows playable tracks as stars, keyboard moves the target, thin areas are explained', async ({ page }) => {
  await page.goto('/?view=discover');
  await page.selectOption('#mu-mode', 'flow');
  expect(Number(await page.locator('#flowmap .fm-sky').getAttribute('data-stars'))).toBeGreaterThan(5);
  await page.locator('.fm-plot').focus();
  for (let i = 0; i < 9; i++) await page.keyboard.press('Shift+ArrowUp');
  for (let i = 0; i < 9; i++) await page.keyboard.press('Shift+ArrowRight');
  expect(await A(page, 'sw.map.value')).toEqual({ attention: 1, energy: 1 });
  await expect(page.locator('.fm-coverage')).not.toHaveText('');
  // Committed after a short pause: starts radio from the idle view.
  await waitPlaying(page);
  await expect(page.locator('#flowmap [aria-live]')).toContainText('Target set');
});

test('Flowfield: clicking a far spot while music plays changes the song within a couple of seconds', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 1400 });
  await page.goto('/?view=discover');
  await page.selectOption('#mu-mode', 'flow');
  const plot = page.locator('#flowmap .fm-plot');
  await plot.scrollIntoViewIfNeeded();
  const b = (await plot.boundingBox())!;
  // A quick tap changes nothing; the music follows only after a 1 s hold.
  await page.mouse.click(b.x + 0.1 * b.width, b.y + 0.9 * b.height);
  await page.waitForTimeout(1300);
  expect(await current(page)).toBe(null);
  const hold = async (x: number, y: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(1100);
    await page.mouse.up();
  };
  await hold(b.x + 0.1 * b.width, b.y + 0.9 * b.height); // calm corner: starts radio
  await waitPlaying(page);
  await page.waitForFunction(() => !(window as any).__ariosifi.engine.transitioning);
  const before = await current(page);
  const t0 = Date.now();
  await hold(b.x + 0.9 * b.width, b.y + 0.1 * b.height); // lively corner
  await page.waitForFunction((id) => (window as any).__ariosifi.engine.current?.id !== id, before, { timeout: 4000 });
  expect(Date.now() - t0).toBeLessThan(5000);
});

test('Starmap: draw a box and a freeform shape, play only inside, save and replay a constellation', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 1400 });
  await page.goto('/?view=discover');
  await page.selectOption('#mu-mode', 'flow');
  const plot = page.locator('#flowmap .fm-plot');
  await plot.scrollIntoViewIfNeeded();
  const b = (await plot.boundingBox())!;
  const P = (x: number, y: number) => [b.x + x * b.width, b.y + (1 - y) * b.height] as const;

  // Box: lower-left quarter of the sky (calm, unobtrusive).
  await page.selectOption('#mu-tool', 'box');
  await page.mouse.move(...P(0.02, 0.6));
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(...P(0.02 + i * 0.058, 0.6 - i * 0.058));
  await page.mouse.up();
  // Every drawn shape is kept: the first dropdown switches to Shapes and the second lists it.
  await expect(page.locator('#mu-mode')).toHaveValue('shapes');
  await expect(page.locator('#mu-pick option:checked')).toHaveText('Shape 1');
  await waitPlaying(page); // drawing from idle starts the radio inside the shape
  const inside = () =>
    A(page, `(() => { const t = sw.engine.current; const r = sw.saved.region.points; const xs = r.map(p => p.attention), ys = r.map(p => p.energy);
      return t.attention >= Math.min(...xs) - 1e-6 && t.attention <= Math.max(...xs) + 1e-6 && t.energy >= Math.min(...ys) - 1e-6 && t.energy <= Math.max(...ys) + 1e-6; })()`);
  expect(await A(page, 'sw.saved.region.kind')).toBe('box');
  expect(await inside()).toBe(true);

  // Save current… (in the Draw dropdown) names it, then skip: still inside.
  page.once('dialog', (d) => d.accept('Deep work'));
  await page.selectOption('#mu-tool', 'save');
  await expect(page.locator('#mu-pick option:checked')).toHaveText('Deep work');
  await page.click('#skip');
  await page.waitForTimeout(1500);
  expect(await inside()).toBe(true);

  // Freeform: a loop in the lively corner replaces the box.
  await page.selectOption('#mu-tool', 'lasso');
  const c = [0.75, 0.75];
  await page.mouse.move(...P(c[0] + 0.2, c[1]));
  await page.mouse.down();
  for (let i = 1; i <= 24; i++) await page.mouse.move(...P(c[0] + 0.2 * Math.cos((i / 24) * 6.283), c[1] + 0.2 * Math.sin((i / 24) * 6.283)));
  await page.mouse.up();
  expect(await A(page, 'sw.saved.region.kind')).toBe('lasso');
  expect(await A(page, 'sw.saved.region.name')).toBe('Shape 2');
  // A saved shape is one pick away under Shapes.
  await page.selectOption('#mu-pick', { label: 'Deep work' });
  expect(await A(page, 'sw.saved.region.name')).toBe('Deep work');
  // Delete current (asks first) takes Shape 2 out of the list... after selecting it.
  await page.selectOption('#mu-pick', { label: 'Shape 2' });
  await page.selectOption('#mu-tool', 'delete');
  await page.click('#confirm-ok');
  await expect(page.locator('#mu-pick option', { hasText: 'Shape 2' })).toHaveCount(0);
  await page.selectOption('#mu-tool', 'steer');

  // The saved constellation survives a reload, shows on Home, and one tap plays it.
  await page.reload();
  await page.click('#go-home');
  await expect(page.locator('#hf-consts .cst', { hasText: 'Deep work' })).toBeVisible();
  await page.click('#hf-consts .cst >> text=Deep work');
  await waitPlaying(page);
  expect(await A(page, 'sw.saved.region.name')).toBe('Deep work');
  expect(await inside()).toBe(true);
  await expect(page.locator('#hf-readout')).toContainText('Deep work');

  // Picking a Discover option clears the shape. A chosen station is outlined on the map.
  await page.click('.views [data-view="music"]');
  await pick(page, 'stations', 'ancient-kingdoms');
  expect(await A(page, 'sw.saved.region')).toBe(null);
  await page.selectOption('#mu-mode', 'flow');
  await expect(page.locator('#flowmap .fm-station-label')).toHaveText('Ancient Kingdoms');
  expect(await page.locator('#flowmap .fm-station-path').getAttribute('d')).toMatch(/^M.+Z$/);
});

test('No Free/Plus picker in the top bar', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#tier')).toHaveCount(0);
  expect(await A(page, 'sw.saved.tier')).toBe('plus');
});

test('Scenes change only visuals; Load Complete previews and applies sounds without touching music', async ({ page }) => {
  test.skip(!SCENES_ENABLED, 'Scenes are switched off (Kyle 2026-12-11); full screen shows the map');
  await page.goto('/?view=scenes');
  await page.click('#play');
  await waitPlaying(page);
  await page.waitForTimeout(1200);
  const track = await current(page);
  const starts = await A(page, 'sw.engine.snapshot().layers[0].startCount');

  await page.selectOption('#sc-scene', 'midnight-studio');
  expect(await A(page, 'sw.saved.scene')).toBe('midnight-studio');
  await expect(page.locator('body')).toHaveClass(/has-scene/);
  expect(await current(page)).toBe(track);
  expect(await A(page, 'sw.engine.snapshot().layers[0].startCount')).toBe(starts);

  await page.selectOption('#sc-env', 'env:mountain-cabin');
  await expect(page.locator('#env-h')).toHaveText('Load Mountain Cabin?');
  await expect(page.locator('#env-list')).not.toContainText('needs Plus'); // no plans yet: every layer loads
  await expect(page.locator('#env-list')).toContainText('Music: stays as it is.');
  await page.click('#env-apply');
  await page.waitForFunction(() => (window as any).__ariosifi.engine.snapshot().layers[0]?.id === 'amb-fire-hearth');
  expect(await A(page, 'sw.saved.scene')).toBe('mountain-cabin');
  expect(await current(page)).toBe(track);

  // A preset's music is opt-in.
  await page.selectOption('#sc-env', 'preset:ancient-scholar');
  await expect(page.locator('#env-music-row')).toBeVisible();
  await page.check('#env-music');
  await page.click('#env-apply');
  await page.waitForFunction(() => (window as any).__ariosifi.engine.current?.station === 'ancient-kingdoms', null, { timeout: 15000 });
  expect(await A(page, 'sw.saved.scene')).toBe('library-of-alexandria');
});

test('Full screen: visualizer reacts, controls hide when idle and return, Audio Only draws nothing, Esc exits', async ({ page }) => {
  test.skip(!SCENES_ENABLED, 'Scenes are switched off (Kyle 2026-12-11); full screen shows the map');
  await page.goto('/?view=scenes');
  await page.selectOption('#sc-viz', 'bars');
  await page.click('#play');
  await waitPlaying(page);
  await page.click('#fullscreen');
  await expect(page.locator('#stage')).toBeVisible();
  await expect(page.locator('#stage .st-title')).not.toHaveText('Nothing playing');
  await page.waitForTimeout(800);
  const lit = await page.evaluate(() => {
    const c = document.querySelector('#stage .st-viz') as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 16) if (d[i] > 0) n++;
    return n;
  });
  expect(lit).toBeGreaterThan(50);

  await page.waitForTimeout(4600);
  await expect(page.locator('#stage')).toHaveClass(/idle/);
  await page.mouse.move(200, 200);
  await page.mouse.move(220, 210);
  await expect(page.locator('#stage')).not.toHaveClass(/idle/);

  // The picture choices live in the Scene sheet, inside full screen.
  await page.click('#stage [data-sheet="scene"]');
  for (const v of ['visualizer', 'minimal']) {
    await page.selectOption('#stage #sc-mode', v);
    await expect(page.locator('#stage')).toHaveAttribute('data-mode', v);
  }
  await page.selectOption('#stage #sc-mode', 'audio');
  await expect(page.locator('#stage .st-viz')).toBeHidden();
  expect(await A(page, 'sw.saved.stage.mode')).toBe('audio');
  await page.keyboard.press('Escape'); // closes the sheet
  await expect(page.locator('#stage .st-sheet')).toBeHidden();
  await page.keyboard.press('Escape'); // leaves full screen
  await expect(page.locator('#stage')).toBeHidden();
  expect(await current(page)).not.toBeNull(); // music never stopped
});

test('Offline: explains, keeps sounds going, and recovers when the connection returns', async ({ page, context }) => {
  await page.goto('/?view=discover');
  await page.click('#play');
  await waitPlaying(page);
  await page.waitForTimeout(1500);
  const starts = await A(page, 'sw.engine.snapshot().layers[0].startCount');
  const first = await current(page);

  // Fail every music request (the browser could otherwise serve fixtures from its cache).
  await page.route('**/media/music/**', (r) => r.abort('internetdisconnected'));
  await context.setOffline(true);
  await page.click('#skip');
  await expect(page.locator('#retry')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#retry-msg')).toContainText("You're offline");
  expect(await current(page)).toBe(first); // still playing what it had

  await page.unroute('**/media/music/**');
  await context.setOffline(false);
  await expect(page.locator('#retry')).toBeHidden({ timeout: 15000 });
  await page.click('#skip');
  await page.waitForFunction((f) => (window as any).__ariosifi.engine.current?.id !== f, first, { timeout: 15000 });
  expect(await A(page, 'sw.engine.snapshot().layers[0].startCount')).toBe(starts);
});

test('Scenes are drawn pictures: the preview shows the scene and full screen paints and animates it', async ({ page }) => {
  test.skip(!SCENES_ENABLED, 'Scenes are switched off (Kyle 2026-12-11); full screen shows the map');
  await page.goto('/?view=scenes');
  await page.waitForFunction(() => (window as any).__ariosifi?.saved);
  await page.selectOption('#sc-scene', 'mountain-cabin');
  expect(await page.locator('#sc-stage').evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('data:image/jpeg');
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true); // one screen, no scroll
  await page.selectOption('#sc-scene', 'midnight-studio');
  await page.selectOption('#sc-viz', 'none');
  await page.click('#open-stage');
  const canvas = page.locator('#stage .st-scene');
  await expect(canvas).toBeVisible();
  const sample = () =>
    canvas.evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      let distinct = new Set<number>();
      for (let i = 0; i < d.length; i += 400) {
        sum += d[i] + d[i + 1] + d[i + 2];
        distinct.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4));
      }
      return { sum, colors: distinct.size };
    });
  const a = await sample();
  expect(a.colors).toBeGreaterThan(40); // a picture, not a flat gradient
  await page.waitForTimeout(600);
  const b = await sample();
  expect(b.sum).not.toBe(a.sum); // rain and window lights move
  await page.click('#stage [data-sheet="scene"]');
  await page.selectOption('#stage #sc-mode', 'minimal');
  await expect(canvas).toBeHidden();
});

test('Full screen: the map fills the screen; Radio, Map and Mixer open as sheets, change only their own layer, and give the page its controls back', async ({ page }) => {
  await page.goto('/');
  await page.click('#play');
  await waitPlaying(page);
  await page.waitForTimeout(1200);
  const starts = await A(page, 'sw.engine.snapshot().layers[0].startCount');
  await page.click('#fullscreen');
  const first = await current(page);

  // The map is the full-screen picture; the Map sheet holds its dropdowns.
  await expect(page.locator('#stage .st-map .fm-plot')).toBeVisible();
  await expect(page.locator('#stage [data-sheet="scene"]')).toHaveCount(0);
  await page.click('#stage [data-sheet="flow"]');
  await expect(page.locator('#stage .st-sheet #mu-look')).toBeVisible();
  await page.selectOption('#stage #mu-look', 'fireflies');
  expect(await A(page, 'sw.map.sky.style')).toBe('fireflies');
  // Mixer: the same sliders the page has (one of each control).
  await page.click('#stage [data-sheet="mixer"]');
  await expect(page.locator('#stage #vol-music')).toBeVisible();
  expect(await current(page)).toBe(first);
  // Radio: search narrows the list, and a station can be chosen without leaving.
  await page.click('#stage [data-sheet="radio"]');
  await expect(page.locator('#stage .st-now-title')).not.toHaveText('Nothing playing');
  await page.fill('#stage .st-search', 'ancient');
  await expect(page.locator('#stage .chip[data-facet="stations"]:visible')).toHaveCount(1);
  await page.click('#stage .chip[data-facet="stations"][data-value="ancient-kingdoms"]');
  await page.click('#confirm-ok');
  await page.waitForFunction(() => (window as any).__ariosifi.engine.current?.station === 'ancient-kingdoms', null, { timeout: 15000 });
  expect(await A(page, 'sw.engine.snapshot().layers[0].startCount')).toBe(starts); // background sound never restarted

  // Display: Minimal is one slim bar, Immersive only the picture; a touch brings the buttons back.
  await page.click('#stage [data-sheet="radio"]'); // close the sheet
  await page.click('#stage .st-view');
  await page.click('#stage .st-viewmenu [data-view="min"]');
  await expect(page.locator('#stage .st-minbar')).toBeVisible();
  await expect(page.locator('#stage .st-bar')).toBeHidden();
  await page.click('#stage .st-min-all');
  await page.click('#stage .st-view');
  await page.click('#stage .st-viewmenu [data-view="imm"]');
  await expect(page.locator('#stage .st-ui')).toBeHidden();
  await page.mouse.click(120, 300);
  await expect(page.locator('#stage .st-bar')).toBeVisible();

  // The song bar: position, and shuffle all, station and likes.
  await expect(page.locator('#stage .st-seek')).toBeEnabled();
  await expect(page.locator('#stage .st-dur')).not.toHaveText('0:00');
  await expect(page.locator('#stage .st-shstn')).toHaveAttribute('aria-pressed', 'true'); // Ancient Kingdoms was chosen above
  await page.click('#stage .st-shall');
  await expect(page.locator('#stage .st-shall')).toHaveAttribute('aria-pressed', 'true');
  expect(await A(page, 'sw.saved.filters.stations')).toBe('');
  // Shuffle likes: with nothing liked it changes nothing; with a liked track it plays only the likes.
  await page.click('#stage .st-shfav');
  expect(await A(page, 'sw.saved.filters.favorites')).toBeFalsy();
  await page.waitForFunction(() => (window as any).__ariosifi.engine.current, null, { timeout: 15000 });
  await page.waitForTimeout(1200);
  const liked = await current(page);
  await page.click('#stage .st-fav');
  await page.click('#stage .st-shfav');
  await expect(page.locator('#stage .st-shfav')).toHaveAttribute('aria-pressed', 'true');
  for (let i = 0; i < 4; i++) {
    await page.click('#stage .st-next');
    await page.waitForTimeout(400);
    expect(await current(page)).toBe(liked);
  }
  await page.click('#stage .st-shstn'); // back to the station that is playing
  expect(await A(page, 'sw.saved.filters.stations')).not.toBe('');

  // "Not for me" asks first: Cancel changes nothing; OK stops the track and it is never picked again.
  await page.click('#stage .st-shall');
  await page.waitForTimeout(4000); // let the switch settle on one track
  const turnedDown = await current(page);
  await page.click('#stage .st-nope');
  await expect(page.locator('#confirm')).toBeVisible();
  await page.click('#confirm-cancel');
  expect(await A(page, 'sw.favs.data.blocked.length')).toBe(0);
  expect(await current(page)).toBe(turnedDown);
  await page.click('#stage .st-nope');
  await page.click('#confirm-ok');
  await page.waitForFunction((id) => (window as any).__ariosifi.engine.current?.id !== id, turnedDown, { timeout: 15000 });
  expect(await A(page, 'sw.favs.data.blocked')).toContain(turnedDown);
  expect(await A(page, `sw.pickNext()?.id !== ${JSON.stringify(turnedDown)}`)).toBe(true);
  // A station can be saved from the Radio sheet without leaving full screen.
  await page.click('#stage .st-bar [data-sheet="radio"]');
  await page.click('#stage .st-sheet [data-fav-station]');
  expect(await A(page, 'sw.favs.data.stations.length')).toBe(1);
  await page.click('#stage .st-sheet-x');

  // Repeat: when the track ends the same one comes round again, but Next still moves on.
  await page.click('#stage .st-shall');
  await page.waitForTimeout(4000);
  const looping = await current(page);
  await page.mouse.move(300, 300); // the controls rest after a few idle seconds
  await page.mouse.move(320, 320);
  await page.click('#stage .st-rep');
  await expect(page.locator('#stage .st-rep')).toHaveAttribute('aria-pressed', 'true');
  expect(await A(page, 'sw.engine.nextProvider()?.id')).toBe(looping);
  await page.click('#stage .st-next');
  await page.waitForFunction((id) => (window as any).__ariosifi.engine.current?.id !== id, looping, { timeout: 15000 });
  await page.click('#stage .st-rep');
  await expect(page.locator('#stage .st-rep')).toHaveAttribute('aria-pressed', 'false');

  // What plays can be switched without leaving, and leaving hands every control back to the page.
  await page.click('#stage .st-modes [data-mode="music"]');
  expect(await A(page, 'sw.saved.mode')).toBe('music');
  await page.keyboard.press('Escape');
  await expect(page.locator('#stage')).toBeHidden();
  await expect(page.locator('#view-discover #flowmap')).toHaveCount(1);
  await expect(page.locator('#view-home #favs-block')).toHaveCount(1);
  await expect(page.locator('main > #view-mixer, main > #view-scenes')).toHaveCount(2);
});

test('Android plays songs straight from the audio element; fades follow element volume', async ({ page }) => {
  await page.goto('/?view=home&music=direct');
  await page.click('#play');
  await waitPlaying(page);
  await page.waitForFunction(() => !(window as any).__ariosifi.engine.transitioning);
  const vols = () => A(page, 'sw.engine.voices.map((v) => ({ vol: v.el.volume, node: v.node, paused: v.el.paused, on: !!v.track }))');
  await page.waitForTimeout(300);
  const before = (await vols()) as { vol: number; node: unknown; paused: boolean; on: boolean }[];
  expect(await A(page, 'sw.engine.directMusic')).toBe(true);
  expect(before.every((v) => v.node === null)).toBe(true);
  expect(before.find((v) => v.on)!.vol).toBeGreaterThan(0.05);
  // A skip fades the old song out on its element and the new one in.
  await A(page, 'sw.engine.skip()');
  await page.waitForFunction(() => !(window as any).__ariosifi.engine.transitioning, null, { timeout: 10000 });
  await page.waitForTimeout(200);
  const after = (await vols()) as { vol: number; paused: boolean; on: boolean }[];
  expect(after.filter((v) => v.on)).toHaveLength(1);
  expect(after.find((v) => v.on)!.vol).toBeGreaterThan(0.05);
  expect(after.find((v) => !v.on)!.paused).toBe(true);
});

test('Full screen fills a phone held upright with the map, and gives it back on exit', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await page.goto('http://localhost:4173/?view=music');
  await page.click('#fullscreen');
  const box = (await page.locator('#stage .st-map .fm-plot').boundingBox())!;
  expect(box.width).toBeGreaterThan(380);
  expect(box.height).toBeGreaterThan(800); // no rotating needed
  await page.keyboard.press('Escape');
  await expect(page.locator('#view-discover #flowmap .fm-plot')).toBeVisible();
});
