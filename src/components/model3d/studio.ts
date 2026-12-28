import { BackSide, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3 } from "three";

/**
 * 사진관: 큰 면 조명 넷(앞 옆 큰 등, 반대쪽 세로 등, 머리 위, 뒤에서 테두리를 살리는 등)과 옅은 하늘, 밝은 바닥.
 * 사진(제품 사진)과 같은 자리와 밝기다. 조명은 사진기와 같이 돌아간다(+x가 사진기 쪽): 어느 쪽에서 보아도 잘 찍은 사진처럼 보이게.
 * 자리는 기계의 긴 변을 1로 잰 것.
 */
type Lamp = { at: Vector3; u: Vector3; v: Vector3; n: Vector3; w: number; h: number; color: [number, number, number] };
const lamp = (deg: number, r: number, y: number, w: number, h: number, power: number, tint: [number, number, number] = [1, 1, 1]): Lamp => {
  const a = (deg * Math.PI) / 180, at = new Vector3(r * Math.cos(a), y, -r * Math.sin(a)), n = at.clone().normalize();
  const u = Math.abs(n.y) > 0.99 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0).cross(n).normalize(), v = n.clone().cross(u);
  const k = power / (Math.PI * w * h);
  return { at, u, v, n, w: w / 2, h: h / 2, color: [tint[0] * k, tint[1] * k, tint[2] * k] };
};
const LAMPS = [
  lamp(55, 1.5, 1.17, 1.4, 0.9, 56),
  lamp(-70, 1.6, 0.47, 0.5, 1.4, 34, [0.92, 0.96, 1]),
  lamp(0, 0, 1.77, 1.6, 1.6, 30),
  lamp(170, 1.7, 0.67, 1.4, 0.5, 42),
];
/** 머리 위 등은 비칠 때만 약하게: 내려다보는 화면에서 지붕과 덮개가 하얗게 날아가지 않게 */
const SHINE = [1, 1, 0.55, 1];
const SKY = [0.28, 0.3, 0.333], FLOOR = 1.25;

