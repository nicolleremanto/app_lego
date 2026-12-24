import raw from './catalog.json';

export type Kind = 'baseplate' | 'brick' | 'plate' | 'tile' | 'round' | 'cone';
export interface Color {
  id: number; name: string; rgb: string; trans: boolean;
  bricklink: number; bricklinkName: string; ldraw: number; lego: number | null; legoName: string | null;
}
export interface Part {
  id: string; name: string; kind: Kind; w: number; d: number; h: number;
  bricklink: string;
  /** colour id -> [LEGO element id, last year seen in a set, quantity seen] */
  colors: Record<string, [number, number, number]>;
}

/** Heights in plates (1 plate = 3.2 mm, 1 stud = 8 mm). A baseplate is the ground: height 0. */
const HEIGHT: Record<string, number> = { baseplate: 0, brick: 3, plate: 1, tile: 1, round: 3, cone: 3 };

/** BrickLink numbers that differ from the Rebrickable ones (BrickLink dropped the "b" of the first four in 2024). */
export const BRICKLINK_ID: Record<string, string> = { '3062b': '3062', '3068b': '3068', '3069b': '3069', '3070b': '3070', '59900': '4589b' };

export const colors: Record<number, Color> = {};
for (const [id, c] of Object.entries(raw.colors)) colors[+id] = { id: +id, ...(c as Omit<Color, 'id'>) };

export const parts: Part[] = raw.parts.map((p) => ({
  ...(p as unknown as Omit<Part, 'h' | 'bricklink'>),
  h: p.id === '3942c' ? 6 : HEIGHT[p.kind],
  bricklink: BRICKLINK_ID[p.id] ?? p.id,
}));
export const partById = new Map(parts.map((p) => [p.id, p]));

export const elementId = (part: Part, color: number): number | undefined => part.colors[color]?.[0];

/** Every size of `kind` that exists in `color`, largest first, both orientations. */
const cache = new Map<string, { part: Part; w: number; d: number }[]>();
export function sizes(kind: Kind, color: number) {
  const key = kind + color;
  let r = cache.get(key);
  if (!r) {
    r = [];
    for (const part of parts) {
      if (part.kind !== kind || !part.colors[color]) continue;
      if (r.some((s) => s.w === part.w && s.d === part.d)) continue; // 3065 only when 3004 is unavailable
      r.push({ part, w: part.w, d: part.d });
      if (part.w !== part.d) r.push({ part, w: part.d, d: part.w });
    }
    r.sort((p, q) => q.w * q.d - p.w * p.d);
    cache.set(key, r);
  }
  return r;
}
