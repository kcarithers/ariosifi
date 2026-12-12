// Play Store icon (512×512, 32-bit PNG) and feature graphic (1024×500, 24-bit PNG) drawn from the app's own
// logo, colours and a real map screenshot. Run after capture.mjs. Usage: node scripts/store-media/branding.mjs [OUT]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './lib.mjs';

const OUT = process.argv[2] || 'store-media';
const C = { bg: '#0f1819', panel: '#172324', raised: '#1f2e2f', ink: '#eef2ec', dim: '#a9b8b2', accent: '#c5dba8' };
const PULSE = 'M2 12h3l3-6 4 12 4-12 3 6h3';
const font = `'Inter', 'Noto Sans', system-ui, sans-serif`;

const icon = (size) => `<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:${size}px;height:${size}px;position:relative;overflow:hidden;
  background:radial-gradient(circle at 50% 42%, #24393a 0%, ${C.panel} 48%, ${C.bg} 100%)">
  <svg viewBox="0 0 100 100" width="${size}" height="${size}" style="position:absolute;inset:0">
    ${[18, 30, 42, 54].map((r, i) => `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${C.accent}" stroke-opacity="${0.16 - i * 0.03}" stroke-width="0.8"/>`).join('')}
    ${[[24, 30, '#7fd18b'], [74, 26, '#e8c27d'], [80, 66, '#b08be8'], [22, 72, '#6fc3df'], [62, 80, '#e88bb0'], [36, 18, '#c5dba8']].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="2.1" fill="${c}" fill-opacity="0.85"/>`).join('')}
    <g transform="translate(14 14) scale(3)"><path d="${PULSE}" fill="none" stroke="${C.accent}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></g>
  </svg>
</div></body></html>`;

const mapShot = readFileSync(join(OUT, 'tablet-10/01-map.png')).toString('base64');
const feature = `<!doctype html><html><body style="margin:0">
<div style="width:1024px;height:500px;position:relative;overflow:hidden;background:${C.bg};font-family:${font}">
  <div style="position:absolute;right:-40px;top:-40px;width:640px;height:580px;
    background:url(data:image/png;base64,${mapShot}) no-repeat; background-size:780px auto; background-position:-60px -60px;
    -webkit-mask-image:linear-gradient(90deg, transparent 0%, #000 38%); opacity:.95"></div>
  <div style="position:absolute;inset:0;background:linear-gradient(90deg, ${C.bg} 0%, ${C.bg} 34%, rgba(15,24,25,0) 62%)"></div>
  <div style="position:absolute;left:72px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;gap:18px">
    <div style="display:flex;align-items:center;gap:18px">
      <div style="width:76px;height:76px;border-radius:22px;background:${C.raised};display:grid;place-items:center">
        <svg viewBox="0 0 24 24" width="46" height="46"><path d="${PULSE}" fill="none" stroke="${C.accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div>
      <div style="font-size:56px;font-weight:700;color:${C.ink};letter-spacing:-.01em">ariosifi<span style="color:${C.accent}">.</span></div>
    </div>
    <div style="font-size:40px;font-weight:700;color:${C.ink};line-height:1.1">Find your quiet.</div>
    <div style="font-size:24px;color:${C.dim};max-width:420px;line-height:1.35">Instrumental focus music on a map you can steer.</div>
  </div>
</div></body></html>`;

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await page.setContent(icon(512));
await page.locator('div').first().screenshot({ path: join(OUT, 'icon-512.png'), omitBackground: true });
await page.setContent(icon(1024));
await page.locator('div').first().screenshot({ path: join(OUT, 'icon-1024.png'), omitBackground: true });
await page.setViewportSize({ width: 1024, height: 500 });
await page.setContent(feature);
await page.waitForTimeout(300);
await page.locator('div').first().screenshot({ path: join(OUT, 'feature-graphic-1024x500.png') });
await browser.close();
console.log('icon-512.png, icon-1024.png, feature-graphic-1024x500.png');
