import '@fontsource-variable/bricolage-grotesque';
import './style.css';
import { roofColor, surfaceColor, wallFor } from './engine/analyze';
import { BOARDS, Brick, build, check, Report } from './engine/build';
import { colors, Part } from './engine/catalog';
import { PALETTE } from './engine/color';
import { Line, partsList, toBrickLink, toCsv, toLDraw, toRebrickable } from './engine/export';
import { SIZE } from './engine/net';
import { Cls, Scene } from './engine/scene';
import { apply, Key, lang, num, t, toggle } from './i18n';
import { Viewer } from './viewer';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const base = import.meta.env.BASE_URL;

let picture: ImageBitmap | undefined;
let run = 0;                             // changes with each picture: a late analysis is then ignored
let name = 'model';
const crop = { x: 0, y: 0, s: 0 };
let n = 48;
let photo: HTMLCanvasElement;            // the framed square, SIZE x SIZE
let scene: Scene | undefined;
let bricks: Brick[] = [], lines: Line[] = [], report: Report | undefined;
let viewer: Viewer | undefined;
let brush: Cls | -1 = -1, selected = -1;

// ---------------------------------------------------------------- navigation
type Page = 'start' | 'crop' | 'busy' | 'result';
function go(p: Page) {
  for (const id of ['start', 'crop', 'busy', 'result']) $(id).hidden = id !== p;
  scrollTo(0, 0);
}
function fail(k: Key | null) { $('error').hidden = !k; $('error').textContent = k ? t(k) : ''; }

// ---------------------------------------------------------------- 1. picture
async function open(file: Blob, label = 'model') {
  fail(null);
  let bmp: ImageBitmap;
  // A bad file leaves the current page, and the current model, as they are.
  try { bmp = await createImageBitmap(file); } catch { return fail('notImage'); }
  if (Math.min(bmp.width, bmp.height) < 200) return fail('small');
  run++;
  picture = bmp; name = label.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-') || 'model';
  input('cropSize').value = '100';
  crop.s = Math.min(bmp.width, bmp.height);
  crop.x = (bmp.width - crop.s) / 2; crop.y = (bmp.height - crop.s) / 2;
  go('crop'); drawCrop();
}
input('file').onchange = (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) open(f, f.name); input('file').value = ''; };
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files ?? [])][0]; if (f) open(f, 'capture'); });
addEventListener('dragover', (e) => { e.preventDefault(); $('drop').classList.add('over'); });
addEventListener('dragleave', () => $('drop').classList.remove('over'));
addEventListener('drop', (e) => { e.preventDefault(); $('drop').classList.remove('over'); const f = e.dataTransfer?.files[0]; if (f) open(f, f.name); });
const SAMPLES = ['paris', 'vegas', 'shanghai'];
for (const s of SAMPLES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.innerHTML = `<img src="${base}samples/${s}.jpg" alt=""><span>${s === 'vegas' ? 'Las Vegas' : s[0].toUpperCase() + s.slice(1)}</span>`;
  b.onclick = async () => { try { open(await (await fetch(`${base}samples/${s}.jpg`)).blob(), s); } catch { fail('failed'); } };
  $('samples').append(b);
}

// ---------------------------------------------------------------- 2. framing
const cc = $<HTMLCanvasElement>('cropCanvas');
function drawCrop() {
  if (!picture) return;
  const k = Math.min(1, 1000 / picture.width, 640 / picture.height);
  cc.width = picture.width * k; cc.height = picture.height * k;
  const g = cc.getContext('2d')!;
  g.drawImage(picture, 0, 0, cc.width, cc.height);
  g.fillStyle = '#0d1b13b0';
  g.beginPath(); g.rect(0, 0, cc.width, cc.height); g.rect(crop.x * k, crop.y * k, crop.s * k, crop.s * k); g.fill('evenodd');
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(crop.x * k + 1.5, crop.y * k + 1.5, crop.s * k - 3, crop.s * k - 3);
}
function clampCrop() {
  crop.x = Math.max(0, Math.min(picture!.width - crop.s, crop.x));
  crop.y = Math.max(0, Math.min(picture!.height - crop.s, crop.y));
}
cc.onpointerdown = (e) => {
  cc.setPointerCapture(e.pointerId);
  const k = picture!.width / cc.clientWidth, s = { x: e.clientX, y: e.clientY, cx: crop.x, cy: crop.y };
  cc.onpointermove = (m) => { crop.x = s.cx + (m.clientX - s.x) * k; crop.y = s.cy + (m.clientY - s.y) * k; clampCrop(); drawCrop(); };
};
cc.onpointerup = cc.onpointercancel = () => (cc.onpointermove = null);
cc.onkeydown = (e) => {
  const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
  if (!d) return;
  crop.x += d[0] * crop.s * 0.04; crop.y += d[1] * crop.s * 0.04;
  clampCrop(); drawCrop(); e.preventDefault();
};
input('cropSize').oninput = () => {
  const s = Math.max(100, (Math.min(picture!.width, picture!.height) * +input('cropSize').value) / 100);
  crop.x += (crop.s - s) / 2; crop.y += (crop.s - s) / 2; crop.s = s;
  clampCrop(); drawCrop();
};
function drawBoards() {
  $('boards').querySelectorAll('button').forEach((b) => b.remove());
  for (const b of BOARDS) {
    const e = document.createElement('button');
    e.type = 'button'; e.setAttribute('aria-pressed', String(b === n));
    e.innerHTML = `${b} × ${b}<small>${num(+(b * 0.8).toFixed(0))} cm</small>`;
    e.onclick = () => { n = b; drawBoards(); };
    $('boards').append(e);
  }
}

