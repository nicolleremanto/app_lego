import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { BOARDS, build, check, DEFAULTS, floating } from '../src/engine/build';
import { colors, partById, parts } from '../src/engine/catalog';
import { PALETTE } from '../src/engine/color';
import { partsList, toBrickLink, toCsv, toLDraw } from '../src/engine/export';
import { Cls, Scene } from '../src/engine/scene';

const S = 512;
/** Synthetic view: grass, a road, a pond, and three roofs with shadows going down-right. */
function picture() {
  const rgba = new Uint8ClampedArray(S * S * 4), prob = new Float32Array(S * S * 3);
  const fill = (x0: number, y0: number, x1: number, y1: number, c: number[], ch = -1) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      rgba.set([...c, 255], (y * S + x) * 4);
      if (ch >= 0) prob[ch * S * S + y * S + x] = 0.95;
    }
  };
  fill(0, 0, S, S, [110, 135, 80]);
  fill(0, 240, S, 272, [120, 120, 122], 1);
  fill(360, 330, 500, 500, [40, 80, 110], 2);
  const roofs = [[40, 40, 120, 110, 30, [190, 90, 60]], [200, 40, 330, 180, 60, [215, 215, 215]], [60, 330, 200, 440, 15, [120, 120, 125]]] as const;
  for (const [x0, y0, x1, y1, h] of roofs) for (let k = 1; k <= h; k++) fill(x0 + k, y0 + k, x1 + k, y1 + k, [22, 24, 26]);
  for (const [x0, y0, x1, y1, , c] of roofs) fill(x0, y0, x1, y1, [...c], 0);
  return { rgba, prob };
}
const { rgba, prob } = picture();

describe('analysis', () => {
  const s = analyze(rgba, prob, S, 64);
  const cls = (px: number, py: number) => s.cls[Math.floor(py / 8) * 64 + Math.floor(px / 8)];
  it('classifies the obvious', () => {
    expect(cls(80, 80)).toBe(Cls.Building);
    expect(cls(400, 256)).toBe(Cls.Road);
    expect(cls(430, 420)).toBe(Cls.Water);
    expect(cls(450, 60)).toBe(Cls.Grass);
  });
  it('finds three buildings and the side of the shadows', () => {
    expect(s.buildings.length).toBe(3);
    expect(s.shadow! / Math.PI).toBeCloseTo(0.25, 1);
  });
  it('ranks heights by shadow length', () => {
    // Shadows of 15, 30 and 60 px: only the ratios are kept, the overall scale is exaggerated.
    const h = (px: number, py: number) => s.buildings[s.inst[Math.floor(py / 8) * 64 + Math.floor(px / 8)]].height;
    expect(h(80, 80) / h(120, 380)).toBeCloseTo(2, 0);
    expect(h(260, 100) / h(80, 80)).toBeCloseTo(2, 0);
  });
});

describe('water', () => {
  const view = (draw: (x: number, y: number) => [number[], number]) => {
    const px = new Uint8ClampedArray(S * S * 4), pr = new Float32Array(S * S * 3);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const [c, w] = draw(x, y), i = y * S + x;
      px.set([...c, 255], i * 4); pr[2 * S * S + i] = w;
    }
    return analyze(px, pr, S, 64);
  };
  it('does not swallow a quay', () => {
    const s = view((x, y) => (y < 160 ? [(x >> 3) + (y >> 3) & 1 ? [190, 180, 170] : [120, 90, 80], 0.8] : [[60, 80, 85], 0.95]));
    expect(s.cls[10 * 64 + 30]).not.toBe(Cls.Water);
    expect(s.cls[50 * 64 + 30]).toBe(Cls.Water);
  });
  it('grows no tree on a rough green sea with a darker patch', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const s = view((x, y) => {
      const k = (x > 200 && x < 320 ? 0.7 : 1) * (0.6 + 0.8 * rnd());
      return [[40 * k, 90 * k, 80 * k], 0.95];
    });
    expect(s.cls.every((c) => c === Cls.Water)).toBe(true);
  });
  it('keeps a dark smooth pond the network doubts about', () => {
    const s = view((x, y) => (x > 250 && y > 250 ? [[25, 48, 56], 0.17] : [[150, 140, 120], 0]));
    expect(s.cls[50 * 64 + 50]).toBe(Cls.Water);
  });
  it('sees nothing in a plain picture', () => {
    const s = view(() => [[255, 255, 255], 1]);
    expect(s.cls.every((c) => c === Cls.Ground)).toBe(true);
  });
});

