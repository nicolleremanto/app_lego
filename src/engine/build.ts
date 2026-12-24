import { Kind, Part, partById, sizes } from './catalog';
import { PALETTE } from './color';
import { Cls, Scene } from './scene';

export interface Brick {
  part: Part; color: number;
  /** min corner and footprint in studs, bottom and height in plates */
  x: number; y: number; w: number; d: number; z: number; h: number;
}
export interface BuildOptions { /** vertical exaggeration */ relief: number; trees: boolean; windows: boolean }
export const DEFAULTS: BuildOptions = { relief: 1, trees: true, windows: true };
/** Board sizes that existing baseplates can tile. */
export const BOARDS = [32, 48, 64, 96] as const;

const STUD_PER_COURSE = 9.6 / 8;

export function build(s: Scene, o: BuildOptions = DEFAULTS): Brick[] {
  const { n, cls, inst } = s, N = n * n, out: Brick[] = [];
  const base = partById.get(n === 48 || n === 96 ? '4186' : '3811')!;
  const baseColor = base.id === '4186' ? 71 : 2;
  for (let y = 0; y < n; y += base.w) for (let x = 0; x < n; x += base.w)
    out.push({ part: base, color: baseColor, x, y, w: base.w, d: base.d, z: 0, h: 0 });

  // --- ground: one layer of plates, tiles for water and roads
  const plate = new Int16Array(N).fill(-1), tile = new Int16Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (cls[i] === Cls.Building) continue;
    (cls[i] === Cls.Water || cls[i] === Cls.Road ? tile : plate)[i] = s.color[i];
  }
  cover(out, 'plate', plate, n, 0, false);
  cover(out, 'tile', tile, n, 0, false);

  // --- buildings
  const courses = s.buildings.map((b) => Math.max(2, Math.round((b.height * o.relief) / STUD_PER_COURSE)));
  const top = Math.max(0, ...courses);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= n || y >= n ? -1 : inst[y * n + x]);
  const wall = new Uint8Array(N), depth = new Uint8Array(N);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = at(x, y), i = y * n + x;
    if (k < 0) continue;
    let edge = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at(x + dx, y + dy) !== k) edge = true;
    // Walls all around, plus 2x2 pillars inside to carry the roof. The rest is hollow.
    if (edge || (x % 4 < 2 && y % 4 < 2)) wall[i] = 1;
    depth[i] = edge ? 1 : 0;
  }
  for (let r = 2; r < 8; r++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    if (inst[i] < 0 || depth[i]) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
      if (at(x + dx, y + dy) === inst[i] && depth[i + dy * n + dx] === r - 1) depth[i] = r;
  }
  for (let c = 0; c < top; c++) {
    const layer = new Int16Array(N).fill(-1);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, k = inst[i];
      if (k < 0 || !wall[i] || c >= courses[k]) continue;
      const b = s.buildings[k];
      layer[i] = b.wall;
      if (!o.windows || c === 0 || c === courses[k] - 1 || (courses[k] > 3 && c % 2 === 0)) continue;
      const open = (X: number, Y: number) => { const m = at(X, Y); return m !== k && (m < 0 || courses[m] <= c); };
      const ns = open(x, y - 1) || open(x, y + 1), ew = open(x - 1, y) || open(x + 1, y);
      if (ns !== ew && (ns ? x : y) % 4 >= 2) layer[i] = PALETTE.window[0];
    }
    cover(out, 'brick', layer, n, c * 3, c % 2 === 1, inst);
  }
  // Roofs: one layer of plates per building, then stepped hips on the pitched ones.
  for (let step = 0; step < 5; step++) {
    const byHeight = new Map<number, Int16Array>();
    for (let i = 0; i < N; i++) {
      const k = inst[i];
      if (k < 0 || (step && (!s.buildings[k].pitched || depth[i] <= step))) continue;
      let l = byHeight.get(courses[k]);
      if (!l) byHeight.set(courses[k], (l = new Int16Array(N).fill(-1)));
      l[i] = s.color[i];
    }
    for (const [c, l] of byHeight) cover(out, 'plate', l, n, c * 3 + step, step % 2 === 1, step ? inst : undefined);
  }
  prop(out, n);
  if (o.trees) plant(out, s);
  return out;
}

/** Greedy tiling: at each free stud, the largest part that exists in this colour. */
function cover(out: Brick[], kind: Kind, layer: Int16Array, n: number, z: number, turned: boolean, group?: Int16Array) {
  const done = new Uint8Array(n * n);
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    // Scan rows, then columns on the next course, so that vertical joints do not line up.
    const x = turned ? a : b, y = turned ? b : a, i = y * n + x, color = layer[i];
    if (color < 0 || done[i]) continue;
    let best: { part: Part; w: number; d: number } | undefined;
    for (const s of sizes(kind, color)) {
      if (best && s.w * s.d < best.w * best.d) break;
      if (best && !(turned ? s.d > best.d : s.w > best.w)) continue;
      if (x + s.w > n || y + s.d > n) continue;
      let ok = true;
      for (let v = 0; ok && v < s.d; v++) for (let u = 0; u < s.w; u++) {
        const j = i + v * n + u;
        if (done[j] || layer[j] !== color || (group && group[j] !== group[i])) { ok = false; break; }
      }
      if (ok) best = s;
    }
    if (!best) throw new Error(`No ${kind} 1x1 in colour ${color}`);
    for (let v = 0; v < best.d; v++) for (let u = 0; u < best.w; u++) done[i + v * n + u] = 1;
    out.push({ part: best.part, color, x, y, w: best.w, d: best.d, z, h: best.part.h });
  }
}

