import { Color, LineBasicMaterial, MeshBasicMaterial, MeshStandardMaterial, PMREMGenerator, WebGLRenderer, type Texture } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const FILL = { vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
/** 화면마다 한 벌씩 쓰는 재질. 버리지 않고 두어야 다시 열 때 그리기 준비(셰이더)를 새로 하지 않는다 */
const newKit = () => ({
  solid: new MeshStandardMaterial({ ...FILL, metalness: 0.35, roughness: 0.55 }),
  /** 칠한 겉면이 많은 이앙기 전체용: 금속 느낌을 줄인다 */
  paint: new MeshStandardMaterial({ ...FILL, metalness: 0.12, roughness: 0.55, envMapIntensity: 0.62 }),
  ghost: new MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.8, transparent: true, opacity: 0.14, depthWrite: false }),
  lit: new MeshStandardMaterial({ ...FILL, vertexColors: false, color: new Color("#f59e0b"), emissive: new Color("#b45309"), emissiveIntensity: 0.35, metalness: 0.2, roughness: 0.5 }),
  /** 고른 조각과 같은 묶음의 나머지 */
  near: new MeshStandardMaterial({ ...FILL, vertexColors: false, color: new Color("#fde3b0"), metalness: 0.1, roughness: 0.6 }),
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
export type Engine = { renderer: WebGLRenderer; env: Texture; kit: (name: string) => Kit; /** 휴대폰이 뒤로 간 화면의 그리기를 거둬 갔다 */ lost: boolean; end: () => void };

function build(): Engine {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.debug.checkShaderErrors = import.meta.env.DEV; // 확인하느라 기다리지 않게
  const el = renderer.domElement, kits = new Map<string, Kit>();
  el.style.display = "block";
  el.style.touchAction = "none";
  const room = new RoomEnvironment(), pm = new PMREMGenerator(renderer), env = pm.fromScene(room, 0.04).texture;
  pm.dispose();
  room.dispose();
  const engine: Engine = {
    renderer, env, lost: false,
    kit(name) {
      let k = kits.get(name);
      if (!k) kits.set(name, k = newKit());
      return k;
    },
    end() {
      for (const k of kits.values()) for (const m of Object.values(k)) m.dispose();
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
