// Adapted from Pixel Plays (MIT), Copyright (c) 2026 Amir Mushich.
// Source: https://github.com/amirmushichge/pixel-plays
// See LICENSES/Pixel-Plays.txt. No browser APIs, audio or music are included.
// Original rasterizer and Balote scene/game logic; isolated per instance.
export function createBalote(seed = 1) {
  let rng = seed >>> 0;
  const Math = Object.create(globalThis.Math);
  Math.random = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
'use strict';
// Shared pixel renderer for every game: orthographic camera, depth buffer, ramps, shadows, edges and wind.
// A game sets window.PP_SCENE before loading this file, then draws through these globals.
const SCENE = { originY: 22, shadowX: 1.3, shadowY: -.12 };
const W = 360, H = 280, S = 10;
const SIN = 0.5, COS = Math.sqrt(3) / 2, R2 = Math.SQRT2;
const OX = W / 2, OY = H / 2 + (SCENE.originY || 0);
const SHADOW_X = SCENE.shadowX == null ? 1.3 : SCENE.shadowX, SHADOW_Y = SCENE.shadowY == null ? -.12 : SCENE.shadowY;
const pix = new Uint32Array(W * H);
const zb = new Float32Array(W * H);
const bakedPix = new Uint32Array(W * H);
const bakedZ = new Float32Array(W * H);
const ground = new Uint8Array(W * H);
const shadowMask = new Uint8Array(W * H);
const groundZ = new Float32Array(W * H);
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + .5) / 16);
const COOL = [46, 38, 84], WARM = [255, 232, 180];
const SHOE = [226, 222, 212], BARK = [92, 74, 60];
const GRASS = [[34, 62, 50], [52, 88, 52], [82, 118, 54], [124, 146, 62], [168, 172, 76]];
const GRADIENT_Y = COS / (S * SIN), EDGE = .28;

const rgb = (r, g, b) => (255 << 24 | Math.min(255, b | 0) << 16 | Math.min(255, g | 0) << 8 | Math.min(255, r | 0)) >>> 0;
// hue-shifted ramp: shadows drift to violet, lights drift to warm yellow
const ramps = new WeakMap();
function rampOf(c) {
  let ramp = ramps.get(c);
  if (ramp) return ramp;
  const mix = (m, tint, k) => rgb(lerp(c[0] * m, tint[0], k), lerp(c[1] * m, tint[1], k), lerp(c[2] * m, tint[2], k));
  ramp = [mix(.4, COOL, .34), mix(.62, COOL, .18), mix(.84, COOL, .05), mix(1, WARM, 0), mix(1.1, WARM, .22)];
  ramps.set(c, ramp);
  return ramp;
}
const bayerAt = (ix, iy) => BAYER[(iy & 3) * 4 + (ix & 3)];
function tint(i, r, g, b) {
  const c = pix[i];
  pix[i] = rgb((c & 255) * r, (c >> 8 & 255) * g, (c >> 16 & 255) * b);
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);
function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = ease(x - ix), fy = ease(y - iy);
  return lerp(lerp(hash(ix, iy), hash(ix + 1, iy), fx), lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), fx), fy);
}
function project(x, y, z) {
  const u = (x - y) / R2, v = (x + y) / R2;
  return { sx: OX + u * S, sy: OY + (v * SIN - z * COS) * S, d: v * COS + z * SIN };
}
function unproject(sx, sy) {
  const u = (sx - OX) / S, v = (sy - OY) / (S * SIN);
  return { x: (u + v) / R2, y: (v - u) / R2 };
}