describe('model', () => {
  for (const n of BOARDS) it(`is buildable at ${n} studs`, () => {
    const r = check(build(analyze(rgba, prob, S, n)), n);
    expect(r).toMatchObject({ collisions: 0, floating: 0, outside: 0, unknownPairs: 0 });
    expect(r.pieces).toBeGreaterThan(100);
  });
  it('stays buildable on random scenes', () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    for (let t = 0; t < 40; t++) {
      const n = 32, N = n * n;
      const s: Scene = { n, cls: new Uint8Array(N), color: new Int16Array(N).fill(2), inst: new Int16Array(N).fill(-1), buildings: [], lab: new Float32Array(N * 3), shadow: null };
      for (let i = 0; i < N; i++) { s.cls[i] = Math.floor(rnd() * 5); if (s.cls[i] === Cls.Road) s.color[i] = 72; if (s.cls[i] === Cls.Water) s.color[i] = 321; }
      for (let k = 0; k < 14; k++) {
        s.buildings.push({ roof: PALETTE.roof[k], wall: 15, height: rnd() * 12, pitched: rnd() < 0.5 });
        const x0 = rnd() * 28 | 0, y0 = rnd() * 28 | 0, w = 1 + rnd() * 14, d = 1 + rnd() * 14;
        for (let y = y0; y < Math.min(n, y0 + d); y++) for (let x = x0; x < Math.min(n, x0 + w); x++) if (rnd() < 0.9) { s.cls[y * n + x] = Cls.Building; s.inst[y * n + x] = k; s.color[y * n + x] = rnd() < 0.2 ? 73 : PALETTE.roof[k]; }
      }
      expect(check(build(s, { ...DEFAULTS, relief: 0.5 + rnd() * 2 }), n)).toMatchObject({ collisions: 0, floating: 0, outside: 0, unknownPairs: 0 });
    }
  });
  it('props up a piece that would only hang from above', () => {
    const p = partById.get('3024')!, q = partById.get('3023')!, one = { color: 2, d: 1, h: 1 };
    const hanging = { ...one, part: p, x: 1, y: 0, w: 1, z: 1 };
    const l = floating([{ ...one, part: p, x: 0, y: 0, w: 1, z: 0 }, { ...one, part: p, x: 0, y: 0, w: 1, z: 1 }, { ...one, part: q, x: 0, y: 0, w: 2, z: 2 }, hanging], 32);
    expect(l).toEqual([hanging]);
  });
  it('detects a floating piece', () => {
    const p = partById.get('3024')!;
    expect(floating([{ part: p, color: 2, x: 0, y: 0, w: 1, d: 1, z: 5, h: 1 }], 32).length).toBe(1);
  });
});

describe('catalogue', () => {
  it('has a 1x1 of the right kind for every palette colour', () => {
    const has = (id: string, c: number) => !!partById.get(id)!.colors[c];
    for (const c of [...PALETTE.roof, ...PALETTE.ground, ...PALETTE.grass]) expect(has('3024', c), `plate ${colors[c].name}`).toBe(true);
    for (const c of [...PALETTE.water, ...PALETTE.road]) expect(has('3070b', c), `tile ${colors[c].name}`).toBe(true);
    for (const c of [...PALETTE.wall, ...PALETTE.window]) expect(has('3005', c), `brick ${colors[c].name}`).toBe(true);
    for (const c of [...PALETTE.foliage, ...PALETTE.trunk]) for (const id of ['3941', '3062b']) expect(has(id, c)).toBe(true);
    for (const c of PALETTE.foliage) for (const id of ['3942c', '59900']) expect(has(id, c)).toBe(true);
  });
  it('matches well-known LEGO references', () => {
    expect(partById.get('3001')!.name).toBe('Brick 2 x 4');
    expect(colors[15]).toMatchObject({ name: 'White', bricklink: 1, lego: 1 });
    expect(colors[71].bricklink).toBe(86);
    expect(partById.get('3070b')!.bricklink).toBe('3070');
    expect(partById.get('59900')!.bricklink).toBe('4589b');
    expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
  });
});

describe('exports', () => {
  const bricks = build(analyze(rgba, prob, S, 48)), lines = partsList(bricks);
  it('count every piece once', () => {
    expect(lines.reduce((a, l) => a + l.qty, 0)).toBe(bricks.length);
    const xml = [...toBrickLink(lines).matchAll(/<MINQTY>(\d+)/g)].reduce((a, m) => a + +m[1], 0);
    expect(xml).toBe(bricks.length);
    expect(toLDraw(bricks, 48).split('\r\n').filter((l) => l.startsWith('1 ')).length).toBe(bricks.length);
    expect(toCsv(lines).trim().split('\r\n').length).toBe(lines.length + 1);
  });
  it('give every line an element ID', () => { for (const l of lines) expect(l.element).toBeGreaterThan(0); });
});
