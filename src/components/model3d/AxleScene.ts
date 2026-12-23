import {
  AmbientLight, Box3, DirectionalLight, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera,
  PMREMGenerator, Raycaster, Scene, Vector2, Vector3, WebGLRenderer, type BufferGeometry, type Texture,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { AXLE_GROUPS, SHELLS, explodedOffsets, groupOf, meshPart, meshesOf, type AxleGroup, type Bounds, type Side, type Vec } from "@/lib/axle3d";

/** 지금 보는 것: side가 없으면 앞차축 전체, group이 있으면 그 묶음만 */
export type AxleView = { side: Side | null; group: AxleGroup | null; explode: number; xray: boolean; selected: string | null };
export type Spot = { x: number; y: number; reachX: number; reachY: number; shown: boolean };

const M = 0.001;             // 모형은 m, 규칙은 mm
const LEG_Z = 361;           // 미션 가운데에서 다리 기둥까지 (짐작)
const TUBE_Y = 111;
const CASTER = (-10 * Math.PI) / 180; // 도면에서 다리가 뒤로 기운 만큼
const FOV = 28;
const EASE = 550;
/** 위쪽 단추(보는 자리·처음 각도로)가 차지하는 높이(px): 모형과 번호표는 그 아래에 둔다 */
export const TOP = 52;

type Piece = { name: string; side: Side; holder: Group; mesh: Mesh; lines: LineSegments; box: Bounds; off: Vector3; from: Vector3; to: Vector3; ghost: boolean };
type Cam = { at: Vector3; pos: Vector3 };

const vec = (v: Vec) => new Vector3(...v);

export class AxleScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 0.05, 30);
  private controls: OrbitControls;
  private env: Texture;
  private legs: Record<Side, Group> = { L: new Group(), R: new Group() };
  private pieces: Piece[] = [];
  private body: Piece | null = null;
  private boxes: Record<string, Bounds> = {};
  private offsets: Partial<Record<AxleGroup, Record<string, Vec>>> = {};
  private solid = new MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private ghost = new MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.8, transparent: true, opacity: 0.14, depthWrite: false });
  private lit = new MeshStandardMaterial({ color: "#f59e0b", emissive: "#b45309", emissiveIntensity: 0.35, metalness: 0.2, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private line = new LineBasicMaterial({ color: "#0f172a", transparent: true, opacity: 0.6 });
  private ghostLine = new LineBasicMaterial({ color: "#64748b", transparent: true, opacity: 0.28 });
  private litLine = new LineBasicMaterial({ color: "#7c2d12" });
  private view: AxleView = { side: null, group: null, explode: 0, xray: false, selected: null };
  private raf = 0;
  private move: { t0: number; ms: number; cam: Cam; to: Cam; tilt: number; tiltTo: number } | null = null;
  private tilt = CASTER;
  private size = { w: 1, h: 1 };
  private watch: ResizeObserver;
  private calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  private touched = false;
  private gone = false;

  constructor(private host: HTMLElement, private on: { pick: (hit: { side: Side; key: string } | null) => void; frame: () => void }) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const el = this.renderer.domElement;
    el.style.display = "block";
    el.style.touchAction = "none";
    host.appendChild(el);
    const room = new RoomEnvironment(), pm = new PMREMGenerator(this.renderer);
    this.env = pm.fromScene(room, 0.04).texture;
    pm.dispose();
    this.scene.environment = this.env;
    const sun = new DirectionalLight("#ffffff", 1.5);
    sun.position.set(1.2, 2.2, 1.6);
    const back = new DirectionalLight("#ffffff", 0.7);
    back.position.set(-1.5, 1, -1.4);
    this.scene.add(sun, back, new AmbientLight("#ffffff", 0.25));
    this.controls = new OrbitControls(this.camera, el);
    this.controls.enableDamping = !this.calm;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 0.12;
    this.controls.maxDistance = 9;
    this.controls.addEventListener("change", () => this.draw());
    this.controls.addEventListener("start", () => { this.touched = true; this.stop(); });
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(host);
    this.tapping(el);
  }

  async load(url: string) {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    if (this.gone) return;
    gltf.scene.updateMatrixWorld(true);
    const found: { name: string; geometry: BufferGeometry; matrix: Matrix4 }[] = [];
    gltf.scene.traverse((o) => { if ((o as Mesh).isMesh) found.push({ name: o.name, geometry: (o as Mesh).geometry, matrix: o.matrixWorld.clone() }); });
    for (const f of found) {
      const edges = new EdgesGeometry(f.geometry, 28);
      if (f.name === "body") { this.body = this.piece(f, edges, "L", this.scene); continue; }
      for (const side of ["L", "R"] as const) this.pieces.push(this.piece(f, edges, side, this.legs[side]));
    }
    for (const p of this.pieces) if (p.side === "L") this.boxes[p.name] = p.box;
    for (const g of AXLE_GROUPS) this.offsets[g.key] = explodedOffsets(g, this.boxes);
    for (const side of ["L", "R"] as const) { this.scene.add(this.legs[side]); this.place(side); }
    this.resize();
    this.show(this.view, false, true);
  }

  private piece(f: { name: string; geometry: BufferGeometry; matrix: Matrix4 }, edges: EdgesGeometry, side: Side, parent: Scene | Group): Piece {
    const holder = new Group(), mesh = new Mesh(f.geometry, this.solid), lines = new LineSegments(edges, this.line);
    for (const o of [mesh, lines]) { o.matrixAutoUpdate = false; o.matrix.copy(f.matrix); }
    mesh.userData = { side, name: f.name };
    holder.add(mesh, lines);
    parent.add(holder);
    const b = new Box3().setFromBufferAttribute(f.geometry.getAttribute("position") as never).applyMatrix4(f.matrix);
    const mm = (v: Vector3): Vec => [v.x / M, v.y / M, v.z / M];
    return { name: f.name, side, holder, mesh, lines, box: { min: mm(b.min), max: mm(b.max) }, off: new Vector3(), from: new Vector3(), to: new Vector3(), ghost: false };
  }

  /** 다리 자리: 오른쪽은 z를 뒤집고, 안쪽 관을 축으로 기울인다 */
  private place(side: Side) {
    const s = side === "L" ? 1 : -1, leg = this.legs[side], y = TUBE_Y * M;
    leg.scale.set(1, 1, s);
    leg.rotation.set(0, 0, this.tilt);
    leg.position.set(Math.sin(this.tilt) * y, y - Math.cos(this.tilt) * y, s * LEG_Z * M);
    leg.updateMatrixWorld(true);
  }

  show(next: AxleView, animate = true, first = false) {
    const was = this.view;
    this.view = next;
    if (!this.pieces.length) return;
    const g = groupOf(next.group), sameScene = !first && was.side === next.side && was.group === next.group;
    const chosen = new Set(next.selected ? meshesOf(next.selected) : []);
    const spread = g ? this.offsets[g.key]! : {};
    for (const p of [...this.pieces, ...(this.body ? [this.body] : [])]) {
      const own = p === this.body ? !next.side : !next.side ? true : p.side === next.side && (g ? this.inGroup(p.name) || g.ghost.includes(p.name) : !p.name.startsWith("63-"));
      p.holder.visible = own;
      p.ghost = own && (p === this.body || (g ? g.ghost.includes(p.name) : !!next.side && next.xray && SHELLS.includes(p.name)));
      const on = own && !!next.side && chosen.has(p.name);
      p.mesh.material = on ? this.lit : p.ghost ? this.ghost : this.solid;
      p.lines.material = on ? this.litLine : p.ghost ? this.ghostLine : this.line;
      p.mesh.renderOrder = p.ghost ? 2 : 0;
      p.to.copy(vec(spread[p.name] ?? [0, 0, 0])).multiplyScalar(M * (g ? next.explode : 0));
    }
    const tiltTo = g ? 0 : CASTER;
    if (sameScene && was.explode === next.explode) {
      // 고른 부품이나 속 보기만 바뀌었다: 보던 각도 그대로
      if (!this.move) { for (const p of this.pieces) p.off.copy(p.to); this.put(); }
      this.draw();
      return;
    }
    if (!sameScene) this.touched = false;
    const cam = this.fit(sameScene, tiltTo);
    if (!animate || this.calm || (sameScene && was.explode !== next.explode)) {
      this.move = null;
      this.tilt = tiltTo;
      for (const p of this.pieces) p.off.copy(p.to);
      this.aim(cam);
      this.put();
      this.draw();
      return;
    }
    this.start(cam, tiltTo);
  }

  private inGroup(mesh: string) {
    const g = groupOf(this.view.group);
    return !!g && !g.ghost.includes(mesh) && (g.lines.some((l) => l.order.includes(mesh)) || !!g.with?.[meshPart(mesh)]);
  }

  private start(to: Cam, tiltTo: number) {
    for (const p of this.pieces) p.from.copy(p.off);
    this.move = { t0: performance.now(), ms: EASE, cam: { at: this.controls.target.clone(), pos: this.camera.position.clone() }, to, tilt: this.tilt, tiltTo };
    this.draw();
  }
  private stop() {
    if (!this.move) return;
    this.tilt = this.move.tiltTo;
    this.move = null;
    for (const p of this.pieces) p.off.copy(p.to);
    this.put();
  }
  private put() {
    for (const p of this.pieces) p.holder.position.copy(p.off);
    this.place("L");
    this.place("R");
  }
  private aim(c: Cam) {
    this.controls.target.copy(c.at);
    this.camera.position.copy(c.pos);
    this.camera.lookAt(c.at);
  }

  /** 보는 방향 (다리 기준, 카메라가 있는 쪽) */
  private direction(): Vector3 {
    const { side, group } = this.view;
    if (!side) return new Vector3(-1, 0.42, 0.95);
    // 부품책은 양쪽 다리를 같은 쪽에서 그렸다 (오른쪽 다리 Fig.48은 안쪽에서 본 그림)
    if (group === "47") return new Vector3(1, 0.62, 1);
    const s = side === "L" ? 1 : -1;
    if (group) return new Vector3(1, 0.68, s * 1);
    return new Vector3(-0.55, 0.3, s * 1);
  }

  /** 보이는 것이 칸에 꽉 차는 카메라 자리. keep이면 지금 보는 각도와 확대한 정도를 그대로 둔다 */
  private fit(keep: boolean, tilt: number): Cam {
    const was = this.tilt;
    this.tilt = tilt;
    this.place("L"); this.place("R");
    const pts: Vector3[] = [], v = new Vector3();
    for (const p of [...this.pieces, ...(this.body ? [this.body] : [])]) {
      if (!p.holder.visible) continue;
      const m = p === this.body ? new Matrix4() : this.legs[p.side].matrixWorld;
      for (let i = 0; i < 8; i++) {
        v.set((i & 1 ? p.box.max : p.box.min)[0], (i & 2 ? p.box.max : p.box.min)[1], (i & 4 ? p.box.max : p.box.min)[2]).multiplyScalar(M).add(p.to);
        pts.push(v.clone().applyMatrix4(m));
      }
    }
    this.tilt = was;
    this.place("L"); this.place("R");
    const dir = keep && this.touched ? this.camera.position.clone().sub(this.controls.target).normalize() : this.direction().normalize();
    const right = new Vector3(0, 1, 0).cross(dir).normalize(), up = dir.clone().cross(right);
    const span = (a: Vector3) => { let lo = Infinity, hi = -Infinity; for (const p of pts) { const d = p.dot(a); lo = Math.min(lo, d); hi = Math.max(hi, d); } return [lo, hi]; };
    const [x0, x1] = span(right), [y0, y1] = span(up), [z0, z1] = span(dir);
    const at = right.clone().multiplyScalar((x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2).addScaledVector(dir, (z0 + z1) / 2);
    const tv = Math.tan((FOV * Math.PI) / 360), th = tv * this.camera.aspect;
    // 번호표와 위쪽 단추 자리를 남긴다
    const free = 1 - TOP / this.size.h, padX = this.view.group ? 0.84 : 0.92, padY = 0.92 * free;
    let far = 0.2;
    for (const p of pts) {
      const q = p.clone().sub(at), z = q.dot(dir);
      far = Math.max(far, z + Math.abs(q.dot(right)) / (th * padX), z + Math.abs(q.dot(up)) / (tv * padY));
    }
    at.addScaledVector(up, (1 - free) * tv * far);
    return { at, pos: at.clone().addScaledVector(dir, far) };
  }

  /** 처음 보던 각도로 */
  home() {
    this.touched = false;
    if (!this.pieces.length) return;
    for (const p of this.pieces) p.off.copy(p.to);
    const c = this.fit(false, this.view.group ? 0 : CASTER);
    if (this.calm) { this.aim(c); this.draw(); } else this.start(c, this.view.group ? 0 : CASTER);
  }

  /** 고른 부품을 가운데로 (작은 부품은 당겨서) */
  focus(key: string) {
    const side = this.view.side;
    const own = this.pieces.filter((p) => p.side === side && p.holder.visible && meshesOf(key).includes(p.name)).slice(0, 1);
    if (!own.length) return;
    this.stop();
    const b = new Box3();
    for (const p of own) b.union(new Box3(vec(p.box.min).multiplyScalar(M).add(p.to), vec(p.box.max).multiplyScalar(M).add(p.to)));
    b.applyMatrix4(this.legs[side!].matrixWorld);
    const at = b.getCenter(new Vector3()), size = b.getSize(new Vector3()).length();
    const dir = this.camera.position.clone().sub(this.controls.target), now = dir.length();
    const want = Math.min(now, Math.max(0.3, (size / 2 / Math.tan((FOV * Math.PI) / 360)) * 2.2));
    this.touched = true;
    const c = { at, pos: at.clone().addScaledVector(dir.normalize(), want) };
    if (this.calm) { this.aim(c); this.draw(); } else this.start(c, this.tilt);
  }

  /** 화면에서의 자리(px): tip(mm)이 있으면 그 점, 없으면 부품 가운데와 가장자리까지의 거리 */
  spot(mesh: string, side: Side, tip?: Vec): Spot | null {
    const p = this.pieces.find((x) => x.name === mesh && x.side === side);
    if (!p) return null;
    const m = this.legs[side].matrixWorld, px = (v: Vector3) => {
      v.multiplyScalar(M).add(p.off).applyMatrix4(m).project(this.camera);
      return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h, z: v.z };
    };
    const at = px(tip ? vec(tip) : vec(p.box.min).add(vec(p.box.max)).multiplyScalar(0.5));
    let reachX = 0, reachY = 0;
    if (!tip) for (let i = 0; i < 8; i++) {
      const c = px(new Vector3((i & 1 ? p.box.max : p.box.min)[0], (i & 2 ? p.box.max : p.box.min)[1], (i & 4 ? p.box.max : p.box.min)[2]));
      reachX = Math.max(reachX, Math.abs(c.x - at.x));
      reachY = Math.max(reachY, Math.abs(c.y - at.y));
    }
    return { x: at.x, y: at.y, reachX, reachY, shown: at.z < 1 && at.x > -20 && at.y > -20 && at.x < this.size.w + 20 && at.y < this.size.h + 20 };
  }
  get moving() { return !!this.move; }
  get box() { return this.size; }

  private tapping(el: HTMLElement) {
    let down: { x: number; y: number; t: number } | null = null, many = false;
    el.addEventListener("pointerdown", (e) => { many = !e.isPrimary; down = e.isPrimary ? { x: e.clientX, y: e.clientY, t: Date.now() } : null; });
    el.addEventListener("pointerup", (e) => {
      if (!down || many || Date.now() - down.t > 600 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
      const r = el.getBoundingClientRect();
      this.on.pick(this.hit(e.clientX - r.left, e.clientY - r.top, e.pointerType === "mouse" ? 4 : 14));
    });
  }
  /** 누른 자리의 부품: 바로 밑에 없으면 손가락 둘레를 살핀다. 비쳐 보이는 것은 다른 것이 없을 때만 */
  private hit(x: number, y: number, near: number): { side: Side; key: string } | null {
    const cast = new Raycaster(), seen = [...this.pieces].filter((p) => p.holder.visible), at = new Vector2();
    const look = (dx: number, dy: number, ghost: boolean) => {
      cast.setFromCamera(at.set(((x + dx) / this.size.w) * 2 - 1, 1 - ((y + dy) / this.size.h) * 2), this.camera);
      return cast.intersectObjects(seen.filter((p) => p.ghost === ghost).map((p) => p.mesh), false)[0]?.object ?? null;
    };
    for (const ghost of [false, true]) {
      for (const r of ghost ? [0] : [0, near / 2, near]) {
        for (let i = 0; i < (r ? 8 : 1); i++) {
          const o = look(r * Math.cos((i * Math.PI) / 4), r * Math.sin((i * Math.PI) / 4), ghost);
          if (o) return { side: o.userData.side as Side, key: meshPart(o.userData.name as string) };
        }
      }
    }
    return null;
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h || (w === this.size.w && h === this.size.h)) return;
    this.size = { w, h };
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.pieces.length && !this.touched) { this.stop(); this.aim(this.fit(false, this.tilt)); }
    this.draw();
  }

  draw() { if (!this.raf && !this.gone) this.raf = requestAnimationFrame(this.tick); }
  private tick = () => {
    this.raf = 0;
    if (this.gone) return;
    const m = this.move;
    if (m) {
      const t = Math.min(1, (performance.now() - m.t0) / m.ms), k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      for (const p of this.pieces) p.off.lerpVectors(p.from, p.to, k);
      this.tilt = m.tilt + (m.tiltTo - m.tilt) * k;
      this.put();
      this.aim({ at: m.cam.at.clone().lerp(m.to.at, k), pos: m.cam.pos.clone().lerp(m.to.pos, k) });
      if (t >= 1) this.move = null;
      this.draw();
    } else this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.on.frame();
  };

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.watch.disconnect();
    this.controls.dispose();
    const done = new Set<BufferGeometry>();
    for (const p of [...this.pieces, ...(this.body ? [this.body] : [])]) for (const g of [p.mesh.geometry, p.lines.geometry]) if (!done.has(g)) { done.add(g); g.dispose(); }
    for (const m of [this.solid, this.ghost, this.lit, this.line, this.ghostLine, this.litLine]) m.dispose();
    this.env.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
