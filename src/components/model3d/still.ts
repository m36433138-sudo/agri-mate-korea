import {
  AddEquation, CustomBlending, FramebufferTexture, GLSL3, HalfFloatType, Mesh, MeshLambertMaterial, NearestFilter, NoBlending, OneFactor, OrthographicCamera, PlaneGeometry, RawShaderMaterial, Vector2, WebGLRenderTarget, type PerspectiveCamera, type Scene, type Texture, type WebGLRenderer,
} from "three";
import type { Shared } from "./look";
import { SOLID } from "./shade";

const VERT = "in vec3 position; out vec2 at; void main() { at = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const HEAD = "precision highp float; in vec2 at; out vec4 color; uniform sampler2D now; uniform sampler2D sum; uniform float count; uniform float show;";

/**
 * 멈췄을 때 한 장의 사진으로 다듬는다. 먼저 여러 방향의 빛을 하나씩 비추어 면마다 받는 빛을 모으고(gather: 부드러운 그림자, 가려진 곳의 어둠),
 * 그 빛으로 칠한 장면을 화소의 자리를 조금씩 옮겨 가며 겹친다(put: 계단이 없어진다). 처음 장면에서 스며들듯 바뀐다.
 */
export class Still {
  /** 이 기기에서 할 수 있는가 (밝기를 더해 담을 그림이 있어야 한다) */
  readonly able: boolean;
  private first = new FramebufferTexture(4, 4);
  private now = new FramebufferTexture(4, 4);
  private sum = new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
  /** 이번 방향의 빛 · 모은 빛 */
  private one = new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter });
  private light = new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
  private white = new MeshLambertMaterial();
  private uniforms = { now: { value: this.now as Texture }, sum: { value: this.sum.texture }, count: { value: 1 }, show: { value: 0 } };
  private add: RawShaderMaterial;
  private mix: RawShaderMaterial;
  private quad: Mesh<PlaneGeometry, RawShaderMaterial>;
  private eye = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private size = new Vector2();
  private count = 0;

  constructor(private renderer: WebGLRenderer, shared: Shared) {
    shared.uSoft.value = this.light.texture;
    this.able = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
    const mat = (body: string, more: object) => new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: VERT, fragmentShader: `${HEAD} void main() { ${body} }`, uniforms: this.uniforms, depthTest: false, depthWrite: false, ...more });
    this.add = mat("color = texture(now, at);", { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor });
    this.mix = mat("color = mix(texture(now, at), texture(sum, at) / count, show);", { blending: NoBlending });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.add);
    this.quad.frustumCulled = false;
  }
  warm() {
    if (!this.able) return;
    for (const [to, m] of [[this.sum, this.add], [null, this.mix]] as const) { this.quad.material = m; this.renderer.setRenderTarget(to); this.renderer.compile(this.quad as unknown as Scene, this.eye); }
    this.renderer.setRenderTarget(null);
  }
  private draw(m: RawShaderMaterial, to: WebGLRenderTarget | null) {
    const r = this.renderer, auto = r.autoClear;
    this.quad.material = m;
    r.autoClear = false;
    r.setRenderTarget(to);
    r.render(this.quad, this.eye);
    r.setRenderTarget(null);
    r.autoClear = auto;
  }
  /** 빛을 모으기 시작한다 */
  clear() {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    for (const t of [this.one, this.light, this.sum]) if (t.width !== this.size.x || t.height !== this.size.y) t.setSize(this.size.x, this.size.y);
    r.setRenderTarget(this.light);
    r.clear();
    r.setRenderTarget(null);
  }
  /** 지금 비추는 빛 하나를 보탠다 */
  gather(scene: Scene, camera: PerspectiveCamera) {
    const r = this.renderer, mask = camera.layers.mask, env = scene.environment;
    camera.layers.set(SOLID);
    scene.overrideMaterial = this.white;
    scene.environment = null;
    r.setRenderTarget(this.one);
    r.clear();
    r.render(scene, camera);
    r.setRenderTarget(null);
    scene.overrideMaterial = null;
    scene.environment = env;
    camera.layers.mask = mask;
    this.uniforms.now.value = this.one.texture;
    this.draw(this.add, this.light);
  }
  /** 방금 화면에 그린 것을 처음 장면으로 삼는다 */
  begin() {
    const r = this.renderer, { x, y } = this.size;
    if (this.now.image.width !== x || this.now.image.height !== y) for (const k of ["first", "now"] as const) { this[k].dispose(); this[k] = new FramebufferTexture(x, y); }
    r.copyFramebufferToTexture(this.first);
    r.setRenderTarget(this.sum);
    r.clear();
    r.setRenderTarget(null);
    this.count = 0;
  }
  /** 방금 화면에 그린 것을 보태고, 지금까지의 사진을 show(0~1)만큼 섞어 화면에 놓는다 */
  put(show: number) {
    this.renderer.copyFramebufferToTexture(this.now);
    this.uniforms.now.value = this.now;
    this.draw(this.add, this.sum);
    this.uniforms.count.value = ++this.count;
    this.uniforms.now.value = this.first;
    this.uniforms.show.value = show;
    this.draw(this.mix, null);
  }
  dispose() {
    this.first.dispose(); this.now.dispose(); this.sum.dispose(); this.one.dispose(); this.light.dispose(); this.white.dispose(); this.add.dispose(); this.mix.dispose(); this.quad.geometry.dispose();
  }
}
