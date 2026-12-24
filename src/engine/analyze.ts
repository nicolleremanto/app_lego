import { PALETTE, hue, lab, nearest } from './color';
import { Building, Cls, Scene } from './scene';

/**
 * Picture + network output -> one class, colour and height per stud.
 * rgba: S*S*4. prob: 3*S*S (building, road, water). n: studs per side.
 */
export function analyze(rgba: ArrayLike<number>, prob: ArrayLike<number>, S: number, n: number): Scene {
  const P = S * S;
  const L = new Float32Array(P), A = new Float32Array(P), B = new Float32Array(P);
  for (let i = 0; i < P; i++) {
    const [l, a, b] = lab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    L[i] = l; A[i] = a; B[i] = b;
  }
  const rough = localStd(L, S, 4);
  const sorted = Float32Array.from(L).sort();
  const q = (p: number) => sorted[Math.min(P - 1, (p * P) | 0)];
  const med = q(0.5), lo = q(0.02), hi = Math.max(q(0.98), lo + 20);
  const dark = Math.min(32, lo + (med - lo) * 0.45);

  // --- pixel classes
  const isB = (i: number) => prob[i] > 0.5;
  const shadow = new Uint8Array(P), veg = new Uint8Array(P), pool = new Uint8Array(P);
  const wet = waterMask(prob, L, A, B, S);
  const blank = q(0.98) - q(0.02) < 4; // a plain colour is not a landscape
  const isW = (i: number) => wet[i] === 1 && !blank;
  const basin = new Uint8Array(P);
  for (let i = 0; i < P; i++) {
    // The network takes some swimming pools for buildings, but turquoise roofs measure -13 to -16 here, pools -22.
    if (blank) break;
    if (A[i] < -11 && B[i] < -6 && L[i] > 45) basin[i] = 1;
    if (isB(i)) continue;
    const road = prob[P + i] > 0.5;
    // Trees in the shade turn blue-green: same lack of red, less yellow.
    if (A[i] < -4 && (B[i] > 3 || (A[i] < -5.5 && B[i] > -12 && L[i] < 45 && rough[i] > 2.5)) && !isW(i)) veg[i] = 1;
    else if (!isW(i) && L[i] < dark && Math.hypot(A[i], B[i]) < 16) shadow[i] = 1;
    if (!road && B[i] < -9 && A[i] < -5 && L[i] > 35 && prob[i] < 0.4) pool[i] = 1;
  }
  keepLarge(pool, S, P * 0.00015);
  for (const px of components(basin, S)) {
    const vivid = px.filter((i) => A[i] < -17).length;
    if (px.length < P * 0.00025 || px.length > P * 0.008 || vivid < px.length * 0.5) for (const i of px) basin[i] = 0;
  }

  // --- buildings
  const label = split(prob, S);
  const count = label.count;
  const sun = sunDirection(isB, shadow, S);
  const heights = shadowHeights(label.id, count, shadow, S, sun);
  // The sunny side of a roof tells its colour, the shaded side does not.
  const paint = (i: number) => (0.1 + L[i] / 100) * (1 + Math.hypot(A[i], B[i]) / 8);
  const area = new Float32Array(count), light = new Float32Array(count), sum = new Float32Array(count * 3), inner = new Float32Array(count);
  for (let i = 0; i < P; i++) {
    const k = label.id[i];
    if (k < 0) continue;
    area[k]++;
    const p = paint(i);
    light[k] += p;
    sum[k * 3] += L[i] * p; sum[k * 3 + 1] += A[i] * p; sum[k * 3 + 2] += B[i] * p;
    inner[k] = Math.max(inner[k], label.dist[i]);
  }
  const known = Array.from(heights).filter((h) => h > 0).sort((a, b) => a - b);
  const typical = known.length > 4 ? known[known.length >> 1] : 0;
  const cell = S / n;
  const stretch = (l: number) => 8 + ((l - lo) / (hi - lo)) * 87;
  const buildings: Building[] = [];
  let weight = 0, volume = 0;
  for (let k = 0; k < count; k++) {
    const side = Math.sqrt(area[k]);
    // Without a visible shadow: the usual height around, bounded by the size of the footprint.
    let h = heights[k] || (typical ? Math.min(typical, side) : side * 0.35);
    h = Math.min(h, side * 1.1, typical ? typical * 2 : Infinity) / cell;
    weight += side; volume += side * h;
    const c = [stretch(sum[k * 3] / light[k]) + 4, sum[k * 3 + 1] / light[k], sum[k * 3 + 2] / light[k]];
    const roof = roofColor(c);
    buildings.push({
      roof, wall: wallFor(roof, k), height: h,
      pitched: c[1] > 6 && c[2] > 6 && inner[k] / cell < 5,
    });
  }

  // On a wide view a house is less than one brick tall at true scale. Like a relief map, exaggerate the
  // heights so that the average building stands out, whatever the zoom level.
  const boost = volume ? Math.min(4, Math.max(1, (n * 0.036 * weight) / volume)) : 1;
  for (const b of buildings) b.height *= boost;

  // --- one vote per stud
  const N = n * n;
  const cls = new Uint8Array(N), color = new Int16Array(N), inst = new Int16Array(N).fill(-1), mean = new Float32Array(N * 3), top = new Float32Array(N * 3);
  const unsure: number[] = [];
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    const c = cy * n + cx;
    const x0 = Math.floor(cx * cell), x1 = Math.max(x0 + 1, Math.floor((cx + 1) * cell));
    const y0 = Math.floor(cy * cell), y1 = Math.max(y0 + 1, Math.floor((cy + 1) * cell));
    const tot = (x1 - x0) * (y1 - y0);
    let swim = 0, b = 0, road = 0, w = 0, t = 0, g = 0, sh = 0, o = 0;
    let sun = 0;
    const s = [0, 0, 0], all = [0, 0, 0], r = [0, 0, 0];
    const votes = new Map<number, number>();
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * S + x;
      all[0] += L[i]; all[1] += A[i]; all[2] += B[i];
      const k = label.id[i];
      if (basin[i]) { swim++; w++; s[0] += L[i]; s[1] += A[i]; s[2] += B[i]; continue; }
      if (k >= 0) {
        const p = paint(i);
        sun += p; r[0] += L[i] * p; r[1] += A[i] * p; r[2] += B[i] * p;
        b++; votes.set(k, (votes.get(k) ?? 0) + 1); continue; }
      if (prob[P + i] > 0.5) road++;
      if (pool[i] || isW(i)) w++;
      else if (veg[i]) { if ((L[i] < 50 && rough[i] > 3) || rough[i] > 7) t++; else g++; } // lawns are smooth, canopies are not
      else if (shadow[i]) { sh++; continue; }
      else o++;
      s[0] += L[i]; s[1] += A[i]; s[2] += B[i];
    }
    const lit = tot - b - sh;
    const m = lit > 0 ? s.map((v) => v / lit) : all.map((v) => v / tot);
    mean.set(all.map((v) => v / tot), c * 3);
    if (b) top.set(r.map((v) => v / sun), c * 3);
    if (swim >= tot * 0.25) cls[c] = Cls.Water;
    else if (b >= tot * 0.5) {
      cls[c] = Cls.Building;
      inst[c] = [...votes].sort((p, r) => r[1] - p[1])[0][0];
    } else if (w >= tot * 0.45) cls[c] = Cls.Water;
    else if (road >= tot * 0.4) cls[c] = Cls.Road;
    else if (t + g > o && t + g > 0) cls[c] = t >= g ? Cls.Tree : Cls.Grass;
    else if (lit < tot * 0.15) unsure.push(c);
    else cls[c] = Cls.Ground;
    color[c] = surfaceColor(cls[c], [stretch(m[0]), m[1], m[2]]);
  }
  // A building of one stud is a speck, not a house.
  const studs = new Uint32Array(count);
  for (const k of inst) if (k >= 0) studs[k]++;
  for (let c = 0; c < N; c++) if (inst[c] >= 0 && studs[inst[c]] < 2) { inst[c] = -1; cls[c] = Cls.Ground; unsure.push(c); }
  // Studs fully in the shade take the class of their surroundings.
  roofs(cls, color, inst, top, buildings, n, stretch);
  const skip = new Set(unsure);
  for (const c of unsure) {
    const x = c % n, y = (c / n) | 0, near: number[] = [];
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const X = x + dx, Y = y + dy, d = Y * n + X;
      if (X < 0 || Y < 0 || X >= n || Y >= n || skip.has(d) || cls[d] === Cls.Building || cls[d] === Cls.Water) continue;
      near.push(d);
    }
    const best = near.sort((p, r) => gap(p, c, n) - gap(r, c, n))[0];
    cls[c] = best === undefined ? Cls.Ground : cls[best] === Cls.Tree ? Cls.Grass : cls[best];
    color[c] = best === undefined ? 71 : cls[best] === Cls.Tree ? 2 : color[best];
  }
  smooth(cls, color, n);
  return { n, cls, color, inst, buildings, lab: mean, shadow: sun };
}