let capture = null; // when set, sphere() records pixels instead of drawing them
function sphere(x, y, z, r, c, mode) {
  const ramp = rampOf(c);
  const p = project(x, y, z), rp = Math.max(r * S, .75);
  const y0 = Math.max(0, Math.floor(p.sy - rp)), y1 = Math.min(H - 1, Math.ceil(p.sy + rp));
  const x0 = Math.max(0, Math.floor(p.sx - rp)), x1 = Math.min(W - 1, Math.ceil(p.sx + rp));
  for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
    const dx = (ix + .5 - p.sx) / rp, dy = (iy + .5 - p.sy) / rp, nn = dx * dx + dy * dy;
    if (nn > 1) continue;
    const nz = Math.sqrt(1 - nn), d = p.d + r * nz, i = iy * W + ix;
    if (d <= zb[i]) continue;
    let l = clamp(-.55 * dx - .6 * dy + .58 * nz, 0, 1);
    if (mode === 'rough') l += (hash(ix, iy) - .5) * .55;
    if (dy > .35) l = Math.max(l, .12 + dy * .24); // warm light bouncing off the ground
    if (capture) {
      capture.push(ix, iy, d, ramp[clamp(Math.floor(l * 4.4 + .2 + (bayerAt(ix, iy) - .5) * .7), 0, 4)]);
      continue;
    }
    zb[i] = d;
    if (mode === 'gloss' && l > .9) { pix[i] = rgb(255, 250, 232); continue; }
    // figures get flat bands with no dither, so they read as sharp shapes against the textured ground
    if (mode === 'solid') { pix[i] = ramp[clamp(Math.floor(l * 4.4 + .2), 1, 4)]; continue; }
    pix[i] = ramp[clamp(Math.floor(l * 4.4 + .2 + (bayerAt(ix, iy) - .5) * .7), 0, 4)];
  }
}
function capsule(a, b, r0, r1, colorOf, mode) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = Math.max(1, Math.ceil(len / (Math.min(r0, r1) * .45)));
  for (let k = 0; k <= n; k++) {
    const t = k / n, z = lerp(a[2], b[2], t);
    sphere(lerp(a[0], b[0], t), lerp(a[1], b[1], t), z, lerp(r0, r1, t), colorOf(z), mode);
  }
}
function box(x0, y0, z0, x1, y1, z1, c, seed = 0) {
  const ramp = rampOf(c);
  const paint = (x, y, z, base, grain) => {
    const p = project(x, y, z), ix = p.sx | 0, iy = p.sy | 0;
    if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
    const i = iy * W + ix;
    if (p.d <= zb[i]) return;
    zb[i] = p.d;
    pix[i] = ramp[clamp(Math.floor(base + (grain - .5) * 1.3 + (bayerAt(ix, iy) - .5) * .5), 0, 4)];
  };
  const step = .045, longX = x1 - x0 >= y1 - y0;
  for (let a = x0; a <= x1; a += step) for (let b = y0; b <= y1; b += step) {
    paint(a, b, z1, 3.4, longX ? noise(a * .8 + seed, b * 9) : noise(a * 9, b * .8 + seed));
  }
  for (let a = x0; a <= x1; a += step) for (let b = z0; b <= z1; b += step) paint(a, y1, b, 2.3, noise(a * .8 + seed, b * 9));
  for (let a = y0; a <= y1; a += step) for (let b = z0; b <= z1; b += step) paint(x1, a, b, 1.2, noise(a * .8 + seed, b * 9));
}
function castShadow(x, y, z, r, strength = 1, dither = .4) {
  const p = project(x + SHADOW_X * z, y + SHADOW_Y * z, 0);
  const rx = r * S * 1.05, ry = rx * SIN + 1;
  const y0 = Math.max(0, Math.floor(p.sy - ry)), y1 = Math.min(H - 1, Math.ceil(p.sy + ry));
  const x0 = Math.max(0, Math.floor(p.sx - rx)), x1 = Math.min(W - 1, Math.ceil(p.sx + rx));
  for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
    const dx = (ix + .5 - p.sx) / rx, dy = (iy + .5 - p.sy) / ry;
    if (dx * dx + dy * dy + (bayerAt(ix, iy) - .5) * dither > 1) continue;
    const i = iy * W + ix;
    if (shadowMask[i] < strength) shadowMask[i] = strength;
  }
}
function applyShadows(refZ) {
  for (let i = 0; i < pix.length; i++) {
    const s = shadowMask[i];
    if (!s) continue;
    shadowMask[i] = 0;
    if (!ground[i] || zb[i] !== refZ[i]) continue;
    if (s === 1) tint(i, .54, .52, .72);
    else tint(i, .36, .34, .56);
  }
}
// pixel-art edges from the depth buffer. The ground is never touched, so nothing halos around a figure:
// an object darkens its own silhouette against the ground, and gets a warm rim only over another object
function shadeEdges() {
  for (let iy = 1; iy < H - 1; iy++) for (let ix = 1; ix < W - 1; ix++) {
    const i = iy * W + ix, d = zb[i];
    if (d < -1e8 || d === groundZ[i]) continue;
    const a = i - W, b = i + W, c = i - 1, e = i + 1;
    if (zb[a] === groundZ[a] || zb[b] === groundZ[b] || zb[c] === groundZ[c] || zb[e] === groundZ[e]) {
      tint(i, .68, .66, .76);
    } else if (d - zb[a] - GRADIENT_Y > EDGE || d - zb[c] > EDGE) {
      const p = pix[i];
      pix[i] = rgb(lerp(p & 255, WARM[0], .3), lerp(p >> 8 & 255, WARM[1], .3), lerp(p >> 16 & 255, WARM[2], .22));
    } else if (zb[e] - d > EDGE || zb[b] - GRADIENT_Y - d > EDGE) {
      tint(i, .74, .72, .82);
    }
  }
}

