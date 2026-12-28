import { Box3, LineSegments, Matrix4, Mesh, Spherical, Vector3 } from "three";
import { isPane } from "@/lib/finish";
import { areaOf, isInner, isLid, isOwn, isTwin, pieceOfMesh, seeThrough, unitOf, unitOfMesh, unitsOf, type Machine } from "@/lib/machine3d";
import type { Bounds, Vec } from "@/lib/model3d";
import { explode, hullOf, rimsOf, type Part, type Pt } from "@/lib/spread";
import { M, Stage, TOP, corner, edgesOf, vec, type Cam, type Spot } from "./Stage";

/** 지금 보는 것: area가 없으면 전체. selected는 고른 묶음, piece는 그 안의 조각(도면 한 장), bare는 덮개를 벗겼는지, apart는 분해해서 벌려 놓았는지, alone은 고른 묶음만 보는지 */
export type MachineView = { area: string | null; selected: string | null; piece: string | null; bare: boolean; apart: boolean; alone?: boolean; /** 조립한 전체에 같이 달아 볼, 따로 다는 부위 (로더, 살포기) */ on?: string | null };
type Piece = {
  unit: string; part: string | null; mesh: Mesh; lines: LineSegments | null; box: Bounds; /** 이름표가 가리킬 겉면의 한 점 */ tip: Vec; shown: "solid" | "shell" | "ghost" | null;
  /** 속을 가리는 덮개 (이름이 _lid로 끝나는 조각): 속과 같은 도면이지만 따로 움직인다 */
  lid: boolean;
  /** 유리가 든 조각: 속이 비친다 */
  clear: boolean;
  /** 기계에 제자리가 없는 조각 · 오른쪽 짝 (묶음만 벌려 볼 때만 가린다) */
  own: boolean; twin: boolean;
  /** 조립한 전체에서는 겉으로 안 보이는 조각 */
  deep: boolean;
  /** 모형 파일에 적힌 제자리 */
  base: Matrix4;
  /** 겉을 대신하는 점들 (m). 분해할 때 처음 만든다 */
  rims: Vector3[][] | null;
  /** 제자리에서 옮긴 거리 (m): 지금 · 옮기기 시작한 곳 · 갈 곳 */
  off: Vector3; from: Vector3; to: Vector3;
  /** 키운 정도 (제 가운데에서): 지금 · 시작 · 갈 크기. 묶음만 벌려 볼 때 센서 같은 작은 부품이 점으로 보이지 않게 */
  mid: Vector3; big: number; big0: number; big1: number;
};

const HERE = new Matrix4(), GROW = new Vector3();
/** 좌우로 이만큼(m) 비어 있으면 떨어진 두 덩어리로 본다 */
const ROOM = 0.12;
/** 분해했을 때 칸에서 부품이 차지할 몫 */
const SIDE = 0.95;
/** 분해했을 때 처음 방향에서 돌릴 수 있는 각도 (45도). 더 돌리면 한 면에 펼친 부품이 다시 겹친다 */
const TURN = Math.PI / 4;
/** 이름표의 크기(px)를 글자로 어림한다: 한글 한 자가 11px, 한 줄이 14px */
const tagSize = (lines: string[]): Pt => [14 + Math.max(...lines.map((l) => [...l].reduce((a, c) => a + (c > "\u2fff" ? 11 : 6.5), 0))), 10 + 14 * lines.length];
/** 작은 부품을 키울 때: 가장 큰 부품과의 차이를 이만큼 줄이고, 이 배까지만 */
const EVEN = 0.55, MOST = 7;
/** 둥근 관이 12각이라 앞차축·식부부 모형(28도)보다 무딘 모서리는 선을 긋지 않는다 */
const EDGE = 36;