/** Studs of a roof that are really painted in another hue keep it; mere shades of grey do not. */
function roofs(cls: Uint8Array, color: Int16Array, inst: Int16Array, mean: Float32Array, buildings: Building[], n: number, stretch: (l: number) => number) {
  const raw = new Int16Array(n * n).fill(-1), tally = buildings.map(() => new Map<number, number>());
  for (let i = 0; i < n * n; i++) {
    if (cls[i] !== Cls.Building) continue;
    raw[i] = roofColor([stretch(mean[i * 3]) + 4, mean[i * 3 + 1], mean[i * 3 + 2]]);
    const t = tally[inst[i]];
    t.set(raw[i], (t.get(raw[i]) ?? 0) + 1);
  }
  tally.forEach((t, k) => {
    // The most frequent hue wins, then the shade of the average within that hue.
    const byHue = new Map<string, number>();
    for (const [c, m] of t) byHue.set(hue(c), (byHue.get(hue(c)) ?? 0) + m);
    const top = [...byHue].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (top === undefined || hue(buildings[k].roof) === top) return;
    buildings[k].roof = [...t].filter(([c]) => hue(c) === top).sort((a, b) => b[1] - a[1])[0][0];
    buildings[k].wall = wallFor(buildings[k].roof, k);
  });
  for (let i = 0; i < n * n; i++) if (raw[i] >= 0) {
    const main = buildings[inst[i]].roof;
    color[i] = hue(raw[i]) === hue(main) ? main : raw[i];
  }
  // Majority of the neighbourhood, inside each building, so that a different hue forms a patch or disappears.
  for (let pass = 0; pass < 3; pass++) {
    const old = color.slice();
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, h = new Map<number, number>();
      if (raw[i] < 0) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, j = Y * n + X;
        if (X >= 0 && Y >= 0 && X < n && Y < n && inst[j] === inst[i]) h.set(old[j], (h.get(old[j]) ?? 0) + 1);
      }
      const [c, m] = [...h].sort((a, b) => b[1] - a[1])[0];
      if (m > (h.get(old[i]) ?? 0) && (h.get(old[i]) ?? 0) < 4) color[i] = c;
    }
  }
}