const KIND_NONE = 0, KIND_GRASS = 3;
const kinds = new Uint8Array(W * H);
/* ---------- wind ---------- */
const WIND_FPS = 8; // stepped on purpose: the sway should feel hand-animated, not simulated
const STILL = false;
const tufts = [], leaves = [];
const staticShadow = new Uint8Array(W * H);
const tuftLit = GRASS.map(c => rgb(...c)), tuftDark = GRASS.map(c => rgb(c[0] * .54, c[1] * .52, c[2] * .72));
function growGrass() {
  for (let iy = 3; iy < H; iy++) for (let ix = 0; ix < W; ix++) {
    const i = iy * W + ix;
    if (kinds[i] !== KIND_GRASS || hash(ix * 3, iy * 5) > .17) continue;
    const height = 1 + (hash(ix, iy * 2) * 3 | 0);
    tufts.push({
      ix, iy, i, height, base: Math.round(noise(ix * .09, iy * .18) * 2.2),
      phase: ix * .11 + iy * .19 + hash(ix, iy) * .9,
      bloom: hash(ix * 7, iy) < .022 ? rgb(...(hash(ix, iy) > .5 ? [250, 246, 226] : [240, 200, 84])) : 0,
    });
  }
}
function drawTufts(t) {
  for (const tuft of tufts) {
    const gust = Math.sin(t * .8 + tuft.phase) + .5 * Math.sin(t * 2.1 + tuft.phase * 2.3);
    const colors = staticShadow[tuft.i] ? tuftDark : tuftLit;
    for (let k = 1; k <= tuft.height; k++) {
      const jx = tuft.ix + Math.round(gust * .95 * k / 3), jy = tuft.iy - k;
      if (jx < 0 || jx >= W) continue;
      const j = jy * W + jx;
      if ((kinds[j] !== KIND_GRASS && kinds[j] !== KIND_NONE) || zb[j] !== groundZ[j]) continue;
      pix[j] = tuft.bloom && k === tuft.height ? tuft.bloom : colors[clamp(tuft.base + k + (gust > 1 ? 1 : 0), 1, 4)];
    }
  }
}
function drawLeaves(t) {
  for (const leaf of leaves) {
    const reach = clamp((leaf.z - 2.5) / 3, .3, 1);
    const swayX = (Math.sin(t * .9 + leaf.x * .5 + leaf.z * .7) + .55 * Math.sin(t * 2.3 + leaf.k * 1.7)) * reach;
    const dx = Math.round(swayX * .9), dy = Math.round(Math.sin(t * 1.3 + leaf.y + leaf.k) * reach * .45);
    const px = leaf.pixels;
    for (let n = 0; n < px.length; n += 4) {
      const ix = px[n] + dx, iy = px[n + 1] + dy;
      if (ix < 0 || iy < 0 || ix >= W || iy >= H) continue;
      const i = iy * W + ix;
      if (px[n + 2] <= zb[i]) continue;
      zb[i] = px[n + 2];
      pix[i] = px[n + 3];
    }
    if (leaf.k % 2 === 0) castShadow(leaf.x + swayX * .12, leaf.y, leaf.z, leaf.r);
  }
}
function bakeOcclusion() {
  const offsets = [];
  for (const r of [2, 4]) for (let k = 0; k < 8; k++) {
    offsets.push([Math.round(Math.cos(k * Math.PI / 4) * r), Math.round(Math.sin(k * Math.PI / 4) * r * .7)]);
  }
  for (let iy = 4; iy < H - 4; iy++) for (let ix = 4; ix < W - 4; ix++) {
    const i = iy * W + ix;
    if (!ground[i] || zb[i] !== groundZ[i]) continue;
    let hits = 0;
    for (const [ox, oy] of offsets) {
      const j = (iy + oy) * W + ix + ox;
      if (zb[j] !== groundZ[j]) hits++;
    }
    if (!hits) continue;
    if (hits >= 8) tint(i, .56, .54, .72);
    else if (hits / 8 > bayerAt(ix, iy)) tint(i, .74, .72, .84);
  }
}
function plot(x, y, z, color) {
  const p = project(x, y, z), ix = p.sx | 0, iy = p.sy | 0;
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
  const i = iy * W + ix;
  if (p.d <= zb[i]) return;
  zb[i] = p.d;
  pix[i] = color;
}
// a gnarled trunk, then a dark core under silver-green leaf clusters that sway in drawLeaves
const CROWN = [[.1, 0, 3.7, 1.6], [-1.4, -.7, 3.3, 1.2], [1.6, .7, 3.4, 1.25], [-.6, 1.1, 3.9, 1.1], [.9, -1.1, 4, 1.1], [.2, .1, 4.9, 1.05]];
const LEAF_DEEP = [58, 84, 62], LEAF_MID = [100, 126, 78], LEAF_SILVER = [146, 162, 112];
function growTree(x, y, scale = 1, count = 420, seed = 0) {
  const bark = () => BARK;
  capsule([x, y, 0], [x + .3 * scale, y + .1 * scale, 2.2 * scale], .36 * scale, .22 * scale, bark, 'rough');
  capsule([x + .3 * scale, y + .1 * scale, 2.2 * scale], [x - .8 * scale, y - .4 * scale, 3.3 * scale], .2 * scale, .13 * scale, bark, 'rough');
  capsule([x + .3 * scale, y + .1 * scale, 2.2 * scale], [x + 1.2 * scale, y + .4 * scale, 3.4 * scale], .2 * scale, .13 * scale, bark, 'rough');
  for (let n = 0; n < count; n++) {
    const k = n + seed, [cx, cy, cz, spread] = CROWN[n % CROWN.length];
    const a = hash(k, 7) * 6.283, tilt = hash(k, 8) * 2 - 1, d = Math.cbrt(hash(k, 9)) * spread, flat = Math.sqrt(1 - tilt * tilt);
    const rx = cx + Math.cos(a) * flat * d, ry = cy + Math.sin(a) * flat * d, rz = cz + tilt * d * .8;
    const tone = hash(k, 10) + (rz - 4.2) * .22 + (d / spread - .5) * .3;
    const leaf = tone > .72 ? LEAF_SILVER : tone > .3 ? LEAF_MID : LEAF_DEEP;
    capture = [];
    sphere(x + rx * scale, y + ry * scale, rz * scale, (.2 + hash(k, 11) * .22) * scale, leaf, 'rough');
    leaves.push({ x: x + rx * scale, y: y + ry * scale, z: rz * scale, k, r: .42 * scale, pixels: capture });
    capture = null;
  }
}
function figure(px, py, yaw, pose, palette, addBone) {
  const fx = Math.cos(yaw), fy = Math.sin(yaw), sx = -fy, sy = fx, base = pose.z || 0, k = pose.scale || 1;
  const P = (a, b, c) => [px + (fx * a + sx * b) * k, py + (fy * a + sy * b) * k, c * k + base];
  const add = (a, b, r0, r1, f) => addBone(a, b, r0 * k, r1 * k, f);
  const t = palette;
  const shirt = z => (Math.floor(z * 3.2) % 2 ? t.shirt : t.stripe); // about 3px bands: thinner ones read as noise
  const legs = () => t.legs, skin = () => t.skin;
  const crouch = pose.crouch || 0, lean = pose.lean || 0;
  const hipZ = 1.28 - crouch * .4;
  const hipA = -crouch * .15;
  const shA = hipA + Math.sin(lean) * .95, shZ = hipZ + Math.cos(lean) * .95;
  const neck = P(shA, 0, shZ + .08), head = P(shA + Math.sin(lean) * .32, 0, shZ + .36);
  const stance = pose.stance == null ? .2 : pose.stance;
  const footB = P(-stance * 1.2, .2, .12), footF = P(stance * 2, -.2, .12);
  const kneeB = P(-stance * .4 + crouch * .12, .22, .68 - crouch * .1);
  const kneeF = P(stance * 1.2 + crouch * .34, -.22, .72 - crouch * .08);
  const hipB = P(hipA, .15, hipZ), hipF = P(hipA, -.15, hipZ);
  add(hipB, kneeB, .17, .13, legs); add(kneeB, footB, .13, .1, legs);
  add(hipF, kneeF, .17, .13, legs); add(kneeF, footF, .13, .1, legs);
  add(footB, P(-stance * 1.2 + .16, .2, .08), .1, .09, () => SHOE);
  add(footF, P(stance * 2 + .16, -.2, .08), .1, .09, () => SHOE);
  add(P(hipA, 0, hipZ), neck, .3, .32, shirt);
  add(neck, head, .11, .12, skin);
  sphere2(add, head, .24, t.skin);
  sphere2(add, [head[0] - fx * .06, head[1] - fy * .06, head[2] + .08], .205, t.hair);
  const shR = P(shA, .36, shZ - .03), shL = P(shA, -.36, shZ - .03);
  const armR = pose.armR == null ? 0 : pose.armR, armL = pose.armL == null ? .08 : pose.armL;
  const elbowR = P(shA + Math.sin(armR) * .46, .4, shZ - .03 - Math.cos(armR) * .46);
  const handR = P(shA + Math.sin(armR + .18) * .95, .42, shZ - .03 - Math.cos(armR + .18) * .95);
  const elbowL = P(shA + Math.sin(armL) * .46, -.42, shZ - .03 - Math.cos(armL) * .46);
  const handL = P(shA + Math.sin(armL + .2) * .9, -.43, shZ - .03 - Math.cos(armL + .2) * .9);
  add(shR, elbowR, .12, .1, shirt); add(elbowR, handR, .09, .08, skin);
  add(shL, elbowL, .12, .1, shirt); add(elbowL, handL, .09, .08, skin);
  return handR;
}
function sphere2(add, c, r, color) { add(c, c, r, r, () => color); }
const dynamicAdd = (a, b, r0, r1, f) => { capsule(a, b, r0, r1, f, 'solid'); pendingShadows.push(a, r0, b, r1); };
const pendingShadows = [];
function flushShadows() {
  for (let i = 0; i < pendingShadows.length; i += 4) {
    const a = pendingShadows[i], ra = pendingShadows[i + 1], c = pendingShadows[i + 2];
    const n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]) / .25));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      castShadow(lerp(a[0], c[0], t), lerp(a[1], c[1], t), lerp(a[2], c[2], t), ra * .9, 1, 0);
    }
    if (a[2] < .25) castShadow(a[0], a[1], 0, .2, 2, 0); // contact under the feet
  }
}
function drawDots(points, color) {
  for (const [sx, sy] of points) {
    const ix = sx | 0, iy = sy | 0;
    if (ix >= 0 && iy >= 0 && ix < W && iy < H) pix[iy * W + ix] = color;
  }
}
const ARROW = [
  '....ooooo....',
  '....oXXXo....',
  '....oXXXo....',
  '....oXXXo....',
  'oooooXXXooooo',
  'oXXXXXXXXXXXo',
  '.oXXXXXXXXXo.',
  '..oXXXXXXXo..',
  '...oXXXXXo...',
  '....oXXXo....',
  '.....oXo.....',
  '......o......',
];
const INK = rgb(28, 27, 25), SIGNAL = rgb(255, 214, 10), PAPER = rgb(255, 255, 255);
// signals get a white halo, so they separate from whatever busy detail sits behind them
function haloDots(points) {
  const halo = [];
  for (const [x, y] of points) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) halo.push([x + dx, y + dy]);
  drawDots(halo, PAPER);
}
// a bobbing arrow whose tip points at (sx, sy)
function drawArrow(sx, sy, time) {
  const bob = STILL ? 0 : Math.floor(time * 3) % 2 * 2;
  const left = Math.round(sx) - 6, top = Math.round(sy) - ARROW.length - bob;
  const ink = [], fill = [];
  ARROW.forEach((row, y) => [...row].forEach((cell, x) => {
    if (cell === 'o') ink.push([left + x, top + y]);
    if (cell === 'X') fill.push([left + x, top + y]);
  }));
  haloDots(ink);
  drawDots(ink, INK);
  drawDots(fill, SIGNAL);
}

