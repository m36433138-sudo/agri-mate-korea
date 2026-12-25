import {
  DepthTexture, LinearFilter, Mesh, MeshNormalMaterial, NearestFilter, NoBlending, OrthographicCamera, PlaneGeometry, RawShaderMaterial, GLSL3, UnsignedIntType, Vector2, WebGLRenderTarget,
  type PerspectiveCamera, type Scene, type WebGLRenderer,
} from "three";
import type { Shared } from "./look";

/** 속이 보이지 않는(그림자가 지는) 것만 모아 두는 층 */
export const SOLID = 1;

const VERT = /* glsl */`in vec3 position; out vec2 at; void main() { at = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const HEAD = /* glsl */`
precision highp float; precision highp sampler2D;
in vec2 at; out vec4 color;
uniform sampler2D depth; uniform vec2 px; uniform vec2 lens; uniform vec2 range;
float deep(vec2 p) { float d = texture(depth, p).r; return range.x * range.y / (range.y - d * (range.y - range.x)); }
`;
/** 둘레의 점들이 이 면보다 앞으로 나와 있는 만큼 어둡게. 넓은 둘레(기계의 속)와 좁은 둘레(부품이 맞닿은 틈)를 같이 본다 */
const NOOK = /* glsl */`${HEAD}
uniform sampler2D facing; uniform float reach; uniform float focal;
vec3 spot(vec2 p) { float z = deep(p); return vec3((p * 2.0 - 1.0) * lens * z, -z); }
void main() {
  float d = texture(depth, at).r;
  if (d >= 1.0) { color = vec4(1.0, 0.5, 0.0, 1.0); return; }
  vec3 p = spot(at), n = normalize(texture(facing, at).xyz * 2.0 - 1.0);
  ivec2 c = ivec2(gl_FragCoord.xy) & 3;
  float turn = float((c.x * 5 + c.y * 7 + ((c.x ^ c.y) & 1) * 6) & 15) / 16.0 * 6.2832, dark = 0.0;
  for (int i = 0; i < COUNT; i++) {
    float k = (float(i) + 0.5) / float(COUNT), a = turn + k * 6.2832 * 5.0;
    bool wide = (i & 1) == 0;
    float r = wide ? reach : reach * 0.22, w = min(focal * r / -p.z, 0.16);
    vec2 q = at + vec2(cos(a), sin(a)) * vec2(px.x / px.y, 1.0) * w * k;
    vec3 v = spot(q) - p;
    float v2 = dot(v, v), f = max(0.0, 1.0 - v2 / (r * r));
    dark += f * f * max(0.0, dot(v, n) - 0.0015 * -p.z) / sqrt(v2 + 1e-7) * (wide ? 1.0 : 0.9);
  }
  float open = clamp(1.0 - dark * 4.2 / float(COUNT), 0.0, 1.0);
  // 모서리: 양옆의 면이 서로 벌어지면 튀어나온 곳
  float bend = 0.0;
  for (int i = 0; i < 2; i++) {
    vec2 o = i == 0 ? vec2(px.x, 0.0) : vec2(0.0, px.y);
    float z0 = deep(at - o), z1 = deep(at + o), z = -p.z;
    if (abs(z0 - z) > 0.012 * z || abs(z1 - z) > 0.012 * z) continue;
    vec3 a = texture(facing, at - o).xyz, b = texture(facing, at + o).xyz;
    bend += i == 0 ? b.x - a.x : b.y - a.y;
  }
  color = vec4(open, clamp(0.5 + bend * 0.5, 0.0, 1.0), 0.0, 1.0);
}`;
/** 점점이 찍힌 것을 고르게: 같은 면에 있는 이웃만 섞는다 */
const SMOOTH = /* glsl */`${HEAD}
uniform sampler2D nook;
void main() {
  float z = deep(at), sum = 0.0, all = 0.0; vec2 mid = texture(nook, at).rg;
  for (int x = -2; x < 2; x++) for (int y = -2; y < 2; y++) {
    vec2 q = at + (vec2(float(x), float(y)) + 0.5) * px;
    float w = max(0.0001, 1.0 - abs(deep(q) - z) / (0.02 * z));
    sum += texture(nook, q).r * w; all += w;
  }
  color = vec4(sum / all, mid.g, 0.0, 1.0);
}`;

/** 틈새가 어두워 보이는 정도를 화면 크기의 그림으로 만든다. 본 그림은 이 값을 읽어 칠하므로 모서리가 뭉개지지 않는다 */
export class Shade {
  private front: WebGLRenderTarget;
  private raw: WebGLRenderTarget;
  private done: WebGLRenderTarget;
  private normals = new MeshNormalMaterial();
  private quad: Mesh<PlaneGeometry, RawShaderMaterial>;
  private flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private nook: RawShaderMaterial;
  private smooth: RawShaderMaterial;
  private uniforms = { depth: { value: null as DepthTexture | null }, px: { value: new Vector2() }, lens: { value: new Vector2() }, range: { value: new Vector2() }, facing: { value: null as unknown }, reach: { value: 0.1 }, focal: { value: 1 }, nook: { value: null as unknown } };

  constructor(private renderer: WebGLRenderer, private shared: Shared) {
    const sharp = { minFilter: NearestFilter, magFilter: NearestFilter }, soft = { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false };
    this.front = new WebGLRenderTarget(4, 4, { ...sharp, depthTexture: new DepthTexture(4, 4, UnsignedIntType) });
    this.raw = new WebGLRenderTarget(4, 4, { ...sharp, depthBuffer: false });
    this.done = new WebGLRenderTarget(4, 4, soft);
    const mat = (fragmentShader: string, defines = {}) => new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: VERT, fragmentShader, defines, uniforms: this.uniforms, depthTest: false, depthWrite: false, blending: NoBlending });
    this.nook = mat(NOOK, { COUNT: 18 });
    this.smooth = mat(SMOOTH);
    this.uniforms.depth.value = this.front.depthTexture;
    this.uniforms.facing.value = this.front.texture;
    this.uniforms.nook.value = this.raw.texture;
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.nook);
    this.quad.frustumCulled = false;
    shared.uShade.value = this.done.texture;
  }

  /** 셈하는 프로그램을 미리 준비한다 */
  warm() {
    const r = this.renderer;
    for (const [to, material] of [[this.raw, this.nook], [this.done, this.smooth]] as const) {
      this.quad.material = material;
      r.setRenderTarget(to);
      r.compile(this.quad as unknown as Scene, this.flat);
    }
    r.setRenderTarget(null);
  }

  /** reach: 이만큼(m) 안에 있는 것이 서로를 가린다 */
  update(scene: Scene, camera: PerspectiveCamera, reach: number) {
    const r = this.renderer, size = r.getDrawingBufferSize(new Vector2()), u = this.uniforms;
    this.shared.uPixel.value.set(1 / size.x, 1 / size.y);
    if (this.front.width !== size.x || this.front.height !== size.y) for (const t of [this.front, this.raw, this.done]) t.setSize(size.x, size.y);
    u.px.value.set(1 / size.x, 1 / size.y);
    const th = Math.tan((camera.fov * Math.PI) / 360);
    u.lens.value.set(th * camera.aspect, th);
    u.range.value.set(camera.near, camera.far);
    u.reach.value = reach;
    u.focal.value = 0.5 / th;
    const mask = camera.layers.mask, back = scene.background, shadows = r.shadowMap.autoUpdate;
    camera.layers.set(SOLID);
    scene.overrideMaterial = this.normals;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.front);
    r.clear();
    r.render(scene, camera);
    scene.overrideMaterial = null;
    scene.background = back;
    camera.layers.mask = mask;
    for (const [to, material] of [[this.raw, this.nook], [this.done, this.smooth]] as const) {
      this.quad.material = material;
      r.setRenderTarget(to);
      r.render(this.quad, this.flat);
    }
    r.shadowMap.autoUpdate = shadows;
    r.setRenderTarget(null);
    this.shared.uShadeOn.value = 1;
  }
  /** 이번 장면은 틈새 그늘 없이 */
  skip() { this.shared.uShadeOn.value = 0; }
  dispose() {
    this.front.depthTexture?.dispose();
    for (const t of [this.front, this.raw, this.done]) t.dispose();
    for (const m of [this.normals, this.nook, this.smooth]) m.dispose();
    this.quad.geometry.dispose();
  }
}
