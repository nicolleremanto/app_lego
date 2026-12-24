import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Brick } from './engine/build';
import { colors } from './engine/catalog';

const P = 0.4; // one plate, in studs
const GAP = 0.03;

export class Viewer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.5, 2000);
  private controls: OrbitControls;
  private group = new THREE.Group();
  private sun = new THREE.DirectionalLight(0xfff3e0, 2.6);
  private geo = new Map<string, THREE.BufferGeometry>();
  private opaque = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0 });
  private glass = new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.72 });
  private bricks: Brick[] = [];
  private n = 0;
  private dirty = true;
  onPick: (b: Brick | null, x: number, y: number) => void = () => {};

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.append(this.renderer.domElement);
    this.scene.background = new THREE.Color(0xdfe6ea);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target, this.group);
    const table = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.ShadowMaterial({ opacity: 0.18 }));
    table.rotation.x = -Math.PI / 2; table.position.y = -0.2; table.receiveShadow = true;
    this.scene.add(table);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.autoRotateSpeed = 0.7;
    this.controls.addEventListener('change', () => (this.dirty = true));
    this.controls.addEventListener('start', () => (this.controls.autoRotate = false));
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();

    let down = [0, 0];
    const c = this.renderer.domElement;
    c.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; this.onPick(null, 0, 0); });
    c.addEventListener('pointerup', (e) => { if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) this.pick(e); });
    const loop = () => {
      requestAnimationFrame(loop);
      if (!host.offsetParent) return;
      this.controls.update();
      if (this.dirty) { this.dirty = false; this.renderer.render(this.scene, this.camera); }
    };
    loop();
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  private geometry(b: Brick): THREE.BufferGeometry {
    const kind = b.part.kind, box = kind !== 'round' && kind !== 'cone', key = `${box ? 'box' : kind}${b.w}x${b.d}x${b.h}`;
    let g = this.geo.get(key);
    if (g) return g;
    const h = b.h ? b.h * P : 0.16, r = b.w / 2 - 0.02;
    g = box ? new THREE.BoxGeometry(b.w - GAP, h - 0.012, b.d - GAP)
      : new THREE.CylinderGeometry(kind === 'cone' ? 0.3 * b.w * 0.62 : r, r, h - 0.012, b.w > 1 ? 24 : 16);
    g.translate(b.w / 2, b.h ? h / 2 : -h / 2, b.d / 2);
    this.geo.set(key, g);
    return g;
  }

  /** Show the pieces whose bottom is at or under `maxZ` (in plates). */
  show(bricks: Brick[], n: number, maxZ = Infinity, fresh = false) {
    this.bricks = bricks; this.n = n;
    for (const m of this.group.children) (m as THREE.InstancedMesh).dispose();
    this.group.clear();
    const visible = bricks.filter((b) => b.z <= maxZ || b.part.kind === 'baseplate');
    const lots = new Map<string, { geo: THREE.BufferGeometry; glass: boolean; items: Brick[] }>();
    const covered = new Set<number>(), studs: [number, number, number, number, boolean][] = [];
    for (const b of visible) {
      const geo = this.geometry(b), glass = colors[b.color].trans, key = geo.uuid + glass;
      let l = lots.get(key);
      if (!l) lots.set(key, (l = { geo, glass, items: [] }));
      l.items.push(b);
      if (b.part.kind !== 'baseplate') for (let v = 0; v < b.d; v++) for (let u = 0; u < b.w; u++) covered.add(((b.y + v) * n + b.x + u) * 1000 + b.z);
    }
    for (const b of visible) {
      const top = b.z + b.h;
      if (b.part.kind === 'tile') continue;
      if (b.part.kind === 'cone') { if (b.w === 1) studs.push([b.x + 0.5, b.y + 0.5, top, b.color, colors[b.color].trans]); continue; }
      for (let v = 0; v < b.d; v++) for (let u = 0; u < b.w; u++)
        if (!covered.has(((b.y + v) * n + b.x + u) * 1000 + top)) studs.push([b.x + u + 0.5, b.y + v + 0.5, top, b.color, colors[b.color].trans]);
    }
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    for (const { geo, glass, items } of lots.values()) {
      const mesh = new THREE.InstancedMesh(geo, glass ? this.glass : this.opaque, items.length);
      items.forEach((b, i) => {
        mesh.setMatrixAt(i, m4.makeTranslation(b.x - n / 2, b.z * P, b.y - n / 2));
        mesh.setColorAt(i, col.set('#' + colors[b.color].rgb));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.items = items;
      this.group.add(mesh);
    }
    const sg = new THREE.CylinderGeometry(0.3, 0.3, 0.21, n > 64 ? 8 : 12);
    sg.translate(0, 0.105, 0);
    const sm = new THREE.InstancedMesh(sg, this.opaque, studs.length);
    studs.forEach(([x, y, z, c], i) => {
      sm.setMatrixAt(i, m4.makeTranslation(x - n / 2, z * P, y - n / 2));
      sm.setColorAt(i, col.set('#' + colors[c].rgb));
    });
    sm.castShadow = n <= 64; sm.receiveShadow = true;
    this.group.add(sm);

    const s = n * 0.75, c = this.sun.shadow.camera;
    this.sun.position.set(-n * 0.6, n * 1.0, -n * 0.45);
    c.left = c.bottom = -s; c.right = c.top = s; c.near = 1; c.far = n * 3;
    c.updateProjectionMatrix();
    if (fresh) this.home();
    this.dirty = true;
  }

  home() {
    const d = this.n * Math.max(2.05, 2.5 / this.camera.aspect);
    this.camera.position.set(d * 0.48, d * 0.6, d * 0.64);
    this.controls.target.set(0, 0, 0);
    this.controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.controls.update();
    this.dirty = true;
  }
  above() {
    this.controls.autoRotate = false;
    this.camera.position.set(0, this.n * 1.95 / Math.min(1, this.camera.aspect), 0.01);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.dirty = true;
  }

  private pick(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    const hit = ray.intersectObjects(this.group.children.filter((m) => m.userData.items))[0];
    this.onPick(hit ? hit.object.userData.items[hit.instanceId!] : null, e.clientX - r.left, e.clientY - r.top);
  }

  png(): Promise<Blob | null> {
    this.renderer.render(this.scene, this.camera);
    return new Promise((ok) => this.renderer.domElement.toBlob(ok, 'image/png'));
  }
  get count() { return this.bricks.length; }
}
