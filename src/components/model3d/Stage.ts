import { Box3, BufferAttribute, BufferGeometry, DirectionalLight, Matrix4, Mesh, PerspectiveCamera, Raycaster, Scene, Sphere, Vector2, Vector3, type InterleavedBufferAttribute } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { edgeLines } from "@/lib/meshEdges";
import { evenNormals } from "@/lib/meshNormals";
import type { Bounds, Vec } from "@/lib/model3d";
import { dropModel, fetchModel } from "@/lib/modelFiles";
import { restEngine, takeEngine, type Engine, type Kit } from "./engine";
import { addFinish } from "./look";
import { FLOOR } from "./ground";
import { SOLID } from "./shade";
import { KEY, rays, type Ray } from "./studio";

export const M = 0.001;             // 모형은 m, 규칙은 mm
const FOV = 28;
const EASE = 550;
/** 멈추면 모을 빛의 수 (느린 기기) · 겹칠 장면의 수 (느린 기기) · 멈추고 기다릴 시간(ms) · 빛을 모으는 데 쓸 시간(ms) */
const RAYS = 48, RAYS_SLOW = 20, FRAMES = 12, FRAMES_SLOW = 6, REST = 140, ENOUGH = 1800;
/** 빛을 모을 때 그림자의 번짐: 넓게 번져야 겹친 그림자의 층이 보이지 않는다 */
const BLUR = 3.5, BLUR_WIDE = 7;
/** 위쪽 단추(보는 자리·처음 각도로)가 차지하는 높이(px): 모형과 번호표는 그 아래에 둔다 */
export const TOP = 52;

export type Spot = { x: number; y: number; reachX: number; reachY: number; shown: boolean };
export type Source = { name: string; geometry: BufferGeometry; matrix: Matrix4; box: Bounds };
export type Cam = { at: Vector3; pos: Vector3 };
type Move = { t0: number; cam: Cam; to: Cam; step?: (k: number) => void };

export const vec = (v: Vec) => new Vector3(...v);
/** 상자의 여덟 꼭짓점 가운데 하나 (m) */
export const corner = (b: Bounds, i: number, v: Vector3) => v.set((i & 1 ? b.max : b.min)[0], (i & 2 ? b.max : b.min)[1], (i & 4 ? b.max : b.min)[2]).multiplyScalar(M);
export function boundsOf(g: BufferGeometry, m: Matrix4): Bounds {
  const b = new Box3().setFromBufferAttribute(g.getAttribute("position") as BufferAttribute).applyMatrix4(m);
  const mm = (v: Vector3): Vec => [v.x / M, v.y / M, v.z / M];
  return { min: mm(b.min), max: mm(b.max) };
}

/** 법선을 면의 넓이로 다시 셈한다 (lib/meshNormals.ts) */
function even(g: BufferGeometry) {
  const p = g.getAttribute("position"), n = g.getAttribute("normal");
  if (!p || !n || !g.index) return;
  const raw = (a: typeof p) => { const mix = a as InterleavedBufferAttribute; return mix.data ? [mix.data.array, mix.data.stride, mix.offset] as const : [(a as BufferAttribute).array, a.itemSize, 0] as const; };
  g.setAttribute("normal", new BufferAttribute(evenNormals(p.count, g.index.array, ...raw(p), ...raw(n), raw(p)[0] instanceof Float32Array ? 0 : 1), 4, true));
}
async function readParts(file: string): Promise<Source[]> {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await fetchModel(file), ""), out: Source[] = [];
  dropModel(file);
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (!(o as Mesh).isMesh) return;
    const geometry = (o as Mesh).geometry as BufferGeometry, matrix = o.matrixWorld.clone();
    even(geometry);
    addFinish(geometry, o.name);
    out.push({ name: o.name, geometry, matrix, box: boundsOf(geometry, matrix) });
  });
  return out;
}
const read = new Map<string, Promise<Source[]>>();

const lines = new WeakMap<BufferGeometry, Map<number, BufferGeometry>>();
/** 모서리 선. 같은 모양은 한 번만 만든다 */
export function edgesOf(g: BufferGeometry, angle: number): BufferGeometry {
  let own = lines.get(g);
  if (!own) lines.set(g, own = new Map());
  let e = own.get(angle);
  if (!e) own.set(angle, e = new BufferGeometry().setAttribute("position", new BufferAttribute(edgeLines(g.getAttribute("position"), g.index, angle), 3)));
  return e;
}