/** 상자 한가운데에 가장 가까운 겉면의 점. 양옆에 하나씩 있어 가운데가 빈 것은 왼쪽 것의 가운데를 본다 */
function tipOf(mesh: Mesh, b: Bounds): Vec {
  const p = mesh.geometry.getAttribute("position"), v = new Vector3(), at = new Vector3(), best = new Vector3();
  const nearest = (box: Box3) => {
    let d = Infinity;
    box.getCenter(at);
    for (let i = 0; i < p.count; i++) {
      const k = v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrix).distanceToSquared(at);
      if (k < d && box.containsPoint(v)) { d = k; best.copy(v); }
    }
    return Math.sqrt(d);
  };
  const all = new Box3(vec(b.min).multiplyScalar(M), vec(b.max).multiplyScalar(M)).expandByScalar(M), half = new Box3();
  if (nearest(all) > all.getSize(new Vector3()).length() * 0.12) {
    const mid = (all.min.z + all.max.z) / 2;
    for (let i = 0; i < p.count; i++) if (v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrix).z > mid) half.expandByPoint(v);
    if (!half.isEmpty()) nearest(half.expandByScalar(M));
  }
  return [best.x / M, best.y / M, best.z / M];
}

/** 기계 전체(이앙기 한 대, 콤바인 예취부): 부위를 고르면 그 부위만 남기고, 고른 묶음은 색으로 보인다 */
export class MachineScene extends Stage {
  private pieces: Piece[] = [];
  private view: MachineView = { area: null, selected: null, piece: null, bare: false, apart: false };
  /** 색으로 보이는 조각. null이면 고른 묶음 전체 */
  private part: string | null = null;
  private later = 0;
  /** 제자리 있는 조각이 하나도 없는 묶음 (수리 키트): 그 부위에 들어가면 보인다 */
  private loose = new Set<string>();
  /** 분해했을 때 이름표의 가운데와 아래쪽 양끝 */
  private tags = new Map<string, Vector3[]>();

  constructor(host: HTMLElement, private machine: Machine, private to: { pick: (unit: string | null, piece?: string | null) => void; frame: () => void; lost: () => void }) {
    super(host, "machine", to);
    this.controls.maxDistance = 45;   // 세로로 긴 휴대폰에서 벌려 놓은 것을 양끝까지 보려면 멀리 서야 한다
    this.camera.near = 0.1;
    this.camera.far = 80;
    this.kit.ghost.opacity = 0.1;
    this.kit.shell.opacity = 0.2;
    this.kit.shellLine.opacity = 0.3;
    this.kit.litLine.transparent = true;
    this.kit.litLine.opacity = 0.45;
    this.controls.addEventListener("start", () => this.leash(this.view.apart));
  }
  /** 분해한 것은 한 면에 펼쳐 놓았으므로 옆에서 보면 다시 겹친다: 겹치기 전까지만 돌아가게 묶는다 */
  private leash(on: boolean) {
    const c = this.controls, s = new Spherical().setFromVector3(this.direction());
    [c.minAzimuthAngle, c.maxAzimuthAngle] = on ? [s.theta - TURN, s.theta + TURN] : [-Infinity, Infinity];
    [c.minPolarAngle, c.maxPolarAngle] = on ? [Math.max(0, s.phi - TURN), Math.min(Math.PI, s.phi + TURN)] : [0, Math.PI];
  }
  protected get ready() { return this.pieces.length > 0; }
  protected get grounded() { return !this.view.area && !this.view.apart && this.pieces.every((p) => p.off.lengthSq() < 1e-8); }
  protected refit() {
    const going = this.moving;   // 벌리는 도중에 칸이 커졌으면 새 자리로 이어서 간다
    if (!going) this.stop();
    this.spread();
    if (going) this.start(this.fit()); else { this.settle(1); this.aim(this.fit()); }
  }