const pristinePix = new Uint32Array(W * H);
const trackMark = new Uint8Array(W * H);

const COURT_X = 12, COURT_Y = 3.8, BOARD = 0.3;
const THROW_X = 9.5, GRAVITY = 12, LAUNCH_VZ = 3, ROLL_DECEL = 6, MAX_SPEED = 15;
const WIN_SCORE = 5, BALLS_PER_TEAM = 4;
const BALL_R = 0.3, JACK_R = 0.16, JACK_COLOR = [232, 200, 62];
const TEAM = [
  { ball: [176, 58, 44], shirt: [188, 60, 44], stripe: [240, 232, 214], legs: [48, 47, 58], hair: [38, 28, 24], skin: [222, 170, 132] },
  { ball: [42, 76, 112], shirt: [40, 72, 110], stripe: [226, 228, 224], legs: [84, 72, 58], hair: [120, 112, 104], skin: [196, 146, 110] },
];
const SAND =[224, 198, 152], DIRT = [132, 100, 72];
const SAND_TONES = [[200, 172, 130], [211, 185, 141], [220, 196, 151], [229, 207, 163]];
const KIND_COURT = 1, KIND_DIRT = 2;
function pickLevel(v, ix, iy) { return clamp(Math.floor(1.5 + v * 2.4 + (bayerAt(ix, iy) - .5) * .9), 1, 4); }
function groundColor(x, y, ix, iy, i) {
  const edge = Math.pow(Math.pow(Math.abs(x) / 16.2, 4) + Math.pow(Math.abs(y) / 7.4, 4), .25);
  const rough = edge + (noise(x * 1.3, y * 1.3) - .5) * .13;
  if (rough > 1.04) return 0;
  if (rough > .93 && hash(ix, iy) < (rough - .93) / .11) return 0;
  const fine = hash(ix, iy), pebble = fine > .975, pebbleShade = hash(ix - 1, iy - 1) > .975;
  const onCourt = Math.abs(x) <= COURT_X && Math.abs(y) <= COURT_Y;
  if (onCourt) {
    kinds[i] = KIND_COURT;
    if (Math.abs(Math.abs(x) - 8) < .07 && fine > .16) return rgb(246, 240, 224);
    const lane = Math.max(0, 1 - Math.abs(y) / 1.8);
    const rake = Math.sin(y * 5 + noise(x * .4, y) * 3) * .05;
    const scuff = Math.abs(x - THROW_X) < 1.5 && Math.abs(y) < 1.3 ? noise(x * 2, y * 2) * .3 : 0;
    const v = .5 + (noise(x * .7, y * .9) - .5) * .7 + lane * .18 + rake - scuff;
    const ramp = rampOf(SAND);
    if (pebble) return ramp[4];
    if (pebbleShade) return ramp[1];
    // close tones here, or the dither reads as a checkerboard across the whole court
    return rgb(...SAND_TONES[clamp(Math.floor(v * 4 + (bayerAt(ix, iy) - .5) * .6), 0, 3)]);
  }
  const dirt = Math.max(Math.abs(x) - COURT_X, Math.abs(y) - COURT_Y);
  if (dirt < .3 + noise(x * 2.2, y * 2.2) * .9) {
    kinds[i] = KIND_DIRT;
    const ramp = rampOf(DIRT);
    if (pebble) return ramp[4];
    if (pebbleShade) return ramp[0];
    return ramp[pickLevel(.25 + noise(x * 3, y * 3) * .6, ix, iy)];
  }
  kinds[i] = KIND_GRASS;
  const t = noise(x * .9, y * .9) * 1.15 + (fine - .5) * .55 - .08;
  return rgb(...GRASS[clamp(Math.floor(t * 4.2), 0, 3)]);
}
function stampTrack(b) {
  const p = project(b.x, b.y, 0), ix = p.sx | 0, iy = p.sy | 0;
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
  const i = iy * W + ix;
  if (kinds[i] !== KIND_COURT || trackMark[i]) return;
  trackMark[i] = 1;
  const c = bakedPix[i];
  bakedPix[i] = rgb((c & 255) * .88, (c >> 8 & 255) * .87, (c >> 16 & 255) * .9);
}