/** 3D 화면이 같이 쓰는 바탕: 빛과 재질, 돌리고 키우기, 누르기, 꽉 차게 맞추기, 부드럽게 옮기기. 무엇을 보일지는 이것을 이어받은 쪽이 정한다 */
export abstract class Stage {
  protected kit: Kit;
  private engine: Engine;
  protected scene = new Scene();
  protected camera = new PerspectiveCamera(FOV, 1, 0.05, 30);
  protected controls: OrbitControls;
  /** 그림자를 만드는 빛: 돌려 볼 때는 사진관의 큰 등, 멈추면 여러 방향을 차례로 */
  private sun = new DirectionalLight();
  /** 사진관 조명이 돌아간 각도. 사진기를 따라 돈다 */
  private yaw = NaN;
  private yawed = 0;
  /** 유리가 든 조각 */
  private panes: Mesh[] = [];
  private resting = 0;
  private stack: { rays: Ray[]; used: number; frames: number; since: number } | null = null;
  /** 지금 보이는 것들의 모습. 달라졌을 때만 그림자를 다시 만든다 */
  private pose = "";
  /** 이어서 그린 앞 장면들 사이의 시간(ms) */
  private gaps: number[] = [];
  private last = 0;
  private stilled = 0;
  private around = new Sphere();
  protected size = { w: 1, h: 1 };
  protected calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  /** 손으로 돌리거나 키웠다: 칸 크기가 바뀌어도 다시 맞추지 않는다 */
  protected touched = false;
  protected gone = false;
  private raf = 0;
  private move: Move | null = null;
  private watch: ResizeObserver;
  /** 그리는 칸은 다음 화면이 이어 쓰므로, 걸어 둔 것을 떠날 때 모두 뗀다 */
  private away = new AbortController();

