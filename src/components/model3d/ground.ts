import { AddEquation, CustomBlending, Group, HalfFloatType, LinearFilter, Mesh, MeshBasicMaterial, MeshDepthMaterial, MeshLambertMaterial, OneFactor, OrthographicCamera, PlaneGeometry, ShaderMaterial, ShadowMaterial, Vector2, WebGLRenderTarget, type Box3, type Scene, type WebGLRenderer } from "three";
import { SOLID } from "./shade";

/** 바닥이 받는 빛을 모을 때만 보이는 층 */
export const FLOOR = 2;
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
  private sun = new ShadowMaterial({ color: "#101827", opacity: 0.12 });
  private pool = new MeshBasicMaterial({ color: "#0b1220", transparent: true, opacity: 0.85, depthWrite: false, alphaMap: null });
  private plane = new PlaneGeometry(1, 1);
  private pad: Mesh = new Mesh(this.plane, this.sun);
  private dim = new Mesh(this.plane, this.pool);
  private sheet = new Mesh(this.plane, this.soft);
  private eye = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, -1, 1);

  /** 여러 방향의 빛을 하나씩 비추며 바닥이 받는 빛을 위에서 본 그림에 모은다 */
  private light = new WebGLRenderTarget(SIZE, SIZE, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private white = new MeshLambertMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor });
  private above = new OrthographicCamera(-1, 1, 1, -1, 0, 2);
  /** 모은 빛이 닿지 않은 만큼 어둡게 */
  private caught: ShaderMaterial;

  constructor(private renderer: WebGLRenderer) {
    this.caught = new ShaderMaterial({
      uniforms: { map: { value: this.light.texture }, full: { value: 1 }, view: { value: new Vector2(1, 1) } }, transparent: true, depthWrite: false,
      vertexShader: "varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */`uniform sampler2D map; uniform float full; uniform vec2 view; varying vec2 at;
        // 밝은 가장자리일수록 넓게 번지게 읽는다: 한 방향씩 비춘 그림자의 층이 보이지 않고, 바퀴가 닿은 곳은 또렷하다
        float lit(float r) {
          vec2 s = vec2(0.0);
          for (int i = 0; i < 24; i++) { float k = float(i) + 0.5, a = k * 2.39996; s += texture2D(map, at + 0.5 + sqrt(k / 24.0) * r * vec2(cos(a), sin(a))).ga; }
          return s.y > 0.5 ? clamp(s.x / s.y * 3.14159 / full, 0.0, 1.0) : 1.0;
        }
        void main() {
          float wide = lit(0.045), got = mix(lit(0.008), wide, smoothstep(0.15, 0.6, wide));
          // 칸의 가장자리에서 그늘이 뚝 잘려 보이지 않게
          vec2 side = min(gl_FragCoord.xy, view - gl_FragCoord.xy) / view.y;
          gl_FragColor = vec4(0.03, 0.035, 0.045, 0.9 * clamp(1.0 - got * 1.05, 0.0, 1.0) * (1.0 - smoothstep(0.2, 0.46, length(at))) * smoothstep(0.0, 0.14, min(side.x, side.y)));
        }`,
    });
    // 가까울수록 짙게: 바닥에서 본 거리를 투명도로 적는다
    this.near.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );", "gl_FragColor = vec4( vec3( 0.0 ), pow( 1.0 - fragCoordZ, 2.2 ) );"); };
    this.pool.map = this.a.texture;
    for (const m of [this.pad, this.dim]) { m.rotation.x = -Math.PI / 2; m.renderOrder = -1; this.group.add(m); }
    this.dim.rotation.set(-Math.PI / 2, 0, 0);
    this.pad.receiveShadow = true;
    this.pad.layers.enable(FLOOR);
    this.sun.depthWrite = false;
    this.group.visible = false;
  }
  clear() { const r = this.renderer; r.setRenderTarget(this.light); r.clear(); r.setRenderTarget(null); }
  /** 지금 비추는 빛 하나를 보탠다 (그림자는 방금 만든 것을 쓴다) */
  gather(scene: Scene) {
    if (!this.group.visible) return;
    const r = this.renderer, c = this.above, { x: w, y: d } = this.pad.scale, at = this.group.position, env = scene.environment, auto = r.autoClear;
    Object.assign(c, { left: -w / 2, right: w / 2, top: d / 2, bottom: -d / 2 });
    c.position.set(at.x, at.y + 1, at.z);
    c.up.set(0, 0, -1);
    c.lookAt(at.x, at.y, at.z);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    c.layers.set(FLOOR);
    scene.overrideMaterial = this.white;
    scene.environment = null;
    r.autoClear = false;
    r.setRenderTarget(this.light);
    r.render(scene, c);
    r.setRenderTarget(null);
    r.autoClear = auto;
    scene.overrideMaterial = null;
    scene.environment = env;
  }
  /** full: 가리는 것이 없을 때 바닥이 받는 빛. 빛을 다 모았으면 그 빛으로, 아니면 해의 그림자와 닿는 곳의 그늘로 */
  fine(on: boolean, full = 1) { const u = this.caught.uniforms; u.full.value = full; this.renderer.getDrawingBufferSize(u.view.value); this.dim.visible = !on; this.pad.material = on ? this.caught : this.sun; }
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
    for (const t of [this.a, this.b, this.light]) t.dispose();
    for (const m of [this.near, this.soft, this.sun, this.pool, this.caught, this.white]) m.dispose();
    this.plane.dispose();
  }
}