// ---------------------------------------------------------------- 3. analysis
let worker: Worker | undefined, job = 0;
const waiting = new Map<number, { ok: (s: Scene) => void; no: (e: Error) => void }>();
function dropWorker(why: string) {
  // The engine caches a failed download: only a new worker can try again.
  worker?.terminate(); worker = undefined;
  for (const p of waiting.values()) p.no(new Error(why));
  waiting.clear();
}
function analyse(rgba?: Uint8ClampedArray): Promise<Scene> {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      if (e.data.error) return dropWorker(e.data.error);
      waiting.get(e.data.id)?.ok(e.data.scene);
      waiting.delete(e.data.id);
    };
    worker.onerror = (e) => dropWorker(e.message);
  }
  const id = ++job, w = worker;
  return new Promise((ok, no) => {
    waiting.set(id, { ok, no });
    w.postMessage({ id, model: new URL(`${base}model.onnx`, location.href).href, rgba, n });
  });
}
$('go').onclick = async () => {
  const mine = ++run;
  fail(null); go('busy');
  photo = document.createElement('canvas');
  photo.width = photo.height = SIZE;
  const g = photo.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(picture!, crop.x, crop.y, crop.s, crop.s, 0, 0, SIZE, SIZE);
  try {
    const data = g.getImageData(0, 0, SIZE, SIZE).data, other = waiting.size > 0;
    // If an earlier picture was still in progress, its failure is not ours: try again.
    const s = await analyse(data).catch((e) => { if (other && mine === run) return analyse(data); throw e; });
    if (mine !== run) return;
    scene = s;
  } catch (e) {
    if (mine !== run) return;
    console.error(e); go('crop'); return fail('failed');
  }
  defaults();
  selected = -1; brush = -1; setEditing(false);
  go('result');
  if (!viewer) try {
    viewer = new Viewer($('view'));
    viewer.onPick = tip;
  } catch { fail('nogl'); }
  rebuild(true);
  if (viewer && !scene.cls.some((c) => c === Cls.Building || c === Cls.Road || c === Cls.Water || c === Cls.Tree)) fail('empty');
};
function defaults() {
  input('relief').value = '1';
  input('trees').checked = input('windows').checked = true;
}
for (const b of document.querySelectorAll<HTMLElement>('.restart')) b.onclick = () => { run++; fail(null); go('start'); };