  /** kit: 재질 한 벌의 이름. lost: 휴대폰이 그리기를 거둬 갔을 때 (다른 앱을 보고 온 뒤 등) */
  constructor(private host: HTMLElement, kit: string, private on: { frame: () => void; lost: () => void }) {
    this.engine = takeEngine();
    this.kit = this.engine.kit(kit);
    const el = this.engine.renderer.domElement;
    this.engine.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(el);
    el.addEventListener("webglcontextlost", () => { if (!this.gone) this.on.lost(); }, { signal: this.away.signal });
    this.scene.environment = this.engine.env;
    this.scene.environmentIntensity = 0.45;   // 비치는 몸통(ghost·shell)만 쓴다. 나머지는 look.ts가 직접 읽는다
    this.sun.castShadow = true;
    this.sun.layers.enable(SOLID);
    this.sun.layers.enable(FLOOR);
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = BLUR;
    this.scene.add(this.sun, this.sun.target, this.engine.ground.group);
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

  /** 다 받아서 보일 것이 있다 */
  protected abstract get ready(): boolean;
  /** 지금 보는 것이 꽉 차는 자리로 맞춘다 (칸 크기가 바뀌었을 때) */
  protected abstract refit(): void;
  /** 누른 자리(px). near는 손가락이 빗나가도 봐줄 거리 */
  protected abstract tapped(x: number, y: number, near: number): void;
  /** 처음 보던 각도로 */
  abstract home(): void;

  /** 이 화면이 처음부터 쓸 재질 */
  protected used() { return [this.kit.solid, this.kit.near, this.kit.lit]; }
  /** 모형을 받는 동안 재질 프로그램을 미리 준비한다: 받은 다음에 하면 그동안 화면이 멈춘다 */
  private async warm() {
    const g = new BufferGeometry();
    for (const [name, size] of [["position", 3], ["normal", 3], ["color", 3], ["finish", 4]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(size * 3), size));
    const own = this.used().map((m) => { const o = new Mesh(g, m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; return o; });
    this.scene.add(...own);
    const { renderer, shade, still } = this.engine, wait = renderer.compileAsync(this.scene, this.camera);
    shade.warm();
    still.warm();
    this.scene.remove(...own);
    await Promise.race([wait, new Promise((done) => setTimeout(done, 4000))]);
    g.dispose();
  }

  protected async parts(file: string): Promise<Source[]> {
    const warm = this.warm();
    let p = read.get(file);
    if (!p) {
      p = readParts(file);
      // 이앙기 전체와 자세한 모형을 오가도 다시 읽지 않게 몇 개만 갖고 있는다
      if (read.size >= 3) read.delete(read.keys().next().value!);
      read.set(file, p);
      p.catch(() => read.delete(file));
    }
    await warm;
    return p;
  }

  /** 점들이 칸에 꽉 차는 카메라 자리. 번호표와 위쪽 단추 자리(padX, padY 밖)를 남긴다 */
  protected frameOn(pts: Vector3[], dir: Vector3, padX: number, padY = 0.92): Cam {
    dir.normalize();
    const right = new Vector3(0, 1, 0).cross(dir).normalize(), up = dir.clone().cross(right);
    const span = (a: Vector3) => { let lo = Infinity, hi = -Infinity; for (const p of pts) { const d = p.dot(a); lo = Math.min(lo, d); hi = Math.max(hi, d); } return [lo, hi]; };
    const [x0, x1] = span(right), [y0, y1] = span(up), [z0, z1] = span(dir);
    const at = right.clone().multiplyScalar((x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2).addScaledVector(dir, (z0 + z1) / 2);
    const tv = Math.tan((FOV * Math.PI) / 360), th = tv * this.camera.aspect, free = 1 - TOP / this.size.h;
    let far = 0.2;
    for (const p of pts) {
      const q = p.clone().sub(at), z = q.dot(dir);
      far = Math.max(far, z + Math.abs(q.dot(right)) / (th * padX), z + Math.abs(q.dot(up)) / (tv * padY * free));
    }
    at.addScaledVector(up, (1 - free) * tv * far);
    return { at, pos: at.clone().addScaledVector(dir, far) };
  }
  /** 이 상자를 가운데로, 지금 보는 각도 그대로 (작은 것은 당겨서) */
  protected closeTo(b: Box3): Cam {
    const at = b.getCenter(new Vector3()), size = b.getSize(new Vector3()).length();
    const dir = this.looking(), now = dir.length();
    const want = Math.min(now, Math.max(0.3, (size / 2 / Math.tan((FOV * Math.PI) / 360)) * 2.2));
    return { at, pos: at.clone().addScaledVector(dir.normalize(), want) };
  }
  /** 보는 곳에서 카메라까지 */
  protected looking() { return this.camera.position.clone().sub(this.controls.target); }
  protected aim(c: Cam) {
    this.controls.target.copy(c.at);
    this.camera.position.copy(c.pos);
    this.camera.lookAt(c.at);
  }
  /** 부드럽게 옮긴다. step은 0→1로 가는 동안 같이 움직일 것 */
  protected glide(to: Cam, step?: (k: number) => void) {
    if (this.calm) { this.move = null; step?.(1); this.aim(to); this.draw(); return; }
    this.move = { t0: performance.now(), cam: { at: this.controls.target.clone(), pos: this.camera.position.clone() }, to, step };
    this.draw();
  }
  /** 옮기던 것을 그 자리에서 끝낸다 (카메라는 지금 자리에 둔다) */
  protected stop() {
    const m = this.move;
    this.move = null;
    m?.step?.(1);
  }
  get moving() { return !!this.move; }
  get box() { return this.size; }

  /** 화면에서의 자리(px): tip(mm)이 있으면 그 점, 없으면 상자 가운데와 가장자리까지의 거리 */
  protected onScreen(box: Bounds, off: Vector3, m: Matrix4, tip?: Vec): Spot {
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

  private tapping(el: HTMLElement) {
    let down: { x: number; y: number; t: number } | null = null, many = false;
    const o = { signal: this.away.signal };
    el.addEventListener("pointerdown", (e) => { many = !e.isPrimary; down = e.isPrimary ? { x: e.clientX, y: e.clientY, t: Date.now() } : null; }, o);
    el.addEventListener("pointerup", (e) => {
      if (!down || many || Date.now() - down.t > 600 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
      const r = el.getBoundingClientRect();
      this.tapped(e.clientX - r.left, e.clientY - r.top, e.pointerType === "mouse" ? 4 : 14);
    }, o);
  }
  /** 누른 자리의 것: 바로 밑에 없으면 손가락 둘레를 살핀다. 비쳐 보이는 것(뒤 묶음)은 다른 것이 없을 때만, 바로 밑에서만 */
  protected touch(x: number, y: number, near: number, groups: Mesh[][]) {
    const cast = new Raycaster(), at = new Vector2();
    for (const [n, meshes] of groups.entries()) for (const r of n ? [0] : [0, near / 2, near]) for (let i = 0; i < (r ? 8 : 1); i++) {
      const dx = r * Math.cos((i * Math.PI) / 4), dy = r * Math.sin((i * Math.PI) / 4);
      cast.setFromCamera(at.set(((x + dx) / this.size.w) * 2 - 1, 1 - ((y + dy) / this.size.h) * 2), this.camera);
      const hit = cast.intersectObjects(meshes, false)[0];
      if (hit) return hit;
    }
    return null;
  }

  protected resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h || (w === this.size.w && h === this.size.h)) return;
    this.size = { w, h };
    this.engine.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.ready && !this.touched) this.refit();
    this.draw();
  }

  draw() { this.wake(); if (!this.raf && !this.gone) this.raf = requestAnimationFrame(this.tick); }
  private tick = () => {
    this.raf = 0;
    if (this.gone) return;
    const m = this.move;
    if (m) {
      const t = Math.min(1, (performance.now() - m.t0) / EASE), k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      m.step?.(k);
      this.aim({ at: m.cam.at.clone().lerp(m.to.at, k), pos: m.cam.pos.clone().lerp(m.to.pos, k) });
      if (t >= 1) this.move = null;
      this.draw();
    } else this.controls.update();
    this.render(this.pace());
    this.on.frame();
    if (!this.move && this.ready && this.engine.still.able) this.resting = window.setTimeout(this.settleDown, REST);
  };
  /** 화소의 자리를 한 칸 안에서 조금 옮긴다 */
  private shift(n: number) {
    const { w, h } = this.size, px = 1 / this.engine.renderer.getPixelRatio();
    this.camera.setViewOffset(w, h, (((n * 0.7548776662) % 1) - 0.5) * px, (((n * 0.5698402909) % 1) - 0.5) * px, w, h);
  }
  /** 겹쳐 그리던 것을 그만둔다 */
  private wake() {
    clearTimeout(this.resting);
    if (!this.stack) return;
    this.stack = null;
    this.camera.clearViewOffset();
    this.engine.shared.uFine.value = 0;
    this.engine.ground.fine(false);
    this.sun.shadow.radius = BLUR;
    this.yaw = NaN;
  }
  /** 멈춰 있으면 사방의 빛을 하나씩 비추어 모은 뒤(화면은 그대로), 그 빛으로 그린 장면을 겹치며 스며들듯 바꾼다 */
  private settleDown = () => {
    if (this.gone || this.raf || this.move) return;
    const { renderer, still, slow, shared, ground } = this.engine, all = rays(slow ? RAYS_SLOW : RAYS), frames = slow ? FRAMES_SLOW : FRAMES;
    const s = this.stack = { rays: all, used: 0, frames: 0, since: performance.now() };
    const step = () => {
      this.raf = 0;
      if (this.gone || this.stack !== s) return;
      if (s.used < all.length && (s.used < RAYS_SLOW || performance.now() - s.since < ENOUGH)) {
        if (!s.used) { still.clear(); ground.clear(); this.sun.shadow.radius = BLUR_WIDE; }
        for (let i = slow ? 1 : 2; i && s.used < all.length; i--) {
          const { dir, color } = all[s.used++];
          this.light(dir, color);
          renderer.shadowMap.needsUpdate = true;
          for (const m of this.panes) m.castShadow = s.used % 4 === 0;   // 유리는 빛을 조금만 가린다: 캐빈 속 좌석이 보이게
          this.shift(s.used);
          still.gather(this.scene, this.camera);
          ground.gather(this.scene);
        }
      } else {
        if (!s.frames) {   // 처음 장면은 화면에 있는 것과 같다 (그린 것은 화면에 넘기면 지워지므로 다시 그린다)
          this.sun.shadow.radius = BLUR;
          this.camera.clearViewOffset();
          this.yaw = NaN;
          this.render(false);
          still.begin();
          shared.uFine.value = 1;
          ground.fine(true, all.slice(0, s.used).reduce((a, r) => a + r.dir.y * r.color[1], 0) / s.used);
        }
        const k = ++s.frames / frames;
        this.shift(s.frames);
        renderer.render(this.scene, this.camera);
        still.put(k * k * (3 - 2 * k));
        if (s.frames >= frames) { this.wake(); return; }
      }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  };

  /** 바닥을 깔지: 기계가 제 모습으로 서 있을 때만 */
  protected get grounded() { return false; }
  /** 돌리는 동안 버벅이는 기기에서는 움직일 때만 가볍게 그리고, 멈추면 제대로 그린다. true면 가볍게 */
  private pace() {
    const now = performance.now(), gap = now - this.last, e = this.engine;
    this.last = now;
    if (gap > 250) { this.gaps = []; return false; }
    this.gaps.push(gap);
    if (this.gaps.length > 9) this.gaps.shift();
    if (!e.slow && this.gaps.length === 9 && [...this.gaps].sort((a, b) => a - b)[4] > 38) e.slow = true;
    if (!e.slow) return false;
    clearTimeout(this.stilled);
    this.stilled = window.setTimeout(() => { this.last = 0; this.draw(); }, 160);
    return true;
  }
  private render(light: boolean) {
    const { renderer, shade, ground } = this.engine, { solid, lit, near, pane } = this.kit, own: Mesh[] = [];
    this.panes = [];
    let pose = this.grounded ? "g" : "";
    this.scene.updateMatrixWorld();
    this.scene.traverseVisible((o) => {
      const m = o as Mesh;
      if (!m.isMesh || (m.material !== solid && m.material !== lit && m.material !== near)) { if (m.isMesh) m.layers.disable(SOLID); if (m.material === pane) { m.castShadow = false; this.panes.push(m); } return; }
      own.push(m);
      const e = m.matrixWorld.elements;
      pose += `${m.id},${e[12].toFixed(4)},${e[13].toFixed(4)},${e[14].toFixed(4)};`;
    });
    if (pose !== this.pose) {
      this.pose = pose;
      const all = new Box3(), one = new Box3();
      for (const m of own) {
        m.layers.enable(SOLID);
        m.castShadow = m.receiveShadow = true;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        all.union(one.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld));
      }
      all.getBoundingSphere(this.around);
      this.yaw = NaN;
      ground.group.visible = this.grounded && own.length > 0;
      if (ground.group.visible) ground.update(this.scene, all);
    }
    this.follow(light);
    const ratio = light ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    if (light || !own.length) shade.skip(); else shade.update(this.scene, this.camera, this.around.radius * 0.075);
    renderer.render(this.scene, this.camera);
  }
  /** 사진관 조명을 사진기 쪽으로 돌린다. 느린 기기에서 돌리는 동안은 반사만 따라오고 그림자는 멈춘 뒤에 */
  private follow(light: boolean) {
    const { shared, renderer, ground } = this.engine, v = this.looking(), flat = Math.hypot(v.x, v.z), { center, radius } = this.around;
    // 거의 바로 위에서 내려다보면 방향이 휙휙 바뀐다: 그때는 있던 자리에 둔다
    const yaw = flat < v.length() * 0.05 ? (Number.isNaN(this.yaw) ? this.yawed : this.yaw) : Math.atan2(-v.z, v.x);
    this.yawed = yaw;
    shared.uTurn.value.set(Math.cos(yaw), Math.sin(yaw));
    shared.uAbout.value.set(center.x, center.y, center.z, 0.36 / (radius || 1));
    // 옆에서 보면 큰 등이 판에 길게 비쳐 멋있지만, 내려다보면 넓은 판이 통째로 하얘진다
    const down = Math.min(1, Math.max(0, (v.y / (v.length() || 1) - 0.17) / 0.33));
    shared.uGlare.value = 0.3 * down * down * (3 - 2 * down);
    renderer.toneMappingExposure = 1 - 0.8 * shared.uGlare.value;
    shared.uStand.value.set(ground.group.position.y, ground.group.visible ? 1 / (radius || 1) : 0);
    // 조금씩 도는 동안에는 두세 장면에 한 번만: 그림자를 다시 만드는 값이 든다
    const by = Math.abs(yaw - this.yaw);
    if (Math.min(by, 2 * Math.PI - by) < 0.05 || (light && !Number.isNaN(this.yaw))) return;
    this.yaw = yaw;
    this.light(KEY.dir, KEY.color);
    renderer.shadowMap.needsUpdate = true;
  }
  /** 빛 하나를 보이는 것에 딱 맞춘다: 비추는 넓이가 좁을수록 그림자가 또렷하다 */
  private light(dir: Vector3, color: [number, number, number]) {
    const { center, radius } = this.around, s = this.sun.shadow, c = s.camera, { x, y } = this.engine.shared.uTurn.value;
    this.sun.target.position.copy(center);
    this.sun.position.set(dir.x * x + dir.z * y, dir.y, dir.z * x - dir.x * y).multiplyScalar(radius * 2).add(center);
    this.sun.color.setRGB(...color);
    Object.assign(c, { left: -radius, right: radius, top: radius, bottom: -radius, near: radius * 0.9, far: radius * 3.2 });
    c.updateProjectionMatrix();
    s.normalBias = radius * 0.004;
    s.bias = -0.0004;
    this.sun.updateMatrixWorld();
    this.sun.target.updateMatrixWorld();
  }

  dispose() {
    this.gone = true;
    this.engine.ground.group.removeFromParent();
    cancelAnimationFrame(this.raf);
    clearTimeout(this.stilled);
    this.wake();
    this.watch.disconnect();
    this.controls.dispose();
    const done = new Set<BufferGeometry>();
    this.scene.traverse((o) => { const g = (o as Mesh).geometry as BufferGeometry | undefined; if (g && !done.has(g)) { done.add(g); g.dispose(); } });
    this.away.abort();
    this.engine.renderer.domElement.remove();
    restEngine(this.engine);
  }
}