  async load() {
    const found = await this.parts(this.machine.file);
    if (this.gone) return;
    const pieces: Piece[] = [];
    for (const f of found) {
      const unit = unitOfMesh(f.name);
      const of = unitOf(this.machine, unit), part = pieceOfMesh(f.name);
      if (!of || (this.machine.strict && part && !of.pieces?.[part])) continue;   // 이 모델에는 없는 것 (자율주행 장치는 G 모델만, 유압감도 레버는 VP60만)
      const mesh = new Mesh(f.geometry, this.kit.solid);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(f.matrix);
      this.scene.add(mesh);
      pieces.push({ unit, part, lid: isLid(f.name), clear: isPane(f.name), own: isOwn(f.name), twin: isTwin(f.name), deep: isInner(f.name), mesh, lines: null, box: f.box, tip: tipOf(mesh, f.box), shown: "solid", base: f.matrix, rims: null, off: new Vector3(), from: new Vector3(), to: new Vector3(), mid: vec(f.box.min).add(vec(f.box.max)).multiplyScalar(M / 2), big: 1, big0: 1, big1: 1 });
    }
    this.resize();
    this.pieces = pieces;
    this.loose = new Set(this.machine.units.filter((u) => pieces.some((p) => p.unit === u.key) && pieces.every((p) => p.unit !== u.key || p.own)).map((u) => u.key));
    this.show(this.view, false, true);
  }

  protected used() { return this.machine.units.some((u) => isPane(u.key)) ? [...super.used(), this.kit.pane] : super.used(); }