const gap = (a: number, b: number, n: number) => Math.hypot((a % n) - (b % n), ((a / n) | 0) - ((b / n) | 0));

export function wallFor(roof: number, seed: number): number {
  // A satellite never sees the walls: a plausible facade colour, always different from the roof.
  const p = PALETTE.wall.filter((c) => c !== roof);
  const warm = [70, 320, 484, 84, 4, 308].includes(roof) ? p.filter((c) => c !== 71 && c !== 378) : p.slice(0, 3);
  return warm[(seed * 7) % warm.length];
}

export function roofColor(c: ArrayLike<number>): number {
  // A dark roof under a blue sky looks slightly blue: it is slate or asphalt.
  if (c[2] < 0 && c[0] < 55 && Math.hypot(c[1], c[2]) < 14) return nearest([c[0], 0, 0], PALETTE.roof);
  // Purplish means a dark red roof in haze, never blue.
  if (c[1] > 6 && c[2] < c[1] * 0.6 && c[2] > -c[1]) return nearest(c, [320, 70, 4], 1.5);
  return nearest(c, PALETTE.roof, 1.5);
}

export function surfaceColor(cls: Cls, c: ArrayLike<number>): number {
  switch (cls) {
    case Cls.Water: return nearest(c, PALETTE.water, 1.6, 0.8);
    case Cls.Road: return 72;
    case Cls.Tree: return 2;
    case Cls.Grass: return nearest(c, PALETTE.grass, 1.8, 1);
    default: return nearest(c, PALETTE.ground);
  }
}