// ---------------------------------------------------------------- 4. model
function rebuild(all = false) {
  if (!scene) return;
  bricks = build(scene, { relief: +input('relief').value, trees: input('trees').checked, windows: input('windows').checked });
  report = check(bricks, scene.n);
  lines = partsList(bricks);
  const top = Math.max(...bricks.map((b) => b.z)), l = input('layer'), full = all || +l.value === +l.max;
  l.max = String(top);
  if (full) l.value = String(top);
  draw(all); texts();
}
function draw(fresh = false) {
  if (!scene) return;
  const l = input('layer');
  viewer?.show(bricks, scene.n, +l.value, fresh);
  $('layerOut').textContent = +l.value === +l.max ? t('all') : `${+l.value + 1} / ${+l.max + 1}`;
  $('tip').hidden = true;
}
function texts() {
  if (!scene || !report) return;
  const cm = (v: number) => v.toLocaleString(lang, { maximumFractionDigits: 1 }) + ' cm';
  const top = Math.max(...bricks.map((b) => b.z + b.h));
  $('nPieces').textContent = num(report.pieces);
  $('stats').textContent = `${num(lines.length)} ${t('refs')} · ${cm(scene.n * 0.8)} ${t('side')} · ${cm(top * 0.32)} ${t('tall')}`;
  const bad = report.collisions + report.floating + report.outside + report.unknownPairs;
  $('check').className = bad ? 'bad' : '';
  $('check').textContent = bad ? `${t('bad')} ${JSON.stringify(report)}` : t('ok');
  $('heightNote').textContent = t(scene.shadow === null ? 'noshadow' : 'heights');
  $('reliefOut').textContent = '× ' + num(+input('relief').value);
  const l = input('layer');
  $('layerOut').textContent = +l.value === +l.max ? t('all') : `${+l.value + 1} / ${+l.max + 1}`;
  $('rows').innerHTML = lines.map((l) => {
    const c = colors[l.color];
    return `<tr><td>${icon(l.part, c.rgb)}</td><td>${num(l.qty)}</td><td>${l.part.name}</td><td><i class="sw" style="background:#${c.rgb}"></i>${c.name}</td>
      <td class="id"><a href="https://rebrickable.com/parts/${l.part.id}/" target="_blank" rel="noopener">${l.part.id}</a></td><td class="id">${l.element}</td>
      <td class="id"><a href="https://www.bricklink.com/v2/catalog/catalogitem.page?P=${l.part.bricklink}&C=${c.bricklink}" target="_blank" rel="noopener">${l.part.bricklink}</a> · ${c.bricklinkName} (${c.bricklink})</td></tr>`;
  }).join('');
}
/** Small isometric drawing of a part. */
function icon(p: Part, rgb: string): string {
  const h = (p.h || 0.5) * 0.4, w = p.d, d = p.w, X = (x: number, y: number) => (x - y) * 0.87, Y = (x: number, y: number, z: number) => (x + y) * 0.5 - z;
  const pt = (x: number, y: number, z: number) => `${X(x, y).toFixed(2)},${Y(x, y, z).toFixed(2)}`;
  const shade = (k: number) => '#' + [0, 2, 4].map((i) => Math.round(parseInt(rgb.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
  const st = `stroke="#0005" stroke-width=".6" vector-effect="non-scaling-stroke"`;
  let s: string;
  const vb = [-d * 0.87 - 0.2, -h - 0.5, (w + d) * 0.87 + 0.4, (w + d) * 0.5 + h + 0.7];
  if (p.kind === 'round' || p.kind === 'cone') {
    const r = w * 0.55, q = p.kind === 'cone' ? r * 0.4 : r, cy = w / 2;
    s = `<path d="M${-r},${cy}L${-q},${cy - h}H${q}L${r},${cy}A${r},${r * 0.55} 0 0 1 ${-r},${cy}Z" fill="${shade(0.8)}" ${st}/><ellipse cx="0" cy="${cy - h}" rx="${q}" ry="${q * 0.55}" fill="#${rgb}" ${st}/>`;
  } else {
    s = `<polygon points="${pt(0, 0, h)} ${pt(w, 0, h)} ${pt(w, d, h)} ${pt(0, d, h)}" fill="#${rgb}" ${st}/><polygon points="${pt(0, d, h)} ${pt(w, d, h)} ${pt(w, d, 0)} ${pt(0, d, 0)}" fill="${shade(0.82)}" ${st}/><polygon points="${pt(w, d, h)} ${pt(w, 0, h)} ${pt(w, 0, 0)} ${pt(w, d, 0)}" fill="${shade(0.66)}" ${st}/>`;
    if (p.kind !== 'tile' && w * d <= 128) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++)
      s += `<ellipse cx="${X(x + 0.5, y + 0.5)}" cy="${Y(x + 0.5, y + 0.5, h + 0.12)}" rx=".32" ry=".19" fill="${shade(0.93)}" ${st}/>`;
  }
  return `<svg viewBox="${vb.map((v) => v.toFixed(2)).join(' ')}" aria-hidden="true">${s}</svg>`;
}
let pending = 0;
const soon = (f: () => void) => { cancelAnimationFrame(pending); pending = requestAnimationFrame(f); };
input('layer').oninput = () => soon(() => draw());
for (const id of ['relief', 'trees', 'windows']) input(id).oninput = () => soon(() => rebuild());
$('home').onclick = () => { setEditing(false); viewer?.home(); };
$('above').onclick = () => { setEditing(false); viewer?.above(); };
function tip(b: Brick | null, x: number, y: number) {
  const e = $('tip');
  e.hidden = !b;
  if (!b) return;
  const c = colors[b.color];
  e.innerHTML = `<b>${b.part.name}</b><br><i class="sw" style="background:#${c.rgb}"></i>${c.name}<br>${t('design')} ${b.part.id}<br>LEGO ${b.part.colors[b.color][0]}`;
  e.style.left = Math.max(8, Math.min(x + 12, $('view').clientWidth - 240)) + 'px';
  e.style.top = Math.max(8, Math.min(y + 12, $('view').clientHeight - 110)) + 'px';
}

// ---------------------------------------------------------------- 5. downloads
function save(data: BlobPart, file: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = file; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('csv').onclick = () => save('\ufeff' + toCsv(lines), `${name}.csv`, 'text/csv');
$('reb').onclick = () => save(toRebrickable(lines), `${name}-rebrickable.csv`, 'text/csv');
$('xml').onclick = () => save(toBrickLink(lines), `${name}-bricklink.xml`, 'application/xml');
$('ldr').onclick = () => save(toLDraw(bricks, scene!.n), `${name}.ldr`, 'text/plain');
$('photo').onclick = async () => { const b = await viewer?.png(); if (b) save(b, `${name}.png`, 'image/png'); };

// ---------------------------------------------------------------- 6. corrections
const ec = $<HTMLCanvasElement>('editCanvas');
const BRUSHES: [Cls | -1, Key, string][] = [[-1, 'select', 'ffffff'], [Cls.Building, 'building', 'c91a09'], [Cls.Road, 'road', '6c6e68'], [Cls.Water, 'water', '078bc9'], [Cls.Grass, 'grass', '4b9f4a'], [Cls.Tree, 'tree', '184632'], [Cls.Ground, 'ground', 'e4cd9e']];
function setEditing(on: boolean) {
  $('editor').hidden = $('tools').hidden = !on;
  $('settings').hidden = on;
  $('fix').setAttribute('aria-pressed', String(on));
  if (on) { drawTools(); drawEditor(); }
}
$('fix').onclick = () => { $('tip').hidden = true; setEditing(!!$('editor').hidden); };
$('reset').onclick = async () => { scene = await analyse(); selected = -1; defaults(); rebuild(true); drawTools(); drawEditor(); };
function drawTools() {
  $('brushes').innerHTML = '';
  for (const [c, k, rgb] of BRUSHES) {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(brush === c));
    b.innerHTML = `<i style="background:#${rgb}"></i>${t(k)}`;
    b.onclick = () => { brush = c; drawTools(); };
    $('brushes').append(b);
  }
  const s = $('selection'), b = scene?.buildings[selected];
  s.innerHTML = '';
  if (!b) { if (brush === -1) s.innerHTML = `<p class="note">${t('none')}</p>`; return; }
  const f = document.createElement('label');
  f.className = 'field';
  f.innerHTML = `<span>${t('height')} <output></output></span><input type="range" min="1" max="${scene!.n / 2}" step="0.5" value="${b.height}">`;
  const r = f.querySelector('input')!, out = f.querySelector('output')!;
  const say = () => (out.textContent = `${(b.height * +input('relief').value * 0.8).toLocaleString(lang, { maximumFractionDigits: 1 })} cm`);
  say();
  r.oninput = () => { b.height = +r.value; say(); soon(() => rebuild()); };
  const roofs = document.createElement('div');
  roofs.className = 'roofs';
  for (const c of PALETTE.roof) {
    const e = document.createElement('button');
    e.type = 'button'; e.title = colors[c].name; e.setAttribute('aria-label', `${t('roof')} ${colors[c].name}`);
    e.setAttribute('aria-pressed', String(b.roof === c));
    e.style.background = '#' + colors[c].rgb;
    e.onclick = () => { scene!.inst.forEach((k, i) => { if (k === selected) scene!.color[i] = c; }); b.roof = c; b.wall = wallFor(c, selected); rebuild(); drawTools(); drawEditor(); };
    roofs.append(e);
  }
  s.append(f, roofs);
}
function drawEditor() {
  if (!scene || $('editor').hidden) return;
  const m = scene.n, box = $('editor'), side = Math.max(200, Math.min(box.clientWidth - 24, box.clientHeight - 80)), q = Math.min(2, devicePixelRatio);
  ec.style.width = ec.style.height = side + 'px';
  ec.width = ec.height = side * q;
  const g = ec.getContext('2d')!, k = ec.width / m;
  g.drawImage(photo, 0, 0, ec.width, ec.height);
  const rgb = new Map(BRUSHES.map(([c, , v]) => [c, v]));
  for (let i = 0; i < m * m; i++) {
    const x = (i % m) * k, y = ((i / m) | 0) * k, id = scene.inst[i];
    g.fillStyle = `#${id >= 0 ? colors[scene.color[i]].rgb : rgb.get(scene.cls[i])}${id >= 0 ? 'd0' : '70'}`;
    g.fillRect(x, y, k, k);
    if (id < 0) continue;
    const c = i % m, at = (j: number, ok: boolean) => ok && scene!.inst[j] === id;
    g.fillStyle = id === selected ? '#e0a100' : '#000c';
    const e = id === selected ? k * 0.3 : Math.max(1, k * 0.1);
    if (!at(i - m, i >= m)) g.fillRect(x, y, k, e);
    if (!at(i + m, i < m * m - m)) g.fillRect(x, y + k - e, k, e);
    if (!at(i - 1, c > 0)) g.fillRect(x, y, e, k);
    if (!at(i + 1, c < m - 1)) g.fillRect(x + k - e, y, e, k);
  }
  if (ec.matches(':focus-visible')) { g.strokeStyle = '#e0a100'; g.lineWidth = Math.max(3, k * 0.25); g.strokeRect(cursor.x * k, cursor.y * k, k, k); }
}
let painting = -1, lastStud: [number, number] = [0, 0];
const cursor = { x: 0, y: 0 };
function paint(e: PointerEvent, first: boolean) {
  const r = ec.getBoundingClientRect(), m = scene!.n;
  const x = Math.floor(((e.clientX - r.left) / r.width) * m), y = Math.floor(((e.clientY - r.top) / r.height) * m);
  // Fill in the studs skipped by a fast stroke.
  const [x0, y0] = first ? [x, y] : lastStud, steps = Math.max(1, Math.abs(x - x0), Math.abs(y - y0));
  for (let k = first ? steps : 1; k <= steps; k++) stud(Math.round(x0 + ((x - x0) * k) / steps), Math.round(y0 + ((y - y0) * k) / steps), first);
  lastStud = [x, y];
  drawEditor();
}
function stud(x: number, y: number, first: boolean) {
  const s = scene!, m = s.n;
  if (x < 0 || y < 0 || x >= m || y >= m) return;
  const i = y * m + x, l = Array.from(s.lab.subarray(i * 3, i * 3 + 3));
  if (brush === -1) { if (first) { selected = s.inst[i]; drawTools(); } return; }
  if (brush === Cls.Building) {
    if (first) {
      // Starting on a building extends it; starting elsewhere creates one.
      if (s.inst[i] >= 0) painting = s.inst[i];
      else {
        const roof = roofColor(l);
        painting = s.buildings.push({ roof, wall: wallFor(roof, s.buildings.length), height: 3, pitched: false }) - 1;
      }
      selected = painting;
    }
    if (s.inst[i] !== painting) { s.inst[i] = painting; s.color[i] = s.buildings[painting].roof; }
  } else { s.inst[i] = -1; s.color[i] = surfaceColor(brush, l); }
  s.cls[i] = brush;
}
// Keyboard: arrows move a cursor, Space applies the current tool.
ec.onkeydown = (e) => {
  const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
  if (d) { cursor.x = Math.max(0, Math.min(scene!.n - 1, cursor.x + d[0])); cursor.y = Math.max(0, Math.min(scene!.n - 1, cursor.y + d[1])); drawEditor(); }
  else if (e.key === ' ' || e.key === 'Enter') {
    // Next to the selected building: extend it. Elsewhere: create one, as with the mouse.
    const { x, y } = cursor, m = scene!.n;
    const near = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([X, Y]) => X >= 0 && Y >= 0 && X < m && Y < m && scene!.inst[Y * m + X] === selected);
    painting = brush === Cls.Building && selected >= 0 && near && scene!.inst[y * m + x] < 0 ? selected : -1;
    stud(cursor.x, cursor.y, painting < 0);
    if (brush !== -1) { rebuild(); drawTools(); }
    drawEditor();
  } else return;
  e.preventDefault();
};
ec.onfocus = ec.onblur = drawEditor;
ec.onpointerdown = (e) => { ec.setPointerCapture(e.pointerId); paint(e, true); if (brush !== -1) ec.onpointermove = (m) => paint(m, false); };
ec.onpointerup = ec.onpointercancel = () => { if (ec.onpointermove) { ec.onpointermove = null; rebuild(); drawTools(); } };
addEventListener('resize', drawEditor);

// ---------------------------------------------------------------- language
$('lang').onclick = () => { toggle(); drawBoards(); drawTools(); texts(); if (!$('error').hidden) fail(null); };
apply(); drawBoards();