  show(next: MachineView, animate = true, first = false) {
    const was = this.view;
    this.view = next;
    if (!this.pieces.length) return;
    // 그 도면만의 조각이 모형에 없으면 묶음 전체를 색으로 보인다
    this.part = this.pieces.some((p) => p.unit === next.selected && p.part === next.piece) ? next.piece : null;
    // 케이스 속의 축이나 기어를 골랐으면 그 케이스가 비쳐 보이게
    const chosen = unitOf(this.machine, next.selected), inside = !!this.part && !!chosen?.inner?.includes(this.part);
    // 부위 안에서 덮개 속의 것을 고르면 그 덮개가 비쳐 보이게. 덮개가 속을 다 가리는 부위(open)는 처음부터
    const own = areaOf(this.machine, next.area), open = !!own?.open || !!chosen?.inside;
    const through = !next.area && seeThrough(this.machine, next.bare, next.selected), around = own?.around;
    // 따로 다는 것(로더, 델타 크롤러)은 그 부위를 볼 때만: 다 겹쳐 그리면 기본 기계가 안 보인다
    const extras = new Set(this.machine.areas.filter((a) => a.extra && a.key !== next.area && a.key !== chosen?.area && (next.area || (!next.apart && a.key !== next.on))).map((a) => a.key));
    for (const p of this.pieces) {
      const u = unitOf(this.machine, p.unit);
      // 벌려 놓았을 때는 가리는 것이 없으므로 비치게 할 것도, 자리를 알려 줄 것도 없다
      p.shown = next.apart ? (!next.area || u?.area === next.area ? "solid" : null) : next.area
        ? u?.area === next.area ? (!u.cover || p.unit === next.selected ? "solid" : next.bare ? null : open ? "shell" : "solid") : around?.includes(p.unit) ? "shell" : this.machine.around.includes(p.unit) ? "ghost" : null
        : p.unit === next.selected ? "solid" : next.bare && u?.cover ? null : through ? "ghost" : "solid";
      if (u && extras.has(u.area)) p.shown = null;
      if (next.alone) p.shown = p.unit !== next.selected ? (!next.apart && (p.shown === "shell" || (p.shown === "ghost" && !around)) ? p.shown : null) : !next.apart ? (this.part && p.part !== this.part ? "shell" : "solid") : !p.twin && p.part && u?.labels?.[p.part] ? "solid" : null;
      if (p.own && !(next.alone && next.apart) && !(next.area && u?.area === next.area && this.loose.has(p.unit))) p.shown = null;
      if (inside && !next.apart && p.shown === "solid" && p.unit === next.selected && p.part !== this.part) p.shown = "shell";
      if (next.area && !next.apart && p.shown === "solid" && p.unit === chosen?.within) p.shown = "shell";
      // 횡이송축은 묘판과 세로 이송 벨트 뒤에 있어 두 겹 모두 비쳐야 보인다.
      if (next.area === "table" && !next.apart && chosen?.key === "lateral" && p.shown && (p.unit === "tablefeed" || p.unit === "table")) p.shown = "ghost";
      if (p.lid && !next.apart && p.shown === "solid") p.shown = next.bare ? null : !next.alone && p.unit === next.selected && (!this.part || p.part === this.part) ? "shell" : "solid";
      if (p.deep && !next.area && !next.apart && !next.bare && !through && p.unit !== next.selected) p.shown = null;
      p.mesh.visible = !!p.shown;
      p.mesh.renderOrder = p.shown === "solid" ? (p.clear ? 1 : 0) : 2;
      p.mesh.material = p.shown === "solid" && p.unit === next.selected && (!next.alone || this.lit(p)) ? (this.lit(p) ? this.kit.lit : this.kit.near) : p.shown === "solid" ? (p.clear ? this.kit.pane : this.kit.solid) : p.shown ? this.kit[p.shown] : this.kit.ghost;
      if (p.lines) this.dress(p);
    }
    if (first || was.area !== next.area || was.apart !== next.apart || (!next.area && !next.apart && (was.on ?? null) !== (next.on ?? null)) || !!was.alone !== !!next.alone || (next.alone && was.selected !== next.selected)) {
      this.touched = false;
      this.spread();
      const cam = this.fit();
      if (animate) this.start(cam); else { this.stop(); this.settle(1); this.aim(cam); }
    }
    this.draw();
    this.outline();
  }
  /** 벌려 놓을 자리를 정한다: 전체에서는 부위마다 한 덩어리로, 부위 안에서는 묶음끼리 모아서 조각(도면 한 장)마다 */
  private spread() {
    const { area, apart, alone, selected } = this.view;
    for (const p of this.pieces) { p.to.set(0, 0, 0); p.big1 = 1; }
    this.tags.clear();
    if (!apart) return;
    const { right, up } = this.plane(), at = (v: Vector3): Pt => [v.dot(right), v.dot(up)], parts = new Map<string, Part>();
    const own = this.pieces.filter((p) => p.shown);
    if (alone) this.even(own);
    // 한 덩어리로 옮길 것: 전체에서는 부위, 부위에서는 도면 한 장의 조각(존디어는 묶음), 묶음만 볼 때는 떨어져 있는 것마다
    const keyOf = (p: Piece) => (alone ? String(own.indexOf(p)) : !area ? unitOf(this.machine, p.unit)!.area : this.machine.deep ? p.unit : `${p.unit} ${p.part ?? ""}${p.lid ? " lid" : ""}`);
    const groupOf = (p: Piece) => (alone ? p.part! : area ? p.unit : keyOf(p));
    for (const p of own) {
      const key = keyOf(p), shapes = this.edge(p).map((r) => hullOf(r.map(at)));
      parts.set(key, { key, group: groupOf(p), shapes: [...(parts.get(key)?.shapes ?? []), ...shapes] });
    }
    // 이름표: 전체에서는 부위 이름, 부위 안에서는 묶음 이름, 묶음만 볼 때는 부품 이름
    const names = alone ? Object.entries(unitOf(this.machine, selected)?.labels ?? {}).map(([key, name]) => ({ key, name })) : area ? unitsOf(this.machine, area) : this.machine.areas;
    const { to, tag } = explode([...parts.values()], { w: this.size.w * SIDE, h: (this.size.h - TOP) * SIDE, tags: new Map(names.map((n): [string, Pt] => [n.key, tagSize(n.name.split(" · "))])) });
    // 앞뒤 깊이도 한 면으로 모은다: 깊이가 다르면 멀고 가까운 만큼 화면에서 밀려 다시 겹친다
    const dir = this.direction().normalize(), depth = new Map<string, [number, number]>();
    for (const p of own) for (const r of this.edge(p)) for (const v of r) { const d = v.dot(dir), [a, b] = depth.get(keyOf(p)) ?? [d, d]; depth.set(keyOf(p), [Math.min(a, d), Math.max(b, d)]); }
    for (const p of own) { const [x, y] = to.get(keyOf(p))!, [a, b] = depth.get(keyOf(p))!; p.to.addScaledVector(right, x).addScaledVector(up, y).addScaledVector(dir, -(a + b) / 2); }
    for (const [key, { at: [x, y], half: [w, h] }] of tag) {
      this.tags.set(key, [[0, 0], [-w, -h], [w, -h]].map(([a, b]) => right.clone().multiplyScalar(x + a).addScaledVector(up, y + b)));
    }
  }
  /** 분해했을 때 이름표를 붙일 자리(px) */
  tagSpot(key: string): { x: number; y: number } | null {
    const at = this.tags.get(key)?.[0];
    if (!at) return null;
    const v = at.clone().project(this.camera);
    return v.z < 1 ? { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h } : null;
  }
  private rims(p: Piece) {
    return p.rims ??= rimsOf(p.mesh.geometry.getAttribute("position"), p.mesh.geometry.index, p.base.elements, ROOM).map((r) => r.map(vec));
  }
  /** 키운 뒤의 테두리 */
  private edge(p: Piece) { return p.big1 === 1 ? this.rims(p) : this.rims(p).map((r) => r.map((v) => v.clone().sub(p.mid).multiplyScalar(p.big1).add(p.mid))); }
  /** 작은 부품을 키울 크기를 정한다. 같은 부품의 조각들은 같은 배로 */
  private even(own: Piece[]) {
    const size = new Map<string, number>();
    for (const p of own) size.set(p.part!, Math.max(size.get(p.part!) ?? 0, Math.hypot(...p.box.max.map((v, i) => v - p.box.min[i]))));
    const most = Math.max(...size.values());
    for (const p of own) p.big1 = Math.min(MOST, (most / (size.get(p.part!) || most)) ** EVEN);
  }
  private get tall() { return this.size.w < 560 ? 0.66 : 0.8; }
  /** 보는 방향에 나란한 면의 가로와 세로 */
  private plane() {
    const dir = this.direction().normalize(), right = new Vector3(0, 1, 0).cross(dir).normalize();
    return { right, up: dir.clone().cross(right) };
  }
  /** 보는 쪽: 부위는 그 부위의 쪽에서. 따로 다는 것을 달면 그것이 보이는 쪽에서 (살포기는 뒤에 있다) */
  private direction() { return vec((areaOf(this.machine, this.view.area) ?? (this.view.apart ? null : areaOf(this.machine, this.view.on)))?.dir ?? this.machine.dir); }
  private start(cam: Cam) {
    this.leash(false);
    for (const p of this.pieces) { p.from.copy(p.off); p.big0 = p.big; }
    this.glide(cam, (k) => this.settle(k));
  }
  private settle(k: number) {
    for (const p of this.pieces) {
      p.off.lerpVectors(p.from, p.to, k);
      p.big = p.big0 + (p.big1 - p.big0) * k;
      this.place(p);
    }
  }
  private place(p: Piece) {
    const { elements: e } = p.base, at = (i: 0 | 1 | 2) => p.big * e[12 + i] + (1 - p.big) * p.mid.getComponent(i) + p.off.getComponent(i);
    for (const o of [p.mesh, p.lines]) if (o) {
      o.matrix.copy(p.base).scale(GROW.setScalar(p.big)).setPosition(at(0), at(1), at(2));
      o.matrixWorldNeedsUpdate = true;
    }
  }
  private lit(p: Piece) { return p.unit === this.view.selected && (this.part ? p.part === this.part : !this.view.alone); }
  /** 모서리 선은 비치는 것과 고른 것에만: 다 그으면 그림책처럼 보인다 */
  private lined(p: Piece) { return p.shown === "shell" || (p.shown === "solid" && this.lit(p)); }
  private dress(p: Piece) {
    p.lines!.visible = this.lined(p);
    p.lines!.material = p.shown === "shell" ? this.kit.shellLine : this.kit.litLine;
  }
  /** 모서리 선은 보이는 것부터 조금씩 만든다: 한꺼번에 만들면 휴대폰이 한동안 멈춘다 */
  private outline() {
    if (this.later || this.gone) return;
    const todo = this.pieces.filter((p) => this.lined(p) && !p.lines);
    if (!todo.length) return;
    this.later = window.setTimeout(() => {
      this.later = 0;
      if (this.gone) return;
      const until = performance.now() + 12;
      for (const p of todo) {
        p.lines = new LineSegments(edgesOf(p.mesh.geometry, EDGE), this.kit.litLine);
        p.lines.matrixAutoUpdate = false;
        this.place(p);
        this.scene.add(p.lines);
        this.dress(p);
        if (performance.now() > until) break;
      }
      this.draw();
      this.outline();
    }, 16);
  }

