import {
  AddEquation, CustomBlending, FramebufferTexture, GLSL3, HalfFloatType, Mesh, NearestFilter, NoBlending, OneFactor, OrthographicCamera, PlaneGeometry, RawShaderMaterial, Vector2, WebGLRenderTarget, type Scene, type WebGLRenderer,
} from "three";

const VERT = "in vec3 position; out vec2 at; void main() { at = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const HEAD = "precision highp float; in vec2 at; out vec4 color; uniform sampler2D now; uniform sampler2D sum; uniform float count; uniform float show;";

/** 멈췄을 때 조금씩 다르게 찍은 장면을 겹쳐 한 장의 사진으로: 계단이 없어지고 그림자가 부드러워진다. 처음 장면(first)에서 스며들듯 바뀐다 */
export class Still {
  /** 이 기기에서 할 수 있는가 (밝기를 더해 담을 그림이 있어야 한다) */
  readonly able: boolean;
  private first = new FramebufferTexture(4, 4);
  private now = new FramebufferTexture(4, 4);
  private sum = new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
  private uniforms = { now: { value: this.now }, sum: { value: this.sum.texture }, count: { value: 1 }, show: { value: 0 } };
  private add: RawShaderMaterial;
  private mix: RawShaderMaterial;
  private quad: Mesh<PlaneGeometry, RawShaderMaterial>;
  private eye = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private size = new Vector2();
  private count = 0;

  constructor(private renderer: WebGLRenderer) {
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
  /** 방금 화면에 그린 것을 처음 장면으로 삼는다 */
  begin() {
    const r = this.renderer, was = this.size.clone();
    r.getDrawingBufferSize(this.size);
    if (!was.equals(this.size)) {
      this.sum.setSize(this.size.x, this.size.y);
      for (const k of ["first", "now"] as const) { this[k].dispose(); this[k] = new FramebufferTexture(this.size.x, this.size.y); }
    }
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
    this.first.dispose(); this.now.dispose(); this.sum.dispose(); this.add.dispose(); this.mix.dispose(); this.quad.geometry.dispose();
  }
}