function bake() {
  zb.fill(-1e9);
  pix.fill(rgb(255, 255, 255));
  for (let iy = 0; iy < H; iy++) for (let ix = 0; ix < W; ix++) {
    const g = unproject(ix + .5, iy + .5), i = iy * W + ix, c = groundColor(g.x, g.y, ix, iy, i);
    if (!c) continue;
    pix[i] = c; ground[i] = 1;
    zb[i] = (g.x + g.y) / R2 * COS;
  }
  growGrass();
  groundZ.set(zb);

  const wood = [122, 84, 50], woodLight = [146, 104, 62];
  for (let x = -COURT_X - BOARD; x < COURT_X + BOARD; x += 3) {
    const w = (x / 3 | 0) % 2 ? wood : woodLight;
    box(x, -COURT_Y - BOARD, 0, Math.min(x + 3, COURT_X + BOARD), -COURT_Y, BOARD, w, x | 0);
    box(x, COURT_Y, 0, Math.min(x + 3, COURT_X + BOARD), COURT_Y + BOARD, BOARD, w, x + 40 | 0);
  }
  for (const side of [-COURT_X - BOARD, COURT_X]) box(side, -COURT_Y, 0, side + BOARD, COURT_Y, BOARD, wood, side | 0);

  // bench
  box(-2.3, -5.25, .62, 2.3, -4.65, .74, [156, 112, 66], 3);
  box(-2.3, -5.3, .9, 2.3, -5.2, 1.5, [132, 92, 54], 4);
  for (const x of [-2, 1.85]) box(x, -5.2, 0, x + .15, -4.7, .62, [60, 56, 54], 5);
  // jug and crate by the bench
  box(2.9, -5.5, 0, 3.8, -4.7, .5, [146, 108, 66], 6);
  const bottle = [68, 110, 76];
  capsule([3.35, -5.1, .6], [3.35, -5.1, 1], .16, .1, () => bottle, 'gloss');

  growTree(-9.5, -5.4);
  // shadows of the bench, crate and boards
  for (let t = -2.2; t <= 2.2; t += .3) castShadow(t, -4.95, .68, .3);
  castShadow(3.35, -5.1, .3, .5);
  castShadow(3.35, -5.1, .8, .14);
  // a neighbour watching the game
  pendingShadows.length = 0;
  figure(-4.4, -5.3, .9, { armR: .1, armL: .1, stance: .08 }, TEAM[1], dynamicAdd);
  flushShadows();
  bakeOcclusion();
  staticShadow.set(shadowMask);
  applyShadows(groundZ);

  pristinePix.set(pix);
  bakedPix.set(pix);
  bakedZ.set(zb);
}