  /** 보이는 것(흐린 것은 빼고)이 칸에 꽉 차는 자리. 이름표가 위아래에 놓이므로 위아래를 비운다 */
  private fit(): Cam {
    const pts: Vector3[] = [], v = new Vector3(), { area, apart } = this.view;
    for (const p of this.pieces) {
      if (!p.shown || (p.shown !== "solid" && area)) continue;
      if (apart) for (const r of this.edge(p)) for (const c of r) pts.push(c.clone().add(p.to));
      else for (let i = 0; i < 8; i++) pts.push(corner(p.box, i, v).clone());
    }
    if (apart) pts.push(...[...this.tags.values()].flat());
    return this.frameOn(pts, this.direction(), apart ? SIDE : 0.94, apart ? SIDE : this.tall);
  }
  home() {
    this.touched = false;
    if (this.pieces.length) this.start(this.fit());
  }
  /** 고른 묶음을 가운데로 */
  focus(unit: string, piece?: string | null) {
    const b = new Box3();
    // 좌우나 여러 조로 있는 것은 이쪽(왼쪽) 하나만
    const own = this.pieces.filter((x) => x.unit === unit && x.shown === "solid"), p = (piece && own.find((x) => x.part === piece)) || own[0];
    if (!p) return;
    this.stop();
    const boxOf = (x: Piece) => { const half = vec(x.box.max).multiplyScalar(M).sub(x.mid).multiplyScalar(x.big1), c = x.mid.clone().add(x.to); return new Box3(c.clone().sub(half), c.add(half)); };
    b.copy(boxOf(p));
    if (!piece && p.part) for (const x of own) if (x.part) b.union(boxOf(x));
    this.touched = true;
    this.start(this.closeTo(b));
  }
  /** 묶음의 화면 자리(px): 고른 조각이 있으면 그것, 여럿이면 첫째 */
  spot(unit: string): Spot | null {
    const p = (unit === this.view.selected && this.part && this.pieces.find((x) => x.unit === unit && x.part === this.part)) || this.pieces.find((x) => x.unit === unit);
    return p ? this.onScreen(p.box, p.off, HERE, p.tip) : null;
  }

  protected tapped(x: number, y: number, near: number) {
    const of = (shown: Piece["shown"]) => this.pieces.filter((p) => p.shown === shown).map((p) => p.mesh);
    // 부위만 볼 때 흐리게 보이는 것은 자리를 알려 줄 뿐이라 누를 수 없다 (그 부위의 비쳐 보이는 덮개와 케이스는 된다)
    const here = this.pieces.filter((p) => p.shown === "shell" && unitOf(this.machine, p.unit)?.area === this.view.area).map((p) => p.mesh);
    // 벌려 놓으면 둘레가 비어 있으니 작은 것도 잡히게 더 넓게 봐준다
    const o = this.touch(x, y, this.view.apart ? near * 1.7 : near, this.view.area ? [of("solid"), here] : [of("solid"), of("ghost")]);
    const p = o && this.pieces.find((x) => x.mesh === o.object)!;
    this.to.pick(p ? p.unit : null, p?.part);
  }
  dispose() {
    clearTimeout(this.later);
    super.dispose();
  }
}