const hash = (x: number, y: number) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function plant(out: Brick[], s: Scene) {
  const { n, cls } = s, used = new Uint8Array(n * n);
  const free = (x: number, y: number) => x < n && y < n && cls[y * n + x] === Cls.Tree && !used[y * n + x];
  const put = (id: string, color: number, x: number, y: number, z: number) => {
    const part = partById.get(id)!;
    out.push({ part, color, x, y, w: part.w, d: part.d, z, h: part.h });
    return z + part.h;
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!free(x, y)) continue;
    const r = hash(x, y), leaf = PALETTE.foliage[hash(y + 77, x) < 0.72 ? 0 : 1];
    if (free(x + 1, y) && free(x, y + 1) && free(x + 1, y + 1) && r < 0.6) {
      let z = put('3941', 70, x, y, 1);
      if (r < 0.3) z = put('3941', leaf, x, y, z);
      put('3942c', leaf, x, y, z);
      for (const j of [0, 1, n, n + 1]) used[y * n + x + j] = 1;
    } else if (r > 0.62) {
      let z = put('3062b', 70, x, y, 1);
      if (r > 0.8) z = put('3062b', leaf, x, y, z);
      put('59900', leaf, x, y, z);
      used[y * n + x] = 1;
    }
  }
}

/** Add a pillar under every piece that rests on nothing. */
function prop(out: Brick[], n: number) {
  for (let guard = 0; guard < 20; guard++) {
    const loose = floating(out, n);
    if (!loose.length) return;
    const occ = occupancy(out, n), color = PALETTE.wall[0];
    const low = Math.min(...loose.map((b) => b.z));
    for (const b of loose) {
      if (b.z !== low) continue;
      const [w, d] = [[2, 2], [1, 2], [2, 1], [1, 1]].find(([w, d]) => w <= b.w && d <= b.d)!;
      const clear = (z: number) => {
        for (let v = 0; v < d; v++) for (let u = 0; u < w; u++) if (z < 0 || occ.has(((b.y + v) * n + b.x + u) * 1000 + z)) return false;
        return true;
      };
      // Bricks downwards, then plates for what is left above the next piece.
      for (let z = b.z; clear(z - 1);) {
        const kind = clear(z - 2) && clear(z - 3) ? 'brick' : 'plate';
        const { part } = sizes(kind, color).find((q) => q.w === w && q.d === d)!;
        z -= part.h;
        out.push({ part, color, x: b.x, y: b.y, w, d, z, h: part.h });
      }
    }
  }
}

export function occupancy(bricks: Brick[], n: number): Map<number, number> {
  const occ = new Map<number, number>();
  bricks.forEach((b, i) => {
    for (let z = b.z; z < b.z + b.h; z++) for (let v = 0; v < b.d; v++) for (let u = 0; u < b.w; u++)
      occ.set(((b.y + v) * n + b.x + u) * 1000 + z, i);
  });
  return occ;
}

/** Pieces that do not rest, stud by stud, on something that goes down to a baseplate. */
export function floating(bricks: Brick[], n: number): Brick[] {
  const occ = occupancy(bricks, n), held = new Uint8Array(bricks.length);
  const order = bricks.map((_, i) => i).sort((a, b) => bricks[a].z - bricks[b].z);
  for (const i of order) {
    const b = bricks[i];
    if (b.z === 0) { held[i] = 1; continue; }
    for (let v = 0; v < b.d && !held[i]; v++) for (let u = 0; u < b.w; u++) {
      const j = occ.get(((b.y + v) * n + b.x + u) * 1000 + b.z - 1);
      // Tiles have no studs, so nothing can be fixed on them.
      if (j !== undefined && held[j] && bricks[j].part.kind !== 'tile') { held[i] = 1; break; }
    }
  }
  return bricks.filter((_, i) => !held[i]);
}

export interface Report { pieces: number; collisions: number; floating: number; outside: number; unknownPairs: number }

/** Independent check of the finished model. All counters but `pieces` must be zero. */
export function check(bricks: Brick[], n: number): Report {
  let collisions = 0, outside = 0, unknownPairs = 0;
  const seen = new Set<number>();
  for (const b of bricks) {
    if (!b.part.colors[b.color]) unknownPairs++;
    if (b.x < 0 || b.y < 0 || b.z < 0 || b.x + b.w > n || b.y + b.d > n) outside++;
    for (let z = b.z; z < b.z + b.h; z++) for (let v = 0; v < b.d; v++) for (let u = 0; u < b.w; u++) {
      const key = ((b.y + v) * n + b.x + u) * 1000 + z;
      if (seen.has(key)) collisions++;
      seen.add(key);
    }
  }
  return { pieces: bricks.length, collisions, floating: floating(bricks, n).length, outside, unknownPairs };
}
