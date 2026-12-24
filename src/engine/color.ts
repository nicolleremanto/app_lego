import { colors } from './catalog';

const lin = new Float32Array(256).map((_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

export function lab(r: number, g: number, b: number): [number, number, number] {
  const R = lin[r | 0], G = lin[g | 0], B = lin[b | 0];
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export const hexLab = (hex: string) => {
  const n = parseInt(hex, 16);
  return lab(n >> 16, (n >> 8) & 255, n & 255);
};

/** Palettes hold Rebrickable colour ids. Real colours only, no neon or pink roofs. */
export const PALETTE = {
  roof: [15, 71, 72, 0, 19, 28, 84, 70, 308, 484, 320, 4, 378, 2, 379, 73, 1, 212, 322],
  wall: [15, 19, 71, 28, 84, 378],
  ground: [19, 28, 84, 71, 70], // no dark grey: that is the roads
  grass: [2, 10, 326],
  water: [272, 1, 321, 322, 73, 3, 378],
  road: [72],
  foliage: [2, 10],
  trunk: [70],
  window: [41],
} as const;

const labs = new Map<number, [number, number, number]>();
const labOf = (id: number) => {
  let l = labs.get(id);
  if (!l) labs.set(id, (l = hexLab(colors[id].rgb)));
  return l;
};

export const hue = (id: number): string =>
  [15, 71, 72, 0].includes(id) ? 'grey' : [379, 73, 1, 212, 322].includes(id) ? 'blue' : [378, 2].includes(id) ? 'green'
    : [70, 308, 484, 320, 4].includes(id) ? 'red' : 'tan';

const NEUTRAL = new Set([15, 71, 72, 0]);

/** Nearest LEGO colour. Satellite pictures are washed out, so their chroma is boosted first. */
export function nearest(l: ArrayLike<number>, palette: readonly number[], chroma = 1.3, wl = 0.7): number {
  // A slight tint is haze or white balance, not paint. A clear one must not end up grey.
  const c0 = Math.hypot(l[1], l[2]), grey = palette.filter((c) => NEUTRAL.has(c)), hued = palette.filter((c) => !NEUTRAL.has(c));
  if (c0 < 6 && grey.length) palette = grey;
  else if (c0 > 8.5 && hued.length) palette = hued;
  let best = palette[0], bd = Infinity;
  for (const id of palette) {
    const c = labOf(id);
    const d = ((l[0] - c[0]) * wl) ** 2 + (l[1] * chroma - c[1]) ** 2 + (l[2] * chroma - c[2]) ** 2;
    if (d < bd) { bd = d; best = id; }
  }
  return best;
}