/* ---------- game state ---------- */
const G = {
  phase: 'aim', team: 0, balls: [], jack: null, left: [BALLS_PER_TEAM, BALLS_PER_TEAM],
  score: [0, 0], yaw: Math.PI, power: 0, swing: 0, timer: 0, starter: 0, result: null, ai: null,
  time: 0, pointer: null, status: '',
};

function renderHud() {}
function setStatus(text) { G.status = text; }
function sound() {}
function newFrame() {
  bakedPix.set(pristinePix);
  trackMark.fill(0);
  G.balls = [];
  const jx = -8 + Math.random() * 5, jy = (Math.random() - .5) * 4.4;
  G.jack = makeBall(jx + 2.4, jy * .6, .9, -1, JACK_R, .25);
  G.jack.vx = -3.6; G.jack.vy = jy * .35; G.jack.vz = 1.6;
  G.left = [BALLS_PER_TEAM, BALLS_PER_TEAM];
  G.result = null;
  G.phase = 'settle-jack';
  renderHud();
}
function makeBall(x, y, z, team, r, mass) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, team, r, mass };
}
const allBalls = () => G.jack ? [G.jack, ...G.balls] : G.balls;
function nearest(team) {
  let best = Infinity;
  for (const b of G.balls) if (b.team === team) best = Math.min(best, Math.hypot(b.x - G.jack.x, b.y - G.jack.y));
  return best;
}
function nextTurn() {
  if (!G.left[0] && !G.left[1]) return endFrame();
  const d = [nearest(0), nearest(1)];
  let t;
  if (d[0] === Infinity && d[1] === Infinity) t = G.starter;
  else if (d[0] === Infinity) t = 0;
  else if (d[1] === Infinity) t = 1;
  else t = d[0] > d[1] ? 0 : 1;
  if (!G.left[t]) t = 1 - t;
  G.team = t;
  G.power = 0; G.swing = 0;
  G.yaw = Math.atan2(G.jack.y, G.jack.x - THROW_X);
  G.phase = 'aim';
  if (t === 1) { G.ai = planAI(); G.timer = 0; setStatus('rival is lining up'); }
  else setStatus('drag back, release to throw');
}
function planAI() {
  const mine = nearest(1), yours = nearest(0);
  let tx = G.jack.x, ty = G.jack.y, extra = 0;
  if (yours < 1 && yours < mine && Math.random() < .45) {
    let target = null, best = Infinity;
    for (const b of G.balls) if (b.team === 0) {
      const d = Math.hypot(b.x - G.jack.x, b.y - G.jack.y);
      if (d < best) { best = d; target = b; }
    }
    tx = target.x; ty = target.y; extra = 3.2;
  }
  const dist = Math.hypot(tx - THROW_X, ty) + extra;
  // distance = air-time * v + v^2 / (2 * decel)
  const air = 2 * LAUNCH_VZ / GRAVITY + .08;
  const v = (-air + Math.sqrt(air * air + 2 * dist / ROLL_DECEL)) * ROLL_DECEL;
  const spread = 1 + (Math.random() - .5) * .13;
  return {
    power: clamp(v * spread / MAX_SPEED, .12, 1),
    yaw: Math.atan2(ty, tx - THROW_X) + (Math.random() - .5) * .07,
  };
}
function release() {
  if (G.power < .05) { G.power = 0; return; }
  G.phase = 'swing'; G.swing = 0; G.released = false;
  setStatus('');
}
function launch() {
  const fx = Math.cos(G.yaw), fy = Math.sin(G.yaw);
  const b = makeBall(THROW_X + fx * .8, fy * .8 + .42 * Math.cos(G.yaw) * 0, .72, G.team, BALL_R, 1);
  const v = G.power * MAX_SPEED;
  b.vx = fx * v; b.vy = fy * v; b.vz = LAUNCH_VZ;
  G.balls.push(b);
  G.left[G.team]--;
  renderHud();
  sound('whoosh');
}
function endFrame() {
  const d = [nearest(0), nearest(1)], winner = d[0] < d[1] ? 0 : 1, other = d[1 - winner];
  const counted = G.balls.filter(b => b.team === winner && Math.hypot(b.x - G.jack.x, b.y - G.jack.y) < other);
  G.score[winner] += counted.length;
  G.starter = winner;
  G.result = { winner, counted };
  G.timer = 0;
  renderHud();
  sound('point');
  const n = counted.length, who = winner === 0 ? 'you take' : 'rival takes';
  if (G.score[winner] >= WIN_SCORE) {
    G.phase = 'over';
    setStatus((winner === 0 ? 'you win' : 'rival wins') + ' ' + G.score[0] + '–' + G.score[1] + ' · tap to play again');
  } else {
    G.phase = 'frame-end';
    setStatus(who + ' ' + n + (n === 1 ? ' point' : ' points') + ' · tap to continue');
  }
}
function resetMatch() {
  G.score = [0, 0]; G.starter = 0;
  newFrame();
}