/** Isolated ground colours become noise in bricks: take the majority of the 8 neighbours. */
function smooth(cls: Uint8Array, color: Int16Array, n: number) {
  for (let pass = 0; pass < 2; pass++) {
    const c0 = cls.slice(), k0 = color.slice();
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x;
      if (c0[i] === Cls.Building) continue;
      let same = 0;
      const h = new Map<number, number>();
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= n || Y >= n) continue;
        const j = Y * n + X;
        if (c0[j] === Cls.Building) continue;
        const key = c0[j] * 10000 + k0[j];
        if (c0[j] === c0[i] && k0[j] === k0[i]) same++;
        h.set(key, (h.get(key) ?? 0) + 1);
      }
      if (same > 1 || !h.size) continue;
      const [key, m] = [...h].sort((a, b) => b[1] - a[1])[0];
      if (m >= 4) { cls[i] = (key / 10000) | 0; color[i] = key % 10000; }
    }
  }
}

function localStd(v: Float32Array, S: number, r: number): Float32Array {
  const W = S + 1, a = new Float64Array(W * W), b = new Float64Array(W * W), out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    let s = 0, t = 0;
    for (let x = 0; x < S; x++) {
      const q = v[y * S + x];
      s += q; t += q * q;
      a[(y + 1) * W + x + 1] = a[y * W + x + 1] + s;
      b[(y + 1) * W + x + 1] = b[y * W + x + 1] + t;
    }
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(S, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(S, y + r + 1);
    const m = (x1 - x0) * (y1 - y0);
    const box = (t: Float64Array) => t[y1 * W + x1] - t[y0 * W + x1] - t[y1 * W + x0] + t[y0 * W + x0];
    out[y * S + x] = Math.sqrt(Math.max(0, box(b) / m - (box(a) / m) ** 2));
  }
  return out;
}

/**
 * The network finds the sheets of water but was taught with coarse maps: it spills over quays and ships, and
 * hesitates on dark ponds. (Dark ponds it does not see at all look exactly like shaded streets: they are left
 * to the brush.) Its answer is refined with the picture, by whole areas: waves, glints and deeper water
 * change the lightness of single pixels, not the colour of an area.
 */
function waterMask(prob: ArrayLike<number>, L: Float32Array, A: Float32Array, B: Float32Array, S: number): Uint8Array {
  const P = S * S, out = new Uint8Array(P), sure = new Uint8Array(P), maybe = new Uint8Array(P), solid = new Uint8Array(P);
  const l = blur(L, S, 4), a = blur(A, S, 4), b = blur(B, S, 4), rough = localStd(L, S, 4);
  const empty = (i: number) => l[i] < 1.5; // no picture there
  for (let i = 0; i < P; i++) {
    if (prob[i] > 0.5 || empty(i)) continue;
    const w = prob[2 * P + i], road = prob[P + i] > 0.4;
    if (w > 0.5) sure[i] = 1;
    // Rippled dark ponds measure 3.5 to 5.5 in roughness and 0.1 to 0.4 in water; tree tops are rougher, at 0.
    else if (!road && a[i] < 0 && ((w > 0.08 && rough[i] < 2 && l[i] < 45 && b[i] < 2)
      || (w > 0.02 && rough[i] < 6 && l[i] < 28 && b[i] < -3))) maybe[i] = 1;
  }
  for (const px of components(sure, S)) {
    if (px.length < P * 0.003) continue;
    // The reference is the calmest part of the sheet.
    const calm = px.slice().sort((i, j) => rough[i] - rough[j]).slice(0, Math.ceil(px.length * 0.5));
    const middle = (v: Float32Array) => calm.map((i) => v[i]).sort((x, y) => x - y)[calm.length >> 1];
    const ml = middle(l), ma = middle(a), mb = middle(b);
    const wave = Math.max(7, 2.5 * middle(rough));
    for (const i of px) {
      out[i] = 1;
      // Solid ground is clearly lighter than the water, or of another colour. Darker of the same hue is deeper water.
      if (l[i] - ml > wave || Math.hypot(a[i] - ma, b[i] - mb) > 11) solid[i] = 1;
    }
  }
  const ground = majority(solid, S, 3);
  keepLarge(ground, S, P * 0.0025);
  for (let i = 0; i < P; i++) if (ground[i]) out[i] = 0;
  // Close the pinholes left by glints: a pixel is in if most of its surroundings are.
  const filled = majority(maybe, S, 5);
  for (const px of components(filled, S)) {
    let w = 0, edge = 0, roof = 0;
    for (const i of px) {
      w += prob[2 * P + i];
      // What lies 24 pixels away, just outside: a dark area along a building is its shadow.
      for (const j of [i % S >= 24 ? i - 24 : -1, i % S < S - 24 ? i + 24 : -1, i - 24 * S, i + 24 * S])
        if (j >= 0 && j < P && !filled[j]) { edge++; if (prob[j] > 0.5) roof++; }
    }
    if (roof < edge * 0.12 && px.length > P * 0.008 && w > px.length * 0.06)
      for (const i of px) if (prob[i] <= 0.5) out[i] = 1;
  }
  // A dark hole enclosed by water is water.
  for (const px of components(out.map((v) => 1 - v), S)) {
    if (px.length > P * 0.05 || px.some((i) => i % S === 0 || i % S === S - 1 || i < S || i >= P - S)) continue;
    if (px.reduce((t, i) => t + l[i], 0) < 22 * px.length) for (const i of px) if (prob[i] <= 0.5) out[i] = 1;
  }
  return out;
}

