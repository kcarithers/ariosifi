// One drawn recipe per environment. Coordinates are fractions of the canvas (x across, y down).
import type { Opening, Painter } from './painter';

export type Recipe = (p: Painter) => void;

const nightCity = (p: Painter, base: number) => {
  p.sky([[0, '#05070f'], [0.6, '#141a33'], [1, '#2b2a45']], 0, base);
  p.glow(0.5, base, 0.9, 'rgba(255,150,90,.12)');
  p.city(base, 0, 0.1, 0.22, '#0d1122', 'rgba(255,214,150,.85)', 0.12);
  p.city(base + 0.04, 0, 0.12, 0.34, '#080b17', 'rgba(255,200,130,.9)', 0.22);
  p.ground(base + 0.04, '#06080f', '#05060a');
};

export const RECIPES: Record<string, Recipe> = {
  'orbital-observation-deck': (p) => {
    p.sky([[0, '#000004'], [1, '#05081a']]);
    p.stars(260, 1, { band: true });
    // Earth: a huge arc rising from the lower right with a thin atmosphere.
    const c = p.c;
    const cx = p.X(0.78);
    const cy = p.Y(1.35);
    const R = p.S * 1.0;
    const atm = c.createRadialGradient(cx, cy, R * 0.98, cx, cy, R * 1.08);
    atm.addColorStop(0, 'rgba(120,190,255,.9)');
    atm.addColorStop(1, 'rgba(60,120,255,0)');
    c.fillStyle = atm;
    c.beginPath();
    c.arc(cx, cy, R * 1.08, 0, Math.PI * 2);
    c.fill();
    const ocean = c.createRadialGradient(cx - R * 0.4, cy - R * 0.6, R * 0.1, cx, cy, R);
    ocean.addColorStop(0, '#2f78c4');
    ocean.addColorStop(0.7, '#10407a');
    ocean.addColorStop(1, '#061a38');
    c.fillStyle = ocean;
    c.beginPath();
    c.arc(cx, cy, R, 0, Math.PI * 2);
    c.fill();
    c.save();
    c.clip();
    for (let i = 0; i < 9; i++) {
      c.fillStyle = i % 3 ? 'rgba(90,130,70,.55)' : 'rgba(170,140,90,.45)';
      c.beginPath();
      c.ellipse(cx + p.rand(-0.9, 0.3) * R, cy - p.rand(0.7, 1) * R, p.rand(0.06, 0.2) * R, p.rand(0.03, 0.08) * R, p.rand(-0.5, 0.5), 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    // Night side shadow.
    const sh = c.createLinearGradient(cx - R, 0, cx + R * 0.6, 0);
    sh.addColorStop(0, 'rgba(0,0,0,0)');
    sh.addColorStop(1, 'rgba(0,0,10,.75)');
    c.fillStyle = sh;
    c.beginPath();
    c.arc(cx, cy, R * 1.001, 0, Math.PI * 2);
    c.fill();
    p.clouds(6, 0.62, 0.8, 'rgba(255,255,255,.7)', 0.35, 0.002);
    p.sun(0.12, 0.18, 0.012, '#fffbe8', 'rgba(255,240,210,.5)');
    // Lounge: a wide window with a slim frame and a floor rail.
    const win: Opening = { kind: 'rect', x: 0.05, y: 0.08, w: 0.9, h: 0.68, r: 0.04 };
    const wall = p.c.createLinearGradient(0, 0, 0, p.h);
    wall.addColorStop(0, '#0c111c');
    wall.addColorStop(1, '#151b29');
    p.wall(wall, [win], { frame: '#2a3346', mullions: [3, 1] });
    p.floor(0.82, '#101521', '#07090f', 'rgba(120,160,220,.06)');
    p.rect(0.05, 0.78, 0.9, 0.006, 'rgba(120,180,255,.5)');
    p.glow(0.5, 0.79, 0.4, 'rgba(90,150,255,.12)');
    p.rect(0.3, 0.86, 0.4, 0.05, '#0a0d15');
    p.vignette(0.35);
  },

  'mountain-cabin': (p) => {
    p.sky([[0, '#0a1228'], [0.7, '#34466e'], [1, '#6f83a6']], 0, 0.5);
    p.stars(80, 0.3);
    p.moon(0.75, 0.2, 0.025);
    p.ridge(0.4, 0.2, '#1e2940', { snow: 'rgba(210,222,240,.9)', shade: 'rgba(0,0,0,.25)', rough: 0.5 });
    p.ridge(0.47, 0.1, '#172034', { snow: 'rgba(180,195,220,.8)', rough: 0.5 });
    p.ground(0.48, '#c4d0e2', '#9aa8c0');
    p.forest(0.5, 34, 0.05, 0.1, '#14212f', 'rgba(220,230,245,.7)', 0.3, 0.9);
    p.forest(0.6, 12, 0.08, 0.14, '#0c151f', 'rgba(220,230,245,.6)', 0.3, 0.9);
    p.snow(140);
    const wins: Opening[] = [{ kind: 'rect', x: 0.32, y: 0.12, w: 0.56, h: 0.5 }];
    const wood = p.c.createLinearGradient(0, 0, p.w, 0);
    wood.addColorStop(0, '#4a2c18');
    wood.addColorStop(1, '#2c1a0e');
    p.wall(wood, wins, { frame: '#2a170b', mullions: [3, 2], sill: '#5a361e' });
    p.texture('planks', '#1a0d05', 0.35);
    // Fireplace on the left.
    p.rect(0.02, 0.5, 0.24, 0.42, '#3a3532');
    for (let y = 0.52; y < 0.9; y += 0.04) for (let x = 0.03 + ((y * 100) % 2 ? 0.02 : 0); x < 0.25; x += 0.045) p.rect(x, y, 0.04, 0.035, 'rgba(255,255,255,.05)');
    p.rect(0.06, 0.66, 0.16, 0.26, '#140b07');
    p.rect(0.0, 0.48, 0.28, 0.03, '#2e1c10');
    p.floor(0.92, '#2a180c', '#1a0e06');
    p.fire(0.14, 0.915, 0.12, 0.7);
    p.embers(0.14, 0.88, 0.05, 14);
    p.glow(0.6, 0.85, 0.5, 'rgba(255,150,70,.12)');
    p.vignette(0.4);
  },

  cathedral: (p) => {
    const stone = p.c.createLinearGradient(0, 0, 0, p.h);
    stone.addColorStop(0, '#3e352a');
    stone.addColorStop(1, '#6b5b45');
    p.sky([[0, '#fff1cf'], [1, '#e9c98f']]);
    const wins: Opening[] = [0.12, 0.4, 0.68].map((x) => ({ kind: 'pointed', x, y: 0.12, w: 0.2, h: 0.5 }) as Opening);
    p.wall(stone, wins, { frame: '#2c241b', mullions: [2, 4] });
    p.texture('stone', '#1c160f', 0.3);
    p.windowLight(wins[1], '#ffe9b0', 0.1, 0.35);
    p.windowLight(wins[2], '#ffe9b0', 0.12, 0.35);
    for (const x of [0.06, 0.36, 0.64, 0.94]) p.column(x, 0.04, 0.82, 0.05, '#5c4f3c', 'rgba(0,0,0,.3)');
    p.floor(0.8, '#5a4b38', '#2b231a', 'rgba(0,0,0,.25)');
    p.rays(0.5, 0.2, 0.5, 0.9, 'rgba(255,236,190,.35)', 5, Math.PI / 2 + 0.35);
    p.dust(60, 'rgba(255,236,190,.7)', { x0: 0.3, x1: 0.9, y0: 0.3, y1: 0.9 });
    p.vignette(0.5);
  },

  'midnight-studio': (p) => {
    nightCity(p, 0.6);
    p.rain(220);
    const win: Opening = { kind: 'rect', x: 0.08, y: 0.06, w: 0.84, h: 0.62 };
    p.wall('#0b0d16', [win], { frame: '#05060b', mullions: [4, 1] });
    p.glassDrops(80);
    // Desk, monitor, lamp, plant.
    p.rect(0, 0.74, 1, 0.26, '#07080e');
    p.rect(0.05, 0.72, 0.9, 0.03, '#1a1c26');
    p.rect(0.42, 0.58, 0.16, 0.12, '#0d0f18');
    p.rect(0.427, 0.588, 0.146, 0.104, '#16213a');
    p.rect(0.49, 0.7, 0.02, 0.025, '#0d0f18');
    p.glow(0.5, 0.6, 0.35, 'rgba(90,140,255,.15)');
    p.rect(0.78, 0.6, 0.008, 0.12, '#222');
    p.poly([[0.76, 0.6], [0.83, 0.6], [0.81, 0.56], [0.78, 0.56]], '#2a2a2a');
    p.lamp(0.795, 0.62, 0.3, 'rgba(255,190,120,.35)');
    p.rect(0.12, 0.64, 0.05, 0.08, '#2a1d17');
    for (let i = 0; i < 7; i++) p.poly([[0.145, 0.64], [0.1 + i * 0.015, 0.54 + (i % 3) * 0.02], [0.15 + (i - 3) * 0.004, 0.64]], '#16301e');
    p.vignette(0.45);
  },

  'underwater-observatory': (p) => {
    p.sky([[0, '#1d7d93'], [0.5, '#0b4559'], [1, '#04202b']]);
    p.rays(0.45, -0.05, 0.9, 1.0, 'rgba(170,240,255,.22)', 7);
    p.ground(0.82, '#0c3138', '#06191c');
    for (let i = 0; i < 18; i++) {
      const x = p.r();
      const c = p.c;
      c.strokeStyle = 'rgba(20,80,60,.8)';
      c.lineWidth = p.S / 120;
      c.beginPath();
      c.moveTo(p.X(x), p.Y(0.95));
      c.bezierCurveTo(p.X(x + 0.03), p.Y(0.8), p.X(x - 0.03), p.Y(0.7), p.X(x + 0.01), p.Y(p.rand(0.5, 0.65)));
      c.stroke();
    }
    p.fish(12, 'rgba(10,40,55,.75)', 0.25, 0.7);
    p.bubbles(40);
    const wins: Opening[] = [
      { kind: 'circle', x: 0.2, y: 0.42, r: 0.17 },
      { kind: 'circle', x: 0.5, y: 0.4, r: 0.22 },
      { kind: 'circle', x: 0.8, y: 0.42, r: 0.17 },
    ];
    const metal = p.c.createLinearGradient(0, 0, 0, p.h);
    metal.addColorStop(0, '#1b2a30');
    metal.addColorStop(1, '#0c1418');
    p.wall(metal, wins, { frame: '#4b5d63' });
    p.texture('panels', '#000', 0.25);
    for (const o of wins) {
      if (o.kind !== 'circle') continue;
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        p.disc(o.x + (Math.cos(a) * o.r * 1.08 * p.S) / p.w, o.y + (Math.sin(a) * o.r * 1.08 * p.S) / p.h, 0.005, '#6b7f86');
      }
    }
    p.floor(0.85, '#0e1a1e', '#060b0d');
    p.glow(0.5, 0.9, 0.5, 'rgba(60,200,220,.1)');
    p.vignette(0.4);
  },

  'desert-sanctuary': (p) => {
    p.sky([[0, '#2a1840'], [0.4, '#b24a3a'], [0.75, '#f29a4a'], [1, '#ffd08a']], 0, 0.62);
    p.sun(0.62, 0.52, 0.05, '#fff0c0', 'rgba(255,170,90,.6)');
    p.clouds(4, 0.12, 0.3, 'rgba(255,170,140,.6)', 0.35, 0.002);
    p.hills(0.62, 0.06, '#8a4a3a', { waves: 1.5 });
    p.hills(0.7, 0.1, '#b9683e', { waves: 1.2, light: 'rgba(255,200,130,.8)' });
    p.hills(0.82, 0.12, '#9a5232', { waves: 0.9, light: 'rgba(255,190,120,.7)' });
    p.hills(0.95, 0.12, '#6e381f', { waves: 0.7, light: 'rgba(255,170,100,.5)' });
    p.birds(5, 0.2, 0.35, 'rgba(60,20,30,.7)');
    p.dust(40, 'rgba(255,210,150,.5)', { x0: 0, x1: 1, y0: 0.6, y1: 1 });
    p.vignette(0.35);
  },

  'ancient-city-panorama': (p) => {
    p.sky([[0, '#6f9ccc'], [0.7, '#e8cf9a'], [1, '#f2d9a6']], 0, 0.4);
    p.ridge(0.4, 0.1, '#8c8f7a', { shade: 'rgba(0,0,0,.1)' });
    p.ground(0.4, '#9aa66c', '#6e7a44');
    // Terraced fields.
    for (let i = 0; i < 12; i++) p.rect(0, 0.42 + i * 0.045, 1, 0.012, i % 2 ? 'rgba(210,190,110,.35)' : 'rgba(80,110,50,.35)');
    p.river(0.55, 0.4, 0.25, 0.12, '#5c8fb0');
    p.water(0.4, 0.4, '#5c8fb0', '#5c8fb0');
    p.houses(0.62, 38, 0.025, '#d6bb8b', '#a05a3a', 0.45, 0.95);
    p.houses(0.75, 30, 0.032, '#cfb282', '#8e4d30', 0.5, 1);
    // Ziggurat.
    for (let i = 0; i < 5; i++) p.rect(0.66 + i * 0.012, 0.6 - i * 0.04, 0.16 - i * 0.024, 0.04, i % 2 ? '#c49a62' : '#b48852');
    p.houses(0.9, 16, 0.045, '#c8a878', '#7e4228', 0.55, 1);
    for (let i = 0; i < 10; i++) p.roundTree(p.rand(0, 0.45), p.rand(0.6, 0.98), p.rand(0.05, 0.09), '#4c6a2e');
    p.clouds(6, 0.05, 0.25, 'rgba(255,255,255,.85)', 0.5, 0.003);
    p.birds(6, 0.15, 0.3);
    p.vignette(0.3);
  },

  'library-of-alexandria': (p) => {
    p.sky([[0, '#5d9bd1'], [1, '#bfe0f0']], 0, 0.62);
    p.water(0.5, 0.62, '#3a7fb0', '#2b6890', { reflect: { x: 0.5, color: 'rgba(255,255,255,.5)' } });
    p.sun(0.5, 0.18, 0.03, '#fffbe6', 'rgba(255,250,220,.5)');
    p.clouds(4, 0.1, 0.3, 'rgba(255,255,255,.9)', 0.6, 0.003);
    const arch: Opening = { kind: 'arch', x: 0.36, y: 0.14, w: 0.28, h: 0.52 };
    const stone = p.c.createLinearGradient(0, 0, 0, p.h);
    stone.addColorStop(0, '#5a432a');
    stone.addColorStop(1, '#7d6142');
    p.wall(stone, [arch], { frame: '#3a2a18' });
    p.shelves(0.02, 0.08, 0.3, 0.7, '#3b2715', ['#e9d8b0', '#d9c08a', '#c9aa70', '#f2e6c8'], true);
    p.shelves(0.68, 0.08, 0.3, 0.7, '#3b2715', ['#e9d8b0', '#d9c08a', '#c9aa70', '#f2e6c8'], true);
    p.column(0.34, 0.04, 0.78, 0.035, '#b39a72');
    p.column(0.66, 0.04, 0.78, 0.035, '#b39a72');
    p.floor(0.78, '#7a5f3f', '#3a2b1a', 'rgba(0,0,0,.2)');
    p.windowLight(arch, '#fff0c8', 0.04, 0.32);
    p.rect(0.4, 0.8, 0.2, 0.025, '#4a321c');
    p.lamp(0.45, 0.79, 0.12);
    p.lamp(0.2, 0.84, 0.15);
    p.lamp(0.8, 0.84, 0.15);
    p.dust(40, 'rgba(255,230,180,.6)', { x0: 0.3, x1: 0.7, y0: 0.4, y1: 0.9 });
    p.vignette(0.45);
  },

  'roman-villa': (p) => {
    p.sky([[0, '#4e8fd0'], [1, '#cfe6f2']], 0, 0.55);
    p.clouds(5, 0.08, 0.3, 'rgba(255,255,255,.95)', 0.6, 0.003);
    p.ridge(0.5, 0.08, '#86a0a0');
    p.ground(0.5, '#8faa62', '#6d8a46');
    for (const x of [0.12, 0.2, 0.78, 0.86]) p.cypress(x, 0.56, 0.3, '#2c4a2a');
    // Pool and fountain.
    p.poly([[0.25, 0.68], [0.75, 0.68], [0.85, 0.82], [0.15, 0.82]], '#c8b58e');
    p.water(0.7, 0.8, '#4e9cc0', '#2d7aa0');
    p.rect(0.48, 0.6, 0.04, 0.1, '#d8ccb0');
    p.disc(0.5, 0.6, 0.02, '#e4d8bc');
    p.roundTree(0.35, 0.62, 0.09, '#557a35');
    p.roundTree(0.66, 0.62, 0.08, '#4f7232');
    p.foreground();
    // Peristyle: roof edge and columns.
    p.rect(0, 0, 1, 0.07, '#a4472e');
    p.rect(0, 0.07, 1, 0.025, '#e8dcc0');
    for (const x of [0.04, 0.28, 0.5, 0.72, 0.96]) p.column(x, 0.09, 0.95, 0.045, '#efe5cf', 'rgba(0,0,0,.12)');
    p.floor(0.95, '#b88a5a', '#8a5e3a');
    p.birds(3, 0.12, 0.25);
    p.vignette(0.3);
  },

  'medieval-castle-study': (p) => {
    p.sky([[0, '#3b4a63'], [1, '#8c9aa8']], 0, 0.6);
    p.clouds(6, 0.05, 0.3, 'rgba(200,205,215,.8)', 0.6, 0.003);
    p.ridge(0.45, 0.1, '#55657a');
    const hill = p.hills(0.6, 0.1, '#4d6a3e', { waves: 1.4 });
    p.houses(hill, 22, 0.02, '#b9a88a', '#6a3a2a', 0.1, 0.9, 'rgba(255,200,120,.8)');
    // Distant castle towers.
    for (const [x, h] of [[0.6, 0.12], [0.64, 0.16], [0.68, 0.1]] as const) {
      p.rect(x, 0.52 - h, 0.025, h, '#6b6a6a');
      p.poly([[x - 0.005, 0.52 - h], [x + 0.0125, 0.52 - h - 0.05], [x + 0.03, 0.52 - h]], '#4a3a3a');
    }
    p.ground(0.7, '#3e5a30', '#2c4222');
    p.rain(120, 'rgba(200,210,230,.3)');
    const arch: Opening = { kind: 'arch', x: 0.3, y: 0.1, w: 0.4, h: 0.55 };
    p.wall('#3a332d', [arch], { frame: '#1f1a16', mullions: [2, 3], sill: '#4a423a' });
    p.texture('stone', '#120e0b', 0.45);
    p.glassDrops(40);
    p.floor(0.85, '#2a221c', '#140f0b');
    p.rect(0.18, 0.74, 0.64, 0.04, '#4a3020');
    p.rect(0.2, 0.78, 0.03, 0.15, '#3a2418');
    p.rect(0.77, 0.78, 0.03, 0.15, '#3a2418');
    p.rect(0.3, 0.71, 0.1, 0.03, '#7a2a20');
    p.rect(0.31, 0.69, 0.08, 0.02, '#2a4a6a');
    p.rect(0.62, 0.68, 0.012, 0.06, '#efe6d0');
    p.lamp(0.626, 0.675, 0.25);
    p.vignette(0.5);
  },

  'gardens-of-babylon': (p) => {
    p.sky([[0, '#5a95c8'], [1, '#f0d9a8']], 0, 0.6);
    p.sun(0.85, 0.15, 0.03, '#fff6d8', 'rgba(255,230,180,.5)');
    p.ground(0.6, '#c8a874', '#9c7a4c');
    for (let i = 0; i < 6; i++) {
      const w = 0.8 - i * 0.12;
      const y = 0.9 - i * 0.09;
      p.rect(0.5 - w / 2, y, w, 0.09, i % 2 ? '#c49a64' : '#b88c58');
      for (let k = 0; k < Math.round(w * 40); k++) p.disc(0.5 - w / 2 + (k + 0.5) / 40, y + 0.005, 0.008 + p.r() * 0.006, k % 3 ? '#4e7a34' : '#3a6428');
      for (let k = 0; k < Math.round(w * 18); k++) {
        const x = 0.5 - w / 2 + p.r() * w;
        p.rect(x, y, 0.003, p.rand(0.02, 0.06), '#3e6a2c');
      }
    }
    for (const x of [0.06, 0.14, 0.88, 0.95]) p.palm(x, 0.95, 0.3, '#2e4a22');
    // Little waterfalls.
    const falls = [0.42, 0.58].map((x) => ({ x }));
    p.fx({
      draw: (c, t) => {
        for (const f of falls) {
          for (let k = 0; k < 6; k++) {
            const y = 0.45 + ((t * 0.15 + k / 6) % 1) * 0.45;
            c.fillStyle = 'rgba(200,235,255,.6)';
            c.fillRect(p.X(f.x), p.Y(y), Math.max(2, p.S / 300), p.Y(0.03));
          }
        }
      },
    });
    p.birds(5, 0.1, 0.3);
    p.vignette(0.3);
  },

  'egyptian-palace': (p) => {
    p.sky([[0, '#4a3a6a'], [0.5, '#e08a4a'], [1, '#f8cf8a']], 0, 0.58);
    p.sun(0.7, 0.46, 0.04, '#fff0c8', 'rgba(255,180,100,.6)');
    p.ground(0.58, '#d8a868', '#b08048');
    p.pyramid(0.62, 0.58, 0.16, '#d9a86a', '#a87a48');
    p.pyramid(0.78, 0.58, 0.1, '#d4a060', '#a07040');
    p.water(0.62, 0.72, '#4a7aa0', '#36607e', { reflect: { x: 0.7, color: 'rgba(255,200,130,.6)' } });
    for (let i = 0; i < 8; i++) p.palm(p.rand(0.3, 0.95), 0.63, p.rand(0.08, 0.13), '#2c3a1e');
    p.foreground();
    p.ground(0.72, '#c8985a', '#9a6e3a');
    for (const x of [0.05, 0.27, 0.73, 0.95]) p.column(x, 0.08, 0.92, 0.07, '#d8b47a', 'rgba(80,40,10,.3)', 'lotus');
    p.rect(0, 0, 1, 0.08, '#b88a52');
    for (let i = 0; i < 30; i++) p.rect(i / 30, 0.065, 0.016, 0.01, i % 2 ? '#2a6a8a' : '#c84a2a');
    p.floor(0.92, '#b8905a', '#7e5c32');
    p.birds(4, 0.2, 0.32);
    p.vignette(0.35);
  },

  'persian-observatory': (p) => {
    p.sky([[0, '#03040d'], [0.7, '#0f1838'], [1, '#243055']], 0, 0.75);
    p.stars(320, 0.75, { band: true });
    const shooting = { p: p.r() * 20 };
    p.fx({
      draw: (c, t) => {
        const ph = (t + shooting.p) % 23;
        if (ph > 1.2) return;
        const x = 0.2 + ph * 0.3;
        const y = 0.1 + ph * 0.12;
        const g = c.createLinearGradient(p.X(x - 0.08), p.Y(y - 0.03), p.X(x), p.Y(y));
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(1, `rgba(255,255,255,${1 - ph / 1.2})`);
        c.strokeStyle = g;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(p.X(x - 0.08), p.Y(y - 0.03));
        c.lineTo(p.X(x), p.Y(y));
        c.stroke();
      },
    });
    p.ridge(0.78, 0.08, '#0b1020');
    p.dome(0.3, 0.8, 0.09, '#141a2c');
    p.rect(0.21, 0.8, 0.18, 0.1, '#141a2c');
    for (let i = 0; i < 4; i++) p.c.fill(p.openingPath({ kind: 'pointed', x: 0.225 + i * 0.04, y: 0.82, w: 0.025, h: 0.07 }));
    p.c.fillStyle = 'rgba(255,190,110,.6)';
    for (let i = 0; i < 4; i++) p.c.fill(p.openingPath({ kind: 'pointed', x: 0.225 + i * 0.04, y: 0.82, w: 0.025, h: 0.07 }));
    p.lamp(0.3, 0.86, 0.12);
    // Astrolabe ring on a terrace.
    const c = p.c;
    c.strokeStyle = '#8a7040';
    c.lineWidth = p.S / 160;
    c.beginPath();
    c.ellipse(p.X(0.72), p.Y(0.74), p.S * 0.08, p.S * 0.08, 0, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.ellipse(p.X(0.72), p.Y(0.74), p.S * 0.08, p.S * 0.03, 0.4, 0, Math.PI * 2);
    c.stroke();
    p.rect(0.715, 0.82, 0.01, 0.08, '#5a4828');
    p.ground(0.9, '#1a1f33', '#0b0e18');
    for (let i = 0; i < 40; i++) p.rect(i / 40, 0.9, 0.012, 0.012, i % 2 ? '#1f6a8a' : '#c89a40');
    p.vignette(0.4);
  },

  'imperial-chinese-pavilion': (p) => {
    p.sky([[0, '#c9d6d2'], [1, '#f2ead8']], 0, 0.8);
    p.sun(0.75, 0.2, 0.035, '#f7e3c4', 'rgba(240,200,160,.35)');
    for (const [b, a, col] of [[0.5, 0.32, '#a9b8b2'], [0.6, 0.3, '#8a9c96'], [0.72, 0.28, '#6a7e78']] as const) p.ridge(b, a, col, { rough: 0.7 });
    p.mist(0.55, 0.06, 'rgba(255,255,255,.9)', 0.55);
    p.mist(0.68, 0.05, 'rgba(255,255,255,.8)', 0.45);
    p.ridge(0.82, 0.16, '#4d605a', { rough: 0.65 });
    p.forest(0.86, 10, 0.06, 0.12, '#2c3d33', undefined, 0.6, 1);
    // Pavilion in the foreground.
    p.rect(0.12, 0.62, 0.36, 0.05, '#6b2a20');
    for (const x of [0.15, 0.25, 0.35, 0.45]) p.rect(x - 0.008, 0.67, 0.016, 0.22, '#8e2f22');
    p.roof(0.3, 0.56, 0.42, 0.12, '#2c3436');
    p.rect(0.08, 0.89, 0.44, 0.03, '#7a6a58');
    p.rect(0, 0.92, 1, 0.08, '#4a4038');
    p.birds(4, 0.15, 0.3, 'rgba(40,40,40,.6)');
    p.vignette(0.25);
  },

  'japanese-mountain-temple': (p) => {
    p.sky([[0, '#1a2a3a'], [1, '#5b7486']], 0, 0.6);
    p.ridge(0.45, 0.2, '#30455a', { rough: 0.6 });
    p.mist(0.48, 0.06, 'rgba(200,215,225,.6)', 0.45);
    p.forest(0.6, 40, 0.1, 0.22, '#1a2b26');
    p.pagoda(0.6, 0.6, 0.12, 4, '#4a2a22', '#1a1c1e');
    p.ground(0.6, '#24352c', '#141f19');
    p.forest(0.8, 12, 0.3, 0.5, '#0f1a15', undefined, 0, 0.25);
    p.forest(0.8, 10, 0.3, 0.5, '#0f1a15', undefined, 0.8, 1);
    // Stone lanterns along a path.
    p.poly([[0.42, 1], [0.48, 0.62], [0.52, 0.62], [0.58, 1]], '#3a423c');
    for (const [x, y, s] of [[0.36, 0.82, 1], [0.64, 0.82, 1], [0.44, 0.68, 0.6], [0.56, 0.68, 0.6]] as const) {
      p.rect(x - 0.008 * s, y - 0.06 * s, 0.016 * s, 0.06 * s, '#59605a');
      p.rect(x - 0.02 * s, y - 0.09 * s, 0.04 * s, 0.03 * s, '#6a716b');
      p.poly([[x - 0.03 * s, y - 0.09 * s], [x, y - 0.12 * s], [x + 0.03 * s, y - 0.09 * s]], '#4a504b');
      p.lamp(x, y - 0.075 * s, 0.06 * s, 'rgba(255,190,110,.7)');
    }
    p.rain(90, 'rgba(190,210,230,.25)');
    p.fireflies(14, { x0: 0.1, x1: 0.9, y0: 0.6, y1: 0.9 });
    p.vignette(0.45);
  },

  'greek-academy': (p) => {
    p.sky([[0, '#3d86d6'], [1, '#bfe2f5']], 0, 0.55);
    p.clouds(5, 0.08, 0.3, 'rgba(255,255,255,.95)', 0.7, 0.003);
    p.sun(0.15, 0.12, 0.03, '#ffffff', 'rgba(255,255,230,.5)');
    p.water(0.52, 0.66, '#2a7ac0', '#1c5f9e', { sparkle: 'rgba(255,255,255,.8)' });
    p.ridge(0.53, 0.05, '#7a9aa8');
    p.ground(0.66, '#d9cba5', '#b8a77c');
    for (let i = 0; i < 6; i++) p.roundTree(p.rand(0.0, 1), p.rand(0.68, 0.76), p.rand(0.06, 0.09), '#7a8a52', '#4a3a28');
    p.foreground();
    // Temple facade on the right: pediment, columns, steps.
    p.poly([[0.5, 0.2], [0.76, 0.1], [1.02, 0.2]], '#f1ece0');
    p.rect(0.5, 0.2, 0.52, 0.04, '#e6dfcf');
    for (let i = 0; i < 6; i++) p.column(0.53 + i * 0.09, 0.24, 0.82, 0.04, '#f5f1e6', 'rgba(0,0,0,.1)');
    for (let i = 0; i < 3; i++) p.rect(0.47 - i * 0.02, 0.82 + i * 0.03, 0.6 + i * 0.04, 0.03, i % 2 ? '#e8e1d0' : '#d8d0bc');
    p.ground(0.91, '#cbbd98', '#a89870');
    p.birds(4, 0.15, 0.3);
    p.vignette(0.25);
  },

  'renaissance-workshop': (p) => {
    p.sky([[0, '#8cb6d8'], [1, '#f3e2b8']], 0, 0.6);
    p.ridge(0.45, 0.08, '#8da0a8');
    p.hills(0.55, 0.08, '#7a8f58', { waves: 1.5 });
    for (let i = 0; i < 6; i++) p.cypress(p.rand(0.45, 0.95), 0.52, 0.12, '#38502e');
    p.houses(0.55, 8, 0.02, '#d9c09a', '#a0583a', 0.4, 0.9);
    const win: Opening = { kind: 'arch', x: 0.42, y: 0.1, w: 0.4, h: 0.5 };
    const plaster = p.c.createLinearGradient(0, 0, p.w, 0);
    plaster.addColorStop(0, '#5a3e26');
    plaster.addColorStop(1, '#7a5a3a');
    p.wall(plaster, [win], { frame: '#3a2614', mullions: [2, 3], sill: '#4e3420' });
    p.windowLight(win, '#fff1c8', -0.12, 0.38);
    // Drawings, gears and a shelf.
    const c = p.c;
    p.rect(0.06, 0.14, 0.14, 0.18, '#d9c49a');
    c.strokeStyle = 'rgba(90,60,30,.7)';
    c.lineWidth = 1.5;
    for (const [x, y, r] of [[0.11, 0.21, 0.03], [0.16, 0.25, 0.02], [0.24, 0.42, 0.04]] as const) {
      c.beginPath();
      c.arc(p.X(x), p.Y(y), r * p.S, 0, Math.PI * 2);
      c.stroke();
    }
    p.rect(0.22, 0.14, 0.12, 0.14, '#cdb88c');
    p.shelves(0.04, 0.46, 0.3, 0.24, '#3a2414', ['#7a2a20', '#2a4a6a', '#6a5a2a', '#3a5a3a', '#a07a40']);
    p.floor(0.8, '#4a3220', '#24170c', 'rgba(0,0,0,.2)');
    p.rect(0.36, 0.7, 0.5, 0.035, '#5a3a20');
    p.rect(0.38, 0.735, 0.025, 0.2, '#3e2814');
    p.rect(0.82, 0.735, 0.025, 0.2, '#3e2814');
    p.rect(0.5, 0.675, 0.14, 0.025, '#e6d6b0');
    p.lamp(0.42, 0.68, 0.2);
    p.dust(50, 'rgba(255,240,200,.7)', { x0: 0.3, x1: 0.9, y0: 0.2, y1: 0.8 });
    p.vignette(0.45);
  },

  'viking-longhouse': (p) => {
    p.sky([[0, '#140c08'], [1, '#2a1a10']]);
    // Roof: a dark A-frame with rafters and purlins receding toward the far gable.
    const c = p.c;
    p.poly([[0, 0.62], [0.5, 0.02], [1, 0.62]], '#2a1a0f');
    p.poly([[0.3, 0.6], [0.5, 0.3], [0.7, 0.6]], '#1a0f08');
    for (let i = 0; i < 6; i++) {
      const s = 1 - i * 0.14;
      c.strokeStyle = '#4a2e18';
      c.lineWidth = (p.S / 60) * s;
      c.beginPath();
      c.moveTo(p.X(0.5 - 0.5 * s), p.Y(0.62 - 0.02 * (1 - s)));
      c.lineTo(p.X(0.5), p.Y(0.02 + 0.28 * (1 - s)));
      c.lineTo(p.X(0.5 + 0.5 * s), p.Y(0.62 - 0.02 * (1 - s)));
      c.stroke();
    }
    c.strokeStyle = '#3a2412';
    c.lineWidth = p.S / 150;
    for (const f of [0.25, 0.5, 0.75]) {
      for (const side of [-1, 1]) {
        c.beginPath();
        c.moveTo(p.X(0.5 + side * 0.5 * f), p.Y(0.62 - 0.6 * (1 - f)));
        c.lineTo(p.X(0.5 + side * 0.2 * f), p.Y(0.6 - 0.3 * (1 - f) * 0.9));
        c.stroke();
      }
    }
    // Posts down both sides.
    for (const [x, w] of [[0.12, 0.03], [0.26, 0.02], [0.36, 0.014], [0.64, 0.014], [0.74, 0.02], [0.88, 0.03]] as const) p.rect(x - w / 2, 0.3, w, 0.45, '#3a2414');
    // Shields on the walls.
    for (const [x, col] of [[0.08, '#8a2a20'], [0.2, '#2a4a7a'], [0.8, '#c8a040'], [0.92, '#2a5a3a']] as const) {
      p.disc(x, 0.5, 0.045, col);
      p.disc(x, 0.5, 0.012, '#888');
      c.strokeStyle = '#3a2a1a';
      c.lineWidth = p.S / 200;
      c.beginPath();
      c.arc(p.X(x), p.Y(0.5), 0.045 * p.S, 0, Math.PI * 2);
      c.stroke();
    }
    p.floor(0.72, '#2a1c12', '#120b06');
    // Benches and the central hearth.
    p.rect(0, 0.74, 0.3, 0.04, '#3a2616');
    p.rect(0.7, 0.74, 0.3, 0.04, '#3a2616');
    p.poly([[0.38, 0.86], [0.62, 0.86], [0.66, 0.9], [0.34, 0.9]], '#4a4440');
    p.fire(0.5, 0.86, 0.1, 0.9);
    p.embers(0.5, 0.84, 0.06, 30);
    p.mist(0.25, 0.08, 'rgba(120,100,90,.4)', 0.3);
    p.vignette(0.55);
  },

  'silk-road-caravanserai': (p) => {
    p.sky([[0, '#1d1a3a'], [0.5, '#8a4a5a'], [1, '#e8a060']], 0, 0.6);
    p.stars(70, 0.3);
    p.moon(0.18, 0.15, 0.022);
    p.ridge(0.55, 0.12, '#5a3a4a');
    p.hills(0.62, 0.05, '#a0603e', { waves: 1.3, light: 'rgba(255,180,120,.6)' });
    // Camels on the horizon.
    for (const x of [0.62, 0.68, 0.73]) {
      p.rect(x, 0.585, 0.03, 0.012, '#2a1a1a');
      p.disc(x + 0.012, 0.582, 0.008, '#2a1a1a');
      p.rect(x + 0.03, 0.572, 0.004, 0.018, '#2a1a1a');
      for (const lx of [0.003, 0.024]) p.rect(x + lx, 0.597, 0.003, 0.02, '#2a1a1a');
    }
    p.ground(0.64, '#b07848', '#7a4e2e');
    // Courtyard arcade framing the view.
    const arches: Opening[] = [0.06, 0.38, 0.7].map((x) => ({ kind: 'arch', x, y: 0.2, w: 0.24, h: 0.55 }) as Opening);
    const brick = p.c.createLinearGradient(0, 0, 0, p.h);
    brick.addColorStop(0, '#5a3520');
    brick.addColorStop(1, '#8a5a36');
    p.wall(brick, arches, { frame: '#3a2012' });
    p.texture('stone', '#2a160a', 0.3);
    for (let i = 0; i < 24; i++) p.rect(i / 24, 0.12, 0.02, 0.015, i % 2 ? '#2a6a8a' : '#d8b060');
    p.floor(0.8, '#6a4428', '#3a2414');
    for (const x of [0.18, 0.5, 0.82]) {
      p.rect(x - 0.002, 0.2, 0.004, 0.05, '#2a1a0a');
      p.lamp(x, 0.27, 0.12, 'rgba(255,170,90,.6)');
    }
    p.vignette(0.4);
  },

  'imperial-palace': (p) => {
    p.sky([[0, '#3a3060'], [0.5, '#c86a50'], [1, '#f2b070']], 0, 0.55);
    p.sun(0.2, 0.45, 0.04, '#fff0c8', 'rgba(255,170,100,.55)');
    p.clouds(6, 0.08, 0.35, 'rgba(255,190,160,.7)', 0.45, 0.002);
    p.ridge(0.5, 0.12, '#6a4a5a');
    p.ground(0.55, '#4a3a3a', '#2a2026');
    // City below with lights coming on.
    p.city(0.82, 0, 0.03, 0.08, '#2a2026', 'rgba(255,200,120,.9)', 0.25);
    p.houses(0.9, 60, 0.03, '#3a2a2a', '#1e1418', 0, 1, 'rgba(255,190,110,.85)');
    p.foreground();
    // Palace terraces and roofs.
    p.rect(0.25, 0.5, 0.5, 0.06, '#8a3a2a');
    p.rect(0.2, 0.56, 0.6, 0.05, '#d8c8a8');
    for (let i = 0; i < 9; i++) p.rect(0.28 + i * 0.055, 0.42, 0.012, 0.08, '#9a3020');
    p.roof(0.5, 0.36, 0.56, 0.12, '#c8902a');
    p.roof(0.5, 0.25, 0.34, 0.09, '#c8902a');
    p.rect(0.4, 0.3, 0.2, 0.06, '#9a3020');
    for (const x of [0.3, 0.7]) p.lamp(x, 0.48, 0.08);
    p.birds(6, 0.15, 0.3, 'rgba(40,20,30,.7)');
    p.vignette(0.35);
  },
};

/** Generic scene for environments added later without a recipe: a calm horizon in their colours. */
export const fallbackRecipe =
  (color: string): Recipe =>
  (p) => {
    p.sky([[0, '#05070f'], [1, color]]);
    p.stars(80, 0.5);
    p.ridge(0.75, 0.15, 'rgba(0,0,0,.45)');
    p.vignette(0.4);
  };