/* ---------- physics ---------- */
function stepPhysics(dt) {
  const list = allBalls();
  for (const b of list) {
    if (b.z > b.r || b.vz > 0) {
      b.vz -= GRAVITY * dt;
      b.z += b.vz * dt;
      if (b.z <= b.r) {
        b.z = b.r;
        if (b.vz < -1.6) { sound('thud', Math.min(1, -b.vz / 5)); b.vz *= -.22; b.vx *= .82; b.vy *= .82; }
        else b.vz = 0;
      }
    }
    // a clack between a ball and the smaller jack can push one into the ground
    if (b.z <= b.r && b.vz < 0) b.vz = 0;
    b.x += b.vx * dt; b.y += b.vy * dt;
    const sp =Math.hypot(b.vx, b.vy);
    if (b.z <= b.r + .001 && sp > 0) {
      if (sp > .4) stampTrack(b);
      const next = Math.max(0, sp - ROLL_DECEL * dt);
      const kick = 1 + (Math.random() - .5) * .002;
      b.vx *= next / sp * kick; b.vy *= next / sp / kick;
      if (next < .03) { b.vx = 0; b.vy = 0; }
    }
    if (b.z < BOARD + b.r) {
      const lx = COURT_X - b.r, ly = COURT_Y - b.r;
      if (Math.abs(b.x) > lx) { b.x = Math.sign(b.x) * lx; b.vx *= -.5; sound('board', Math.min(1, Math.abs(b.vx) / 4)); }
      if (Math.abs(b.y) > ly) { b.y = Math.sign(b.y) * ly; b.vy *= -.5; sound('board', Math.min(1, Math.abs(b.vy) / 4)); }
    }
  }
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j], minD = a.r + b.r;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, dd = Math.hypot(dx, dy, dz);
    if (dd >= minD || dd === 0) continue;
    const nx = dx / dd, ny = dy / dd, nz = dz / dd, overlap = minD - dd, total = a.mass + b.mass;
    a.x -= nx * overlap * b.mass / total; a.y -= ny * overlap * b.mass / total;
    b.x += nx * overlap * a.mass / total; b.y += ny * overlap * a.mass / total;
    const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz;
    if (rel >= 0) continue;
    const imp = -(1 + .82) * rel / (1 / a.mass + 1 / b.mass);
    a.vx -= imp / a.mass * nx; a.vy -= imp / a.mass * ny; a.vz -= imp / a.mass * nz;
    b.vx += imp / b.mass * nx; b.vy += imp / b.mass * ny; b.vz += imp / b.mass * nz;
    sound('clack', Math.min(1, -rel / 6));
  }
}
const atRest = () => allBalls().every(b => !b.vx && !b.vy && !b.vz && b.z <= b.r + .001);

function update(dt) {
  G.time += dt;
  for (let k = 0; k < 4; k++) stepPhysics(dt / 4);
  if (G.phase === 'settle-jack') {
    setStatus('');
    if (atRest()) nextTurn();
  } else if (G.phase === 'aim' && G.team === 1) {
    G.timer += dt;
    const t = clamp((G.timer - .55) / .7, 0, 1);
    G.yaw = lerp(G.yaw, G.ai.yaw, Math.min(1, dt * 6));
    G.power = G.ai.power * ease(t);
    if (t >= 1 && G.timer > 1.45) release();
  } else if (G.phase === 'swing') {
    G.swing = Math.min(1, G.swing + dt / .22);
    if (!G.released && G.swing > .62) { G.released = true; launch(); }
    if (G.swing >= 1) { G.phase = 'roll'; G.timer = 0; }
  } else if (G.phase === 'roll') {
    G.timer += dt;
    if (G.timer > .25 && atRest()) nextTurn();
  } else if (G.phase === 'frame-end' || G.phase === 'over') {
    G.timer += dt;
  }
}

