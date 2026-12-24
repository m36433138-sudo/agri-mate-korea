import { Box3, LineSegments, Matrix4, Mesh, Vector3 } from "three";
import { areaOf, seeThrough, unitOf, unitOfMesh, type Machine } from "@/lib/machine3d";
import type { Bounds, Vec } from "@/lib/model3d";
import { M, Stage, corner, edgesOf, vec, type Cam, type Spot } from "./Stage";

/** 지금 보는 것: area가 없으면 전체. selected는 고른 묶음, bare는 덮개를 벗겼는지 */
export type MachineView = { area: string | null; selected: string | null; bare: boolean };
type Piece = { unit: string; mesh: Mesh; lines: LineSegments | null; box: Bounds; /** 이름표가 가리킬 겉면의 한 점 */ tip: Vec; shown: "solid" | "shell" | "ghost" | null };

const HERE = new Matrix4(), NOWHERE = new Vector3();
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
  private view: MachineView = { area: null, selected: null, bare: false };
  private later = 0;

  constructor(host: HTMLElement, private machine: Machine, private to: { pick: (unit: string | null) => void; frame: () => void; lost: () => void }) {
    super(host, "machine", to);
    this.controls.maxDistance = 18;   // 세로로 긴 휴대폰에서는 기계 양끝까지 보려면 멀리 서야 한다
    this.kit.ghost.opacity = 0.1;
    this.kit.line.opacity = 0.5;
    this.kit.shell.opacity = 0.2;
    this.kit.shellLine.opacity = 0.3;
    this.kit.litLine.transparent = true;
    this.kit.litLine.opacity = 0.45;
  }
  protected get ready() { return this.pieces.length > 0; }
  protected refit() { this.aim(this.fit()); }

  async load() {
    const found = await this.parts(this.machine.file);
    if (this.gone) return;
    for (const f of found) {
      const unit = unitOfMesh(f.name);
      if (!unitOf(this.machine, unit)) continue;   // 이 모델에는 없는 것 (자율주행 장치는 G 모델만)
      const mesh = new Mesh(f.geometry, this.kit.paint);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(f.matrix);
      this.scene.add(mesh);
      this.pieces.push({ unit, mesh, lines: null, box: f.box, tip: tipOf(mesh, f.box), shown: "solid" });
    }
    this.resize();
    this.show(this.view, false, true);
  }

  show(next: MachineView, animate = true, first = false) {
    const was = this.view;
    this.view = next;
    if (!this.pieces.length) return;
    const through = !next.area && seeThrough(this.machine, next.bare, next.selected), around = areaOf(this.machine, next.area)?.around;
    for (const p of this.pieces) {
      const u = unitOf(this.machine, p.unit);
      p.shown = next.area
        ? u?.area === next.area ? "solid" : around?.includes(p.unit) ? "shell" : this.machine.around.includes(p.unit) ? "ghost" : null
        : p.unit === next.selected ? "solid" : next.bare && u?.cover ? null : through ? "ghost" : "solid";
      p.mesh.visible = !!p.shown;
      p.mesh.renderOrder = p.shown === "solid" ? 0 : 2;
      const on = p.shown === "solid" && p.unit === next.selected;
      p.mesh.material = on ? this.kit.lit : p.shown === "solid" ? this.kit.paint : p.shown ? this.kit[p.shown] : this.kit.ghost;
      if (p.lines) this.dress(p);
    }
    if (first || was.area !== next.area) {
      this.touched = false;
      const cam = this.fit();
      if (animate) this.glide(cam); else { this.stop(); this.aim(cam); }
    }
    this.draw();
    this.outline();
  }
  private dress(p: Piece) {
    p.lines!.visible = p.shown === "solid" || p.shown === "shell";
    p.lines!.material = p.shown === "shell" ? this.kit.shellLine : p.unit === this.view.selected ? this.kit.litLine : this.kit.line;
  }
  /** 모서리 선은 보이는 것부터 조금씩 만든다: 한꺼번에 만들면 휴대폰이 한동안 멈춘다 */
  private outline() {
    if (this.later || this.gone) return;
    const todo = this.pieces.filter((p) => (p.shown === "solid" || p.shown === "shell") && !p.lines);
    if (!todo.length) return;
    this.later = window.setTimeout(() => {
      this.later = 0;
      if (this.gone) return;
      const until = performance.now() + 12;
      for (const p of todo) {
        p.lines = new LineSegments(edgesOf(p.mesh.geometry, EDGE), this.kit.line);
        p.lines.matrixAutoUpdate = false;
        p.lines.matrix.copy(p.mesh.matrix);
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
    const pts: Vector3[] = [], v = new Vector3(), area = areaOf(this.machine, this.view.area);
    for (const p of this.pieces) if (p.shown && (p.shown === "solid" || !area)) for (let i = 0; i < 8; i++) pts.push(corner(p.box, i, v).clone());
    return this.frameOn(pts, vec(area ? area.dir : this.machine.dir), 0.94, this.size.w < 560 ? 0.66 : 0.8);
  }
  home() {
    this.touched = false;
    if (this.pieces.length) this.glide(this.fit());
  }
  /** 고른 묶음을 가운데로 */
  focus(unit: string) {
    const b = new Box3();
    // 좌우나 여러 조로 있는 것은 이쪽(왼쪽) 하나만
    const p = this.pieces.find((x) => x.unit === unit && x.shown === "solid");
    if (!p) return;
    this.stop();
    b.set(vec(p.box.min).multiplyScalar(M), vec(p.box.max).multiplyScalar(M));
    this.touched = true;
    this.glide(this.closeTo(b));
  }
  /** 묶음의 화면 자리(px): 여럿이면 보이는 것 가운데 첫째 */
  spot(unit: string): Spot | null {
    const p = this.pieces.find((x) => x.unit === unit);
    return p ? this.onScreen(p.box, NOWHERE, HERE, p.tip) : null;
  }

  protected tapped(x: number, y: number, near: number) {
    const of = (shown: Piece["shown"]) => this.pieces.filter((p) => p.shown === shown).map((p) => p.mesh);
    // 부위만 볼 때 흐리게 보이는 것은 자리를 알려 줄 뿐이라 누를 수 없다
    const o = this.touch(x, y, near, this.view.area ? [of("solid")] : [of("solid"), of("ghost")]);
    this.to.pick(o ? this.pieces.find((p) => p.mesh === o.object)!.unit : null);
  }
  dispose() {
    clearTimeout(this.later);
    super.dispose();
  }
}