const f = (n: number) => n.toFixed(5), v3 = (v: Vector3) => `vec3(${f(v.x)}, ${f(v.y)}, ${f(v.z)})`;
/** 환경 그림(반사)에 쓸 장면. 공 안쪽에 조명을 그린다 */
export function studioScene() {
  const s = new Scene();
  s.add(new Mesh(new SphereGeometry(10, 32, 16), new ShaderMaterial({
    side: BackSide, depthWrite: false, toneMapped: false,
    vertexShader: "varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */`
      varying vec3 at;
      float box(vec3 d, vec3 p, vec3 u, vec3 v, vec3 n, float w, float h) {
        float k = dot(d, n); if (k < 0.01) return 0.0;
        vec3 q = d * (dot(p, n) / k) - p; vec2 e = vec2(abs(dot(q, u)) - w, abs(dot(q, v)) - h);
        return (1.0 - smoothstep(-0.012, 0.012, e.x)) * (1.0 - smoothstep(-0.012, 0.012, e.y));
      }
      void main() {
        vec3 d = normalize(at), sky = vec3(${SKY.map(f).join(", ")});
        // 바닥은 기계 둘레가 가장 밝고, 멀면 어둡고, 바로 밑은 기계의 그늘이다
        vec3 c = mix(sky, vec3(${f(FLOOR)}) * mix(1.0, 0.35, smoothstep(0.55, 0.95, -d.y)), smoothstep(0.02, 0.4, -d.y));
        ${LAMPS.map((l, i) => `c = mix(c, vec3(${l.color.map((x) => f(x * SHINE[i])).join(", ")}), box(d, ${v3(l.at)}, ${v3(l.u)}, ${v3(l.v)}, ${v3(l.n)}, ${f(l.w)}, ${f(l.h)}));`).join("\n        ")}
        gl_FragColor = vec4(c, 1.0);
      }`,
  })));
  return s;
}

/** 넓게 퍼지는 빛을 아홉 숫자로 줄인 것 (구면 조화). 셰이더가 면의 방향만으로 받는 빛을 셈한다 */
type Spread = Vector3[];
const none = (): Spread => Array.from({ length: 9 }, () => new Vector3());
/** 앞의 상수까지 곱해 둔 바탕 함수 */
const base = (d: Vector3) => [0.282095, 0.488603 * d.y, 0.488603 * d.z, 0.488603 * d.x, 1.092548 * d.x * d.y, 1.092548 * d.y * d.z, 0.315392 * (3 * d.z * d.z - 1), 1.092548 * d.x * d.z, 0.546274 * (d.x * d.x - d.y * d.y)];
const WIDE = [Math.PI, ...Array(3).fill((2 * Math.PI) / 3), ...Array(5).fill(Math.PI / 4)] as number[];
const add = (s: Spread, d: Vector3, color: number[], size: number) => base(d).forEach((b, i) => { s[i].x += color[0] * b * size * WIDE[i]; s[i].y += color[1] * b * size * WIDE[i]; s[i].z += color[2] * b * size * WIDE[i]; });

export type Ray = { dir: Vector3; /** 이 방향에서 오는 빛의 세기 */ color: [number, number, number] };
/** 등 하나를 점 하나로 본 것 */
const whole = (l: Lamp): Ray => { const k = (4 * l.w * l.h) / l.at.lengthSq(); return { dir: l.n.clone(), color: l.color.map((c) => c * k) as Ray["color"] }; };
/** 돌려 볼 때 그림자를 만드는 큰 등 */
export const KEY = whole(LAMPS[0]);

function spreads() {
  const floor = none(), rest = none(), d = new Vector3(), n = 24;
  for (let i = 0; i < n; i++) for (let k = 0; k < n * 2; k++) {
    const y = 1 - (2 * (i + 0.5)) / n, a = (k + 0.5) * (Math.PI / n), r = Math.sqrt(1 - y * y), size = (4 * Math.PI) / (2 * n * n);
    d.set(r * Math.cos(a), y, r * Math.sin(a));
    if (y > 0) add(rest, d, SKY, size);
    else { const t = Math.min(1, Math.max(0, (-y - 0.02) / 0.38)), g = 0.62 * FLOOR * t * t * (3 - 2 * t); add(floor, d, SKY.map((s) => s * (1 - t) + g), size); }
  }
  for (const l of LAMPS.slice(1)) { const { dir, color } = whole(l); add(rest, dir, color, 1); }
  rest.forEach((v, i) => v.add(floor[i]));
  return { floor, rest };
}
/** floor: 바닥에서 되비치는 빛만. rest: 큰 등(KEY)을 뺀 모든 빛 */
export const SPREAD = spreads();

const halton = (i: number, b: number) => { let r = 0, k = 1; for (let n = i; n > 0; n = Math.floor(n / b)) { k /= b; r += k * (n % b); } return r; };
/** 멈췄을 때 하나씩 비춰 볼 빛: 등과 하늘을 밝기만큼 고루 나눈 방향들. 앞에서 몇 개만 써도 고르다 */
export function rays(count: number): Ray[] {
  const sky = SKY.map((s) => s * 2 * Math.PI) as Ray["color"], all = [...LAMPS.map((l) => whole(l).color), sky], bright = all.map((c) => (c[0] + c[1] + c[2]) / 3), sum = bright.reduce((a, b) => a + b, 0), used = all.map(() => 0);
  return Array.from({ length: count }, (_, i) => {
    let u = ((i * 0.6180339887 + 0.35) % 1) * sum, k = 0;
    while (k < bright.length - 1 && u > bright[k]) u -= bright[k++];
    const n = ++used[k], a = halton(n, 2), b = halton(n, 3), l = LAMPS[k], power = sum / bright[k];
    const dir = l ? l.at.clone().addScaledVector(l.u, (a * 2 - 1) * l.w).addScaledVector(l.v, (b * 2 - 1) * l.h).normalize()
      : new Vector3(Math.cos(b * 2 * Math.PI), 0, Math.sin(b * 2 * Math.PI)).multiplyScalar(Math.sqrt(1 - (0.12 + 0.86 * a) ** 2)).setY(0.12 + 0.86 * a);
    const seen = dir.y > 0.02 ? power : 0;   // 세로 등의 아래쪽은 바닥 밑이라 바닥에 가린다
    return { dir, color: all[k].map((c) => c * seen) as Ray["color"] };
  });
}