/* ---------- drawing ---------- */
function poseFor(active) {
  const breathe = Math.sin(G.time * 1.8) * .012;
  if (!active) return { armR: .05 + breathe, armL: .1, stance: .08, lean: breathe };
  const pull = G.phase === 'aim' ? G.power : 0;
  if (G.phase === 'aim') {
    return { crouch: .35 + pull * .45, lean: .3 + pull * .24, stance: .2 + pull * .1, armR: -.1 - pull * 1.15, armL: .38 + pull * .3 };
  }
  if (G.phase === 'swing') {
    const t = ease(G.swing), from = -.1 - G.power * 1.15;
    return { crouch: lerp(.35 + G.power * .45, .42, t), lean: lerp(.3 + G.power * .24, .5, t), stance: .3, armR: lerp(from, 1.35, t), armL: lerp(.38, -.25, t) };
  }
  const settle = clamp(G.timer * 1.5, 0, 1);
  return { crouch: lerp(.42, .08, ease(settle)), lean: lerp(.5, .08, ease(settle)), stance: lerp(.3, .14, settle), armR: lerp(1.35, .1, ease(settle)), armL: lerp(-.25, .1, settle) };
}
function drawAim() {
  const fx = Math.cos(G.yaw), fy = Math.sin(G.yaw), v = G.power * MAX_SPEED;
  if (G.power < .05) return;
  const dots = [];
  let t = .05, x = THROW_X + fx * .8, y = fy * .8, z = .72, vz = LAUNCH_VZ, landed = null;
  for (let k = 0; k < 40; k++) {
    x += fx * v * .03; y += fy * v * .03; vz -= GRAVITY * .03; z += vz * .03;
    if (z <= BALL_R) { landed = { x, y }; break; }
    if (k % 2 === 0) { const p = project(x, y, z); dots.push([p.sx, p.sy]); }
    t += .03;
  }
  const dark = rgb(28, 27, 25);
  drawDots(dots, dark);
  if (landed) {
    const p = project(landed.x, landed.y, 0), cross = [];
    for (let k = -2; k <= 2; k++) cross.push([p.sx + k, p.sy], [p.sx, p.sy + k]);
    drawDots(cross, dark);
  }
}
function drawResult() {
  if (!G.result) return;
  const j = project(G.jack.x, G.jack.y, .05);
  const tick = Math.floor(G.time * 6) % 2;
  const color = rgb(...TEAM[G.result.winner].ball);
  for (const b of G.result.counted) {
    const p = project(b.x, b.y, .05), n = Math.ceil(Math.hypot(p.sx - j.sx, p.sy - j.sy) / 2), dots = [];
    for (let k = 0; k <= n; k++) if ((k + tick) % 2) dots.push([lerp(j.sx, p.sx, k / n), lerp(j.sy, p.sy, k / n)]);
    drawDots(dots, color);
  }
}
function draw() {
  pix.set(bakedPix);
  zb.set(bakedZ);
  const thrower = G.team, waiter = 1 - G.team;
  const showActive = G.phase === 'aim' || G.phase === 'swing' || G.phase === 'roll';
  pendingShadows.length = 0;
  const pActive = poseFor(showActive);
  const hand = figure(THROW_X, 0, G.yaw, pActive, TEAM[thrower], dynamicAdd);
  figure(11.2, waiter === 0 ? 2.7 : -2.7, Math.PI + (waiter === 0 ? .25 : -.25), poseFor(false), TEAM[waiter], dynamicAdd);
  if (G.phase === 'aim' && G.left[G.team] > 0) {
    sphere(hand[0], hand[1], hand[2] - .04, BALL_R, TEAM[G.team].ball, 'gloss');
    pendingShadows.push(hand, BALL_R, hand, BALL_R);
  }
  for (const b of allBalls()) {
    sphere(b.x, b.y, b.z, b.r, b.team < 0 ? JACK_COLOR : TEAM[b.team].ball, 'gloss');
    castShadow(b.x, b.y, b.z - b.r, b.r * .96, 1, 0);
    if (b.z < b.r + .1) castShadow(b.x, b.y, 0, b.r * .72, 2, 0);
  }
  const windT = STILL ? 0 : Math.floor(G.time * WIND_FPS) / WIND_FPS;
  drawLeaves(windT);
  drawTufts(windT);
  flushShadows();
  // shadows only touch pixels still at ground depth, so balls and figures stay clean
  applyShadows(bakedZ);
  shadeEdges();
  if (G.phase === 'aim') drawAim();
  drawResult();

}


  bake();
  newFrame();
  let aim = 0, playerPlan = null;
  return {
    width: W, height: H,
    advance(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 10) throw new RangeError('advance must be between 0 and 10 seconds');
      const steps = Math.ceil(seconds * 60);
      for (let i = 0; i < steps; i++) {
        const dt = seconds / steps;
        if (G.phase === 'aim' && G.team === 0) {
          aim += dt;
          const plan = playerPlan || (playerPlan = planAI());
          G.yaw = plan.yaw;
          G.power = plan.power * ease(clamp(aim / .65, 0, 1));
          if (aim >= .95) { release(); aim = 0; playerPlan = null; }
        } else { aim = 0; playerPlan = null; }
        if (G.phase === 'frame-end' && G.timer > 1) newFrame();
        if (G.phase === 'over' && G.timer > 1) resetMatch();
        update(dt);
      }
    },
    render() { draw(); return pix.slice(); },
  };
}
