import { Brick } from './build';
import { colors, elementId, Part } from './catalog';

export interface Line { part: Part; color: number; qty: number; element: number }

export function partsList(bricks: Brick[]): Line[] {
  const m = new Map<string, Line>();
  for (const b of bricks) {
    const k = b.part.id + '/' + b.color, l = m.get(k);
    if (l) l.qty++;
    else m.set(k, { part: b.part, color: b.color, qty: 1, element: elementId(b.part, b.color)! });
  }
  return [...m.values()].sort((a, b) => b.qty - a.qty || a.part.id.localeCompare(b.part.id));
}

const quote = (v: unknown) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

export function toCsv(lines: Line[]): string {
  const head = ['Quantity', 'Part name', 'Design ID (Rebrickable)', 'LEGO element ID', 'LEGO colour', 'LEGO colour ID', 'BrickLink part', 'BrickLink colour', 'BrickLink colour ID', 'Rebrickable colour ID'];
  return [head, ...lines.map((l) => {
    const c = colors[l.color];
    return [l.qty, l.part.name, l.part.id, l.element, c.legoName ?? c.name, c.lego ?? '', l.part.bricklink, c.bricklinkName, c.bricklink, c.id];
  })].map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';
}

/** https://rebrickable.com part list import */
export const toRebrickable = (lines: Line[]) =>
  'Part,Color,Quantity\r\n' + lines.map((l) => `${l.part.id},${l.color},${l.qty}\r\n`).join('');

/** BrickLink "Upload BrickLink XML format" wanted list */
export const toBrickLink = (lines: Line[]) =>
  '<INVENTORY>\n' + lines.map((l) =>
    ` <ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>${l.part.bricklink}</ITEMID><COLOR>${colors[l.color].bricklink}</COLOR><MINQTY>${l.qty}</MINQTY></ITEM>\n`).join('') + '</INVENTORY>\n';

/** LDraw model (opens in BrickLink Studio, LeoCAD, LDView), one building step per layer. */
export function toLDraw(bricks: Brick[], n: number): string {
  const out = ['0 Satellite view in bricks', '0 Name: model.ldr', '0 !LDRAW_ORG Unofficial_Model'];
  let z = 0;
  for (const b of [...bricks].sort((p, q) => p.z - q.z || p.h - q.h)) {
    if (b.z !== z) { out.push('0 STEP'); z = b.z; }
    // LDraw: 20 units per stud, 8 per plate, Y down, origin at the top centre of the part, long side on X.
    const x = (b.x + b.w / 2 - n / 2) * 20, zz = (b.y + b.d / 2 - n / 2) * 20, y = -(b.z + b.h) * 8;
    const m = b.w >= b.d ? '1 0 0 0 1 0 0 0 1' : '0 0 1 0 1 0 -1 0 0';
    out.push(`1 ${colors[b.color].ldraw} ${x} ${y} ${zz} ${m} ${b.part.id}.dat`);
  }
  return out.join('\r\n') + '\r\n';
}
