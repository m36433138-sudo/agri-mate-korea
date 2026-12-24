import {
  AmbientLight, Box3, BufferAttribute, BufferGeometry, DirectionalLight, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera,
  PMREMGenerator, Raycaster, Scene, Vector2, Vector3, WebGLRenderer, type Texture,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { explodedOffsets, groupOf, meshPart, type Bounds, type Model3d, type Side, type Vec } from "@/lib/model3d";

/** 지금 보는 것: side가 없으면 전체, group이 있으면 그 묶음만. selected는 부품(전체에서는 도면으로 가는 곳)의 이름 */
export type ModelView = { side: Side | null; group: string | null; explode: number; xray: boolean; selected: string | null };
export type Hit = { side: Side; key: string } | { zone: string };
export type Spot = { x: number; y: number; reachX: number; reachY: number; shown: boolean };

const M = 0.001;             // 모형은 m, 규칙은 mm
const FOV = 28;
const EASE = 550;
/** 위쪽 단추(보는 자리·처음 각도로)가 차지하는 높이(px): 모형과 번호표는 그 아래에 둔다 */
export const TOP = 52;

type Source = { name: string; geometry: BufferGeometry; matrix: Matrix4; box: Bounds; edges?: EdgesGeometry };
type Piece = {
  name: string; side: Side; /** 양쪽이 같이 쓰는 것 */ shared: boolean; /** 반대쪽에 한 벌 더 있는 것 */ twin: boolean;
  source: Source; holder: Group; mesh: Mesh; lines: LineSegments | null; box: Bounds; off: Vector3; from: Vector3; to: Vector3; ghost: boolean;
};
/** 전체를 볼 때만 나오는 것: 흐린 몸통, 여러 자리에 놓은 한 조, 도면으로 가는 곳 */
type Extra = { name: string; kind: "ghost" | "unit" | "zone"; holder: Group; mesh: Mesh; lines: LineSegments; box: Bounds; z: number };
type Cam = { at: Vector3; pos: Vector3 };

const vec = (v: Vec) => new Vector3(...v);
/** 상자의 여덟 꼭짓점 가운데 하나 (m) */
const corner = (b: Bounds, i: number, v: Vector3) => v.set((i & 1 ? b.max : b.min)[0], (i & 2 ? b.max : b.min)[1], (i & 4 ? b.max : b.min)[2]).multiplyScalar(M);
function boundsOf(g: BufferGeometry, m: Matrix4): Bounds {
  const b = new Box3().setFromBufferAttribute(g.getAttribute("position") as BufferAttribute).applyMatrix4(m);
  const mm = (v: Vector3): Vec => [v.x / M, v.y / M, v.z / M];
  return { min: mm(b.min), max: mm(b.max) };
}
/** 반대쪽 한 벌의 자리: z축으로 반 바퀴 돌리거나 그만큼 옮긴다 */
const twinMatrix = (t: { by: Vec; turn?: boolean }) => new Matrix4().makeRotationZ(t.turn ? Math.PI : 0).setPosition(vec(t.by).multiplyScalar(M));

/** 여러 모양을 자리를 옮겨 한 덩어리로: 면은 색·법선·번호까지, 선은 자리만 */
function merge(list: { geometry: BufferGeometry; at: Matrix4 }[], solid: boolean): BufferGeometry {
  const count = list.reduce((a, x) => a + x.geometry.getAttribute("position").count, 0);
  const pos = new Float32Array(count * 3), nor = solid ? new Float32Array(count * 3) : null, col = solid ? new Float32Array(count * 3) : null;
  const index = solid ? new Uint32Array(list.reduce((a, x) => a + x.geometry.index!.count, 0)) : null;
  const v = new Vector3();
  let base = 0, n = 0;
  for (const { geometry: g, at } of list) {
    const p = g.getAttribute("position"), nm = nor && g.getAttribute("normal"), c = col && g.getAttribute("color");
    for (let i = 0; i < p.count; i++) {
      const k = (base + i) * 3;
      v.fromBufferAttribute(p, i).applyMatrix4(at).toArray(pos, k);
      if (nm) v.fromBufferAttribute(nm, i).transformDirection(at).toArray(nor!, k);
      if (c) { col![k] = c.getX(i); col![k + 1] = c.getY(i); col![k + 2] = c.getZ(i); }
    }
    if (index) {
      const ix = g.index!, back = at.determinant() < 0; // 뒤집은 것은 면의 도는 방향도 뒤집는다
      for (let i = 0; i < ix.count; i += 3) {
        index[n++] = base + ix.getX(i);
        index[n++] = base + ix.getX(i + (back ? 2 : 1));
        index[n++] = base + ix.getX(i + (back ? 1 : 2));
      }
    }
    base += p.count;
  }
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(pos, 3));
  if (nor) out.setAttribute("normal", new BufferAttribute(nor, 3));
  if (col) out.setAttribute("color", new BufferAttribute(col, 3));
  if (index) out.setIndex(new BufferAttribute(index, 1));
  return out;
}