function blur(v: Float32Array, S: number, r: number): Float32Array {
  const W = S + 1, sum = new Float64Array(W * W), out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++)
    sum[(y + 1) * W + x + 1] = v[y * S + x] + sum[y * W + x + 1] + sum[(y + 1) * W + x] - sum[y * W + x];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(S, x + r + 1), y1 = Math.min(S, y + r + 1);
    out[y * S + x] = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
  }
  return out;
}

function majority(mask: Uint8Array, S: number, r: number): Uint8Array {
  const W = S + 1, sum = new Int32Array(W * W), out = new Uint8Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++)
    sum[(y + 1) * W + x + 1] = mask[y * S + x] + sum[y * W + x + 1] + sum[(y + 1) * W + x] - sum[y * W + x];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(S, x + r + 1), y1 = Math.min(S, y + r + 1);
    const m = sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0];
    if (m * 2 > (x1 - x0) * (y1 - y0)) out[y * S + x] = 1;
  }
  return out;
}

function keepLarge(mask: Uint8Array, S: number, min: number, max = Infinity) {
  for (const px of components(mask, S)) if (px.length < min || px.length > max) for (const p of px) mask[p] = 0;
}

function* components(mask: Uint8Array, S: number): Generator<number[]> {
  const seen = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    const px = [i];
    seen[i] = 1;
    for (let h = 0; h < px.length; h++) {
      const p = px[h], x = p % S;
      for (const j of [x ? p - 1 : -1, x < S - 1 ? p + 1 : -1, p - S, p + S])
        if (j >= 0 && j < mask.length && mask[j] && !seen[j]) { seen[j] = 1; px.push(j); }
    }
    yield px;
  }
}

