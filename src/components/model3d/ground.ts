import { Group, LinearFilter, Mesh, MeshBasicMaterial, MeshDepthMaterial, OrthographicCamera, PlaneGeometry, ShaderMaterial, ShadowMaterial, WebGLRenderTarget, type Box3, type Scene, type WebGLRenderer } from "three";
import { SOLID } from "./shade";

const SIZE = 512;
const blur = () => new ShaderMaterial({
  uniforms: { map: { value: null }, by: { value: [0, 0] } }, depthTest: false, depthWrite: false,
  vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: "uniform sampler2D map; uniform vec2 by; varying vec2 at; void main() { float s = 0.0, w = 0.0; for (int i = -6; i <= 6; i++) { float k = exp(-float(i * i) / 18.0); s += texture2D(map, at + by * float(i)).a * k; w += k; } gl_FragColor = vec4(0.0, 0.0, 0.0, s / w); }",
});

/** 바닥: 해가 만든 그림자와, 땅에 가까운 것일수록 짙은 그늘. 기계가 공중에 뜬 장난감처럼 보이지 않게 한다 */
export class Ground {
  readonly group = new Group();
  private a = new WebGLRenderTarget(SIZE, SIZE, { minFilter: LinearFilter, magFilter: LinearFilter });
  private b = new WebGLRenderTarget(SIZE, SIZE, { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private below = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private near = new MeshDepthMaterial({ depthTest: false, depthWrite: false });
  private soft = blur();
  private sun = new ShadowMaterial({ color: "#101827", opacity: 0.3 });
  private pool = new MeshBasicMaterial({ color: "#0b1220", transparent: true, opacity: 0.85, depthWrite: false, alphaMap: null });
  private plane = new PlaneGeometry(1, 1);
  private pad = new Mesh(this.plane, this.sun);
  private dim = new Mesh(this.plane, this.pool);
  private sheet = new Mesh(this.plane, this.soft);
  private stacked = false;
  private eye = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, -1, 1);

  constructor(private renderer: WebGLRenderer) {
    // 가까울수록 짙게: 바닥에서 본 거리를 투명도로 적는다
    this.near.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );", "gl_FragColor = vec4( vec3( 0.0 ), pow( 1.0 - fragCoordZ, 2.2 ) );"); };
    this.pool.map = this.a.texture;
    for (const m of [this.pad, this.dim]) { m.rotation.x = -Math.PI / 2; m.renderOrder = -1; this.group.add(m); }
    this.dim.rotation.set(-Math.PI / 2, 0, 0);
    this.pad.receiveShadow = true;
    this.sun.depthWrite = false;
    this.group.visible = false;
  }
  /** 겹쳐 찍는 동안은 닿는 곳의 그늘(pool) 없이 진짜 그림자만 모은다 */
  fine(on: boolean) { this.stacked = on; this.dim.visible = !on; }
  /** 낮게 누운 빛일수록 바닥에 주는 빛이 적으니 그림자도 옅다 */
  under(height: number) { this.sun.opacity = this.stacked ? Math.min(1, 1.15 * height) : 0.3; }
  /** 보이는 것(box) 밑에 놓고 그늘을 다시 만든다 */
  update(scene: Scene, box: Box3) {
    const w = (box.max.x - box.min.x) * 1.35, d = (box.max.z - box.min.z) * 1.35, h = (box.max.y - box.min.y) * 0.42;
    const x = (box.min.x + box.max.x) / 2, z = (box.min.z + box.max.z) / 2, y = box.min.y, r = this.renderer, c = this.below;
    this.group.position.set(x, y, z);
    this.dim.scale.set(w, d, 1);
    this.dim.position.y = 0.002;
    this.pad.scale.set(w * 3, d * 3, 1);
    // 땅속에서 올려다본 그림
    Object.assign(c, { left: -w / 2, right: w / 2, top: d / 2, bottom: -d / 2, near: 0, far: h });
    c.position.set(x, y - 0.001, z);
    c.up.set(0, 0, 1);
    c.lookAt(x, y + 1, z);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    c.layers.set(SOLID);
    const was = scene.background, auto = r.shadowMap.autoUpdate, need = r.shadowMap.needsUpdate;
    r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false;
    scene.background = null;
    scene.overrideMaterial = this.near;
    r.setRenderTarget(this.a);
    r.clear();
    r.render(scene, c);
    scene.overrideMaterial = null;
    scene.background = was;
    this.sheet.material = this.soft;
    for (const k of [3.2, 1.4]) for (const [from, to, by] of [[this.a, this.b, [k / SIZE, 0]], [this.b, this.a, [0, k / SIZE]]] as const) {
      this.soft.uniforms.map.value = from.texture;
      this.soft.uniforms.by.value = by;
      r.setRenderTarget(to);
      r.clear();
      r.render(this.sheet, this.eye);
    }
    r.setRenderTarget(null);
    r.shadowMap.autoUpdate = auto;
    r.shadowMap.needsUpdate = need;
  }
  dispose() {
    for (const t of [this.a, this.b]) t.dispose();
    for (const m of [this.near, this.soft, this.sun, this.pool]) m.dispose();
    this.plane.dispose();
  }
}
