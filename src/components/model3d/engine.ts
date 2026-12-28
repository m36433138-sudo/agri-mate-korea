import { Color, LineBasicMaterial, Mesh, MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PMREMGenerator, WebGLRenderer, type Texture } from "three";
import { Ground } from "./ground";
import { newShared, real, type Shared } from "./look";
import { Shade } from "./shade";
import { Still } from "./still";
import { studioScene } from "./studio";

const FILL = { vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
/** 화면마다 한 벌씩 쓰는 재질. 버리지 않고 두어야 다시 열 때 그리기 준비(셰이더)를 새로 하지 않는다 */
const newKit = (shared: Shared) => ({
  /** 쇠, 칠, 고무, 플라스틱을 저마다의 빛깔로 (look.ts) */
  solid: real(new MeshStandardMaterial({ ...FILL }), shared),
  /** 유리가 든 조각: 속이 비친다. 깊이는 적어 두어 앞뒤 유리가 겹쳐 뿌옇게 되지 않게 */
  pane: real(new MeshStandardMaterial({ ...FILL, transparent: true }), shared, true, true),
  ghost: new MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.8, transparent: true, opacity: 0.14, depthWrite: false }),
  lit: real(new MeshStandardMaterial({ ...FILL, vertexColors: false, color: new Color("#f59e0b"), emissive: new Color("#b45309"), emissiveIntensity: 0.35, metalness: 0.2, roughness: 0.5 }), shared, false),
  /** 고른 조각과 같은 묶음의 나머지 */
  near: real(new MeshStandardMaterial({ ...FILL, vertexColors: false, color: new Color("#fde3b0"), metalness: 0.1, roughness: 0.6 }), shared, false),
  /** 자리를 알려 주는 몸통: 뒤에 있는 축이 비치되 무엇인지는 알아보게 */
  shell: new MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.7, transparent: true, opacity: 0.26, depthWrite: false }),
  /** 몸통의 가장 앞쪽 면만 남긴다: 깊이만 먼저 적어 두면 뒤에 겹친 볼트와 살이 비쳐 지저분해지지 않는다 */
  shellMask: new MeshBasicMaterial({ colorWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
  shellLine: new LineBasicMaterial({ color: "#475569", transparent: true, opacity: 0.6 }),
  line: new LineBasicMaterial({ color: "#0f172a", transparent: true, opacity: 0.6 }),
  ghostLine: new LineBasicMaterial({ color: "#64748b", transparent: true, opacity: 0.28 }),
  litLine: new LineBasicMaterial({ color: "#7c2d12" }),
});
export type Kit = ReturnType<typeof newKit>;
export type Engine = { renderer: WebGLRenderer; env: Texture; /** 재질들이 같이 보는 값 */ shared: Shared; shade: Shade; ground: Ground; still: Still; kit: (name: string) => Kit; /** 돌려 볼 때 버벅이는 기기다 */ slow: boolean; /** 휴대폰이 뒤로 간 화면의 그리기를 거둬 갔다 */ lost: boolean; end: () => void };

function build(): Engine {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.debug.checkShaderErrors = import.meta.env.DEV; // 확인하느라 기다리지 않게
  renderer.toneMapping = NeutralToneMapping;   // 제품 사진용 곡선: 칠의 색이 바래거나 노래지지 않는다
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const el = renderer.domElement, kits = new Map<string, Kit>(), shared = newShared();
  el.style.display = "block";
  el.style.touchAction = "none";
  const room = studioScene(), pm = new PMREMGenerator(renderer), env = pm.fromScene(room).texture;
  pm.dispose();
  room.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); o.material.dispose(); } });
  const engine: Engine = {
    renderer, env, shared, shade: new Shade(renderer, shared), ground: new Ground(renderer), still: new Still(renderer, shared), slow: false, lost: false,
    kit(name) {
      let k = kits.get(name);
      if (!k) kits.set(name, k = newKit(shared));
      return k;
    },
    end() {
      for (const k of kits.values()) for (const m of Object.values(k)) m.dispose();
      engine.shade.dispose();
      engine.ground.dispose();
      engine.still.dispose();
      env.dispose();
      renderer.dispose();
      if (!engine.lost) renderer.forceContextLoss();
    },
  };
  el.addEventListener("webglcontextlost", () => { engine.lost = true; });
  return engine;
}

const KEEP = 3 * 60_000;
let resting: { engine: Engine; timer: number } | null = null;

/** 3D 화면을 그릴 준비. 조금 전에 쓰던 것이 있으면 이어서 쓴다: 처음부터 준비하면 휴대폰에서 1초쯤 걸린다 */
export function takeEngine(): Engine {
  const kept = resting;
  resting = null;
  if (kept) {
    clearTimeout(kept.timer);
    if (!kept.engine.lost) return kept.engine;
    kept.engine.end();
  }
  return build();
}
/** 처음 준비할 때는 화면(글과 그림)이 먼저 칠해진 다음에 시작한다: 준비하는 동안 화면이 멈춰 빈 채로 있던 것을 막는다. 돌려주는 것은 그만두기 */
export function whenPainted(start: () => void): () => void {
  if (resting && !resting.engine.lost) { start(); return () => undefined; }
  let timer = 0, frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => { timer = window.setTimeout(start); }); });
  return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
}
/** 화면을 닫을 때 돌려준다. 한동안 다시 쓰지 않으면 메모리를 비운다 */
export function restEngine(engine: Engine) {
  if (engine.lost || resting) { engine.end(); return; }
  resting = { engine, timer: window.setTimeout(() => { resting = null; engine.end(); }, KEEP) };
}