/** Split the building mask into buildings: watershed on the distance to the edge. */
export function split(prob: ArrayLike<number>, S: number) {
  const P = S * S, dist = new Float32Array(P);
  const on = (i: number) => prob[i] > 0.5;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    if (!on(i)) continue;
    const at = (X: number, Y: number) => (X < 0 || Y < 0 || X >= S ? 1e3 : dist[Y * S + X]);
    dist[i] = Math.min(at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414);
  }
  for (let y = S - 1; y >= 0; y--) for (let x = S - 1; x >= 0; x--) {
    const i = y * S + x;
    if (!on(i)) continue;
    const at = (X: number, Y: number) => (X < 0 || Y >= S || X >= S ? 1e3 : dist[Y * S + X]);
    dist[i] = Math.min(dist[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414);
  }
  const order: number[] = [];
  for (let i = 0; i < P; i++) if (dist[i] > 0) order.push(i);
  order.sort((a, b) => dist[b] - dist[a]);
  const parent = new Int32Array(P).fill(-1), peak = new Float32Array(P);
  const find = (i: number) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  for (const i of order) {
    parent[i] = i; peak[i] = dist[i];
    const x = i % S;
    let root = -1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = i + dy * S + dx, X = x + dx;
      if (X < 0 || X >= S || j < 0 || j >= P || j === i || parent[j] < 0) continue;
      const r = find(j);
      if (root < 0) { root = r; parent[i] = r; continue; }
      if (r === root) continue;
      const [big, small] = peak[r] > peak[root] ? [r, root] : [root, r];
      // Merge unless both sides are clearly wider than the neck between them.
      if (peak[small] - dist[i] < Math.max(2, peak[small] * 0.3)) { parent[small] = big; root = big; }
    }
  }
  const id = new Int32Array(P).fill(-1), size = new Map<number, number>(), num = new Map<number, number>();
  for (const i of order) size.set(find(i), (size.get(find(i)) ?? 0) + 1);
  for (const i of order) {
    const r = find(i);
    if (size.get(r)! < 12) continue;
    if (!num.has(r)) num.set(r, num.size);
    id[i] = num.get(r)!;
  }
  return { id, dist, count: num.size };
}

const DIRS = 24;

/** Shadows lie on one side of every building: find that side. */
function sunDirection(isB: (i: number) => boolean, shadow: Uint8Array, S: number): number | null {
  const score = new Float32Array(DIRS);
  let edges = 0;
  for (let y = 2; y < S - 2; y += 2) for (let x = 2; x < S - 2; x += 2) {
    const i = y * S + x;
    if (!isB(i) || (isB(i - 2) && isB(i + 2) && isB(i - 2 * S) && isB(i + 2 * S))) continue;
    edges++;
    for (let d = 0; d < DIRS; d++) {
      const a = (d / DIRS) * 2 * Math.PI;
      for (const r of [3, 5, 7]) {
        const X = Math.round(x + Math.cos(a) * r), Y = Math.round(y + Math.sin(a) * r);
        if (X < 0 || Y < 0 || X >= S || Y >= S) continue;
        if (shadow[Y * S + X]) score[d]++;
      }
    }
  }
  if (edges < 20) return null;
  let sx = 0, sy = 0, tot = 0;
  for (let d = 0; d < DIRS; d++) {
    const a = (d / DIRS) * 2 * Math.PI;
    sx += Math.cos(a) * score[d]; sy += Math.sin(a) * score[d]; tot += score[d];
  }
  return tot / DIRS / edges < 0.03 || Math.hypot(sx, sy) / tot < 0.05 ? null : Math.atan2(sy, sx);
}

/** Length of the shadow behind each building, in pixels. With the sun at 45 degrees it equals the height. */
function shadowHeights(id: Int32Array, count: number, shadow: Uint8Array, S: number, dir: number | null): Float32Array {
  const out = new Float32Array(count);
  if (dir === null) return out;
  const dx = Math.cos(dir), dy = Math.sin(dir), runs: number[][] = Array.from({ length: count }, () => []);
  const edges = new Int32Array(count);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = id[y * S + x];
    if (k < 0) continue;
    const ox = Math.round(x + dx * 1.5), oy = Math.round(y + dy * 1.5);
    if (ox < 0 || oy < 0 || ox >= S || oy >= S || id[oy * S + ox] >= 0) continue;
    edges[k]++;
    let len = 0, miss = 0;
    for (let r = 1; r < S / 4; r++) {
      const X = Math.round(x + dx * r), Y = Math.round(y + dy * r);
      if (X < 0 || Y < 0 || X >= S || Y >= S || id[Y * S + X] >= 0) break;
      if (shadow[Y * S + X]) { len = r; miss = 0; } else if (++miss > 3) break;
    }
    if (len > 1) runs[k].push(len);
  }
  for (let k = 0; k < count; k++) {
    if (runs[k].length < Math.max(3, edges[k] * 0.25)) continue;
    runs[k].sort((a, b) => a - b);
    out[k] = runs[k][(runs[k].length * 0.6) | 0];
  }
  return out;
}