export class ModelScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 0.05, 30);
  private controls: OrbitControls;
  private env: Texture;
  private legs: Record<Side, Group> = { L: new Group(), R: new Group() };
  private common = new Group();
  private pieces: Piece[] = [];
  private extras: Extra[] = [];
  private boxes: Record<string, Bounds> = {};
  private offsets: Record<string, Record<string, Vec>> = {};
  private solid = new MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private ghost = new MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.8, transparent: true, opacity: 0.14, depthWrite: false });
  private lit = new MeshStandardMaterial({ color: "#f59e0b", emissive: "#b45309", emissiveIntensity: 0.35, metalness: 0.2, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private line = new LineBasicMaterial({ color: "#0f172a", transparent: true, opacity: 0.6 });
  private ghostLine = new LineBasicMaterial({ color: "#64748b", transparent: true, opacity: 0.28 });
  private litLine = new LineBasicMaterial({ color: "#7c2d12" });
  private view: ModelView = { side: null, group: null, explode: 0, xray: false, selected: null };
  private raf = 0;
  private move: { t0: number; ms: number; cam: Cam; to: Cam; tilt: number; tiltTo: number } | null = null;
  private rest: number;
  private tilt: number;
  private size = { w: 1, h: 1 };
  private watch: ResizeObserver;
  private calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  private touched = false;
  private gone = false;

  constructor(private host: HTMLElement, private model: Model3d, private on: { pick: (hit: Hit | null) => void; frame: () => void }) {
    this.rest = this.tilt = (model.mount.tilt * Math.PI) / 180;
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

  async load() {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(this.model.file);
    if (this.gone) return;
    const { shared, twins, whole } = this.model;
    gltf.scene.updateMatrixWorld(true);
    const found: Source[] = [];
    gltf.scene.traverse((o) => {
      if (!(o as Mesh).isMesh) return;
      const geometry = (o as Mesh).geometry as BufferGeometry, matrix = o.matrixWorld.clone();
      found.push({ name: o.name, geometry, matrix, box: boundsOf(geometry, matrix) });
    });
    for (const f of found) {
      if (f.name === whole.ghost || whole.zones?.some((z) => z.key === f.name)) {
        this.extra(f.name, f.name === whole.ghost ? "ghost" : "zone", f.geometry, new EdgesGeometry(f.geometry, 28), f.box, 0, f.matrix);
        continue;
      }
      if (shared?.(f.name)) this.pieces.push(this.piece(f, "L", this.common, true));
      else for (const side of ["L", "R"] as const) {
        this.pieces.push(this.piece(f, side, this.legs[side]));
        const t = twins?.find((x) => x.is(f.name));
        if (t) this.pieces.push(this.piece(f, side, this.legs[side], false, t));
      }
      this.boxes[f.name] = f.box;
    }
    for (const g of this.model.groups) this.offsets[g.key] = explodedOffsets(g, this.boxes);
    if (whole.units) this.units(found, whole.units);
    this.scene.add(this.common);
    for (const side of ["L", "R"] as const) { this.scene.add(this.legs[side]); this.place(side); }
    this.resize();
    this.show(this.view, false, true);
  }

  private piece(f: Source, side: Side, parent: Group, shared = false, twin?: { by: Vec; turn?: boolean }): Piece {
    const holder = new Group(), mesh = new Mesh(f.geometry, this.solid), at = f.matrix.clone();
    if (twin) at.premultiply(twinMatrix(twin));
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(at);
    mesh.userData = { side, name: f.name };
    holder.add(mesh);
    parent.add(holder);
    return { name: f.name, side, shared, twin: !!twin, source: f, holder, mesh, lines: null, box: twin ? boundsOf(f.geometry, at) : f.box, off: new Vector3(), from: new Vector3(), to: new Vector3(), ghost: false };
  }
  /** 모서리 선은 처음 보일 때 만든다 (한꺼번에 만들면 휴대폰에서 오래 걸린다) */
  private edges(p: Piece) {
    if (p.lines) return p.lines;
    p.source.edges ??= new EdgesGeometry(p.source.geometry, 28);
    p.lines = new LineSegments(p.source.edges, this.line);
    p.lines.matrixAutoUpdate = false;
    p.lines.matrix.copy(p.mesh.matrix);
    p.holder.add(p.lines);
    return p.lines;
  }
  private extra(name: string, kind: Extra["kind"], geometry: BufferGeometry, edges: BufferGeometry, box: Bounds, z = 0, matrix?: Matrix4) {
    const holder = new Group(), ghost = kind === "ghost";
    const mesh = new Mesh(geometry, ghost ? this.ghost : this.solid), lines = new LineSegments(edges, ghost ? this.ghostLine : this.line);
    for (const o of [mesh, lines]) { o.matrixAutoUpdate = false; if (matrix) o.matrix.copy(matrix); }
    if (ghost) mesh.renderOrder = 2;
    holder.position.z = z * M;
    holder.add(mesh, lines);
    this.scene.add(holder);
    this.extras.push({ name, kind, holder, mesh, lines, box, z });
  }
  /** 한 조를 한 덩어리로 묶어 여러 자리에 놓는다: 부품마다 따로 그리면 휴대폰에서 버벅인다 */
  private units(found: Source[], spec: { at: number[]; show: string[] }) {
    const { shared, twins } = this.model, flip = new Matrix4().makeScale(1, 1, -1);
    const all: { f: Source; at: Matrix4 }[] = [];
    for (const f of found) {
      if (!spec.show.includes(f.name)) continue;
      if (shared?.(f.name)) { all.push({ f, at: f.matrix }); continue; }
      const t = twins?.find((x) => x.is(f.name));
      for (const at of [f.matrix, ...(t ? [f.matrix.clone().premultiply(twinMatrix(t))] : [])]) all.push({ f, at }, { f, at: at.clone().premultiply(flip) });
    }
    const solid = merge(all.map((x) => ({ geometry: x.f.geometry, at: x.at })), true);
    const lines = merge(all.map((x) => ({ geometry: (x.f.edges ??= new EdgesGeometry(x.f.geometry, 28)), at: x.at })), false);
    const box = boundsOf(solid, new Matrix4());
    for (const z of spec.at) this.extra("unit", "unit", solid, lines, box, z);
  }

  /** 한쪽을 놓는 자리: 오른쪽은 z를 뒤집고, 앞차축은 안쪽 관을 축으로 기울인다 */
  private place(side: Side) {
    const s = side === "L" ? 1 : -1, leg = this.legs[side], y = this.model.mount.y * M;
    leg.scale.set(1, 1, s);
    leg.rotation.set(0, 0, this.tilt);
    leg.position.set(Math.sin(this.tilt) * y, y - Math.cos(this.tilt) * y, s * this.model.mount.z * M);
    leg.updateMatrixWorld(true);
  }

  show(next: ModelView, animate = true, first = false) {
    const was = this.view, m = this.model;
    this.view = next;
    if (!this.pieces.length) return;
    const g = groupOf(m, next.group), sameScene = !first && was.side === next.side && was.group === next.group;
    const spread = g ? this.offsets[g.key] : {};
    for (const p of this.pieces) {
      const own = !next.side ? !m.whole.units : (p.shared || p.side === next.side) && (g ? !p.twin && (this.inGroup(p.name) || g.ghost.includes(p.name)) : !m.offSide?.(p.name));
      p.holder.visible = own;
      p.ghost = own && (g ? g.ghost.includes(p.name) : !!next.side && next.xray && m.shells.includes(p.name));
      p.to.copy(vec(spread[p.name] ?? [0, 0, 0])).multiplyScalar(M * (g ? next.explode : 0));
      if (!own) continue;
      const on = !!next.side && !!next.selected && meshPart(p.name) === next.selected, lines = this.edges(p);
      p.mesh.material = on ? this.lit : p.ghost ? this.ghost : this.solid;
      lines.material = on ? this.litLine : p.ghost ? this.ghostLine : this.line;
      p.mesh.renderOrder = p.ghost ? 2 : 0;
    }
    for (const x of this.extras) {
      x.holder.visible = !next.side;
      if (x.kind === "ghost") continue;
      const on = x.kind === "zone" && x.name === next.selected;
      x.mesh.material = on ? this.lit : this.solid;
      x.lines.material = on ? this.litLine : this.line;
    }
    const tiltTo = g ? 0 : this.rest;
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
    const g = groupOf(this.model, this.view.group);
    return !!g && !g.ghost.includes(mesh) && (g.lines.some((l) => l.order.includes(mesh)) || !!g.with?.[mesh]);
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

  /** 보는 방향 (카메라가 있는 쪽) */
  private direction(): Vector3 {
    const { side } = this.view, g = groupOf(this.model, this.view.group);
    if (!side) return vec(this.model.whole.dir);
    const d = g ? vec(g.dir ?? [1, 0.68, 1]) : vec(this.model.sideDir);
    if (side === "R" && !g?.shared && !g?.book) d.z *= -1;
    return d;
  }
  private matrixOf(p: Piece) { return p.shared ? this.common.matrixWorld : this.legs[p.side].matrixWorld; }

  /** 보이는 것이 칸에 꽉 차는 카메라 자리. keep이면 지금 보는 각도와 확대한 정도를 그대로 둔다 */
  private fit(keep: boolean, tilt: number): Cam {
    const was = this.tilt;
    this.tilt = tilt;
    this.place("L"); this.place("R");
    const pts: Vector3[] = [], v = new Vector3();
    for (const p of this.pieces) if (p.holder.visible) for (let i = 0; i < 8; i++) pts.push(corner(p.box, i, v).add(p.to).applyMatrix4(this.matrixOf(p)).clone());
    for (const x of this.extras) if (x.holder.visible) for (let i = 0; i < 8; i++) pts.push(corner(x.box, i, v).add(x.holder.position).clone());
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
    const c = this.fit(false, this.view.group ? 0 : this.rest);
    if (this.calm) { this.aim(c); this.draw(); } else this.start(c, this.view.group ? 0 : this.rest);
  }

  /** 고른 부품을 가운데로 (작은 부품은 당겨서) */
  focus(key: string) {
    const side = this.view.side;
    const own = this.pieces.find((p) => (p.shared || p.side === side) && p.holder.visible && meshPart(p.name) === key);
    if (!own) return;
    this.stop();
    const b = new Box3(vec(own.box.min).multiplyScalar(M).add(own.to), vec(own.box.max).multiplyScalar(M).add(own.to));
    b.applyMatrix4(this.matrixOf(own));
    const at = b.getCenter(new Vector3()), size = b.getSize(new Vector3()).length();
    const dir = this.camera.position.clone().sub(this.controls.target), now = dir.length();
    const want = Math.min(now, Math.max(0.3, (size / 2 / Math.tan((FOV * Math.PI) / 360)) * 2.2));
    this.touched = true;
    const c = { at, pos: at.clone().addScaledVector(dir.normalize(), want) };
    if (this.calm) { this.aim(c); this.draw(); } else this.start(c, this.tilt);
  }

  /** 화면에서의 자리(px): tip(mm)이 있으면 그 점, 없으면 부품 가운데와 가장자리까지의 거리 */
  spot(mesh: string, side: Side, tip?: Vec): Spot | null {
    const p = this.pieces.find((x) => x.name === mesh && !x.twin && (x.shared || x.side === side));
    if (p) return this.onScreen(p.box, p.off, this.matrixOf(p), tip);
    const own = this.extras.filter((e) => e.name === mesh), x = side === "L" ? own[0] : own[own.length - 1]; // 여러 조는 왼쪽 끝 / 오른쪽 끝
    return x ? this.onScreen(x.box, x.holder.position, new Matrix4(), tip) : null;
  }
  private onScreen(box: Bounds, off: Vector3, m: Matrix4, tip?: Vec): Spot {
    const px = (v: Vector3) => {
      v.add(off).applyMatrix4(m).project(this.camera);
      return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h, z: v.z };
    };
    const at = px(tip ? vec(tip).multiplyScalar(M) : vec(box.min).add(vec(box.max)).multiplyScalar(M / 2)), v = new Vector3();
    let reachX = 0, reachY = 0;
    if (!tip) for (let i = 0; i < 8; i++) {
      const c = px(corner(box, i, v));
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
  private hit(x: number, y: number, near: number): Hit | null {
    const cast = new Raycaster(), at = new Vector2();
    const seen: { mesh: Mesh; ghost: boolean }[] = [...this.pieces.filter((p) => p.holder.visible), ...this.extras.filter((e) => e.holder.visible && e.kind !== "ghost").map((e) => ({ mesh: e.mesh, ghost: false }))];
    const look = (dx: number, dy: number, ghost: boolean) => {
      cast.setFromCamera(at.set(((x + dx) / this.size.w) * 2 - 1, 1 - ((y + dy) / this.size.h) * 2), this.camera);
      return cast.intersectObjects(seen.filter((p) => p.ghost === ghost).map((p) => p.mesh), false)[0] ?? null;
    };
    for (const ghost of [false, true]) {
      for (const r of ghost ? [0] : [0, near / 2, near]) {
        for (let i = 0; i < (r ? 8 : 1); i++) {
          const o = look(r * Math.cos((i * Math.PI) / 4), r * Math.sin((i * Math.PI) / 4), ghost);
          if (!o) continue;
          const e = this.extras.find((k) => k.mesh === o.object);
          if (e?.kind === "zone") return { zone: e.name };
          // 여러 조 가운데 하나를 눌렀다: 그 조의 어느 쪽인지만 가린다
          if (e) return { side: o.point.z - e.z * M >= 0 ? "L" : "R", key: "" };
          const side = o.object.userData.side as Side, name = o.object.userData.name as string;
          return { side: this.model.shared?.(name) ? this.view.side ?? "L" : side, key: meshPart(name) };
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
    for (const p of [...this.pieces, ...this.extras]) for (const g of [p.mesh.geometry, p.lines?.geometry]) if (g && !done.has(g)) { done.add(g); g.dispose(); }
    for (const m of [this.solid, this.ghost, this.lit, this.line, this.ghostLine, this.litLine]) m.dispose();
    this.env.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
