import { BufferAttribute, Vector2, type BufferGeometry, type InterleavedBufferAttribute, type MeshStandardMaterial, type Texture } from "three";
import { finishOf } from "@/lib/finish";

/** 재질들이 같이 보는 값: 틈새가 어두운 정도를 적어 둔 그림(shade.ts)과 그 크기 */
export type Shared = { uShade: { value: Texture | null }; uShadeOn: { value: number }; uPixel: { value: Vector2 } };
export const newShared = (): Shared => ({ uShade: { value: null }, uShadeOn: { value: 0 }, uPixel: { value: new Vector2(1, 1) } });

const srgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** 점마다 재질 값을 적는다. 색이 몇 가지뿐이라 같은 색은 한 번만 가린다 */
export function addFinish(g: BufferGeometry, name: string) {
  const c = g.getAttribute("color");
  if (!c || g.getAttribute("finish")) return;
  // 점이 40만 개라 한 점씩 꼼꼼히 하면 휴대폰이 멈칫한다: 같은 색이 잇달아 오므로 앞 점과 같으면 그대로 베낀다
  const mix = c as unknown as InterleavedBufferAttribute, raw = mix.data?.array ?? (c as BufferAttribute).array, size = mix.data?.stride ?? c.itemSize, out = new Uint32Array(c.count), seen = new Map<number, number>();
  let r = NaN, gr = NaN, b = NaN, now = 0;
  for (let i = 0, k = mix.offset ?? 0; i < c.count; i++, k += size) {
    if (raw[k] !== r || raw[k + 1] !== gr || raw[k + 2] !== b) {
      r = raw[k]; gr = raw[k + 1]; b = raw[k + 2];
      const x = c.getX(i), y = c.getY(i), z = c.getZ(i), key = Math.round(x * 255) * 65536 + Math.round(y * 255) * 256 + Math.round(z * 255);
      let f = seen.get(key);
      if (f === undefined) {
        const { rough, metal, grain, dull } = finishOf(srgb(x), srgb(y), srgb(z), name);
        seen.set(key, f = new Uint32Array(new Uint8Array([rough * 255, metal * 255, grain * 255, dull * 255]).buffer)[0]);
      }
      now = f;
    }
    out[i] = now;
  }
  g.setAttribute("finish", new BufferAttribute(new Uint8Array(out.buffer), 4, true));
}

const NOISE = /* glsl */`
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

/**
 * 쇠·칠·고무가 저마다 다르게 빛나고, 틈새는 어둡고 모서리는 닳아 밝아 보이게 한다. finish가 false이면 한 가지 색으로 칠하는 재질(고른 부품)이라 틈새만 어둡게.
 * clear이면 유리 부분만 속이 비친다: 바로 보면 맑고, 비스듬히 보면 하늘이 비쳐 흐리다.
 */
export function real(m: MeshStandardMaterial, shared: Shared, finish = true, clear = false) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${finish ? "attribute vec4 finish; varying vec4 vFinish;" : ""}\nvarying vec3 vSpot;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${finish ? "vFinish = finish;" : ""}\nvSpot = (modelMatrix * vec4(position, 0.0)).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform sampler2D uShade; uniform float uShadeOn; uniform vec2 uPixel;\n${finish ? "varying vec4 vFinish;" : ""}\nvarying vec3 vSpot;\n${NOISE}`)
      .replace("#include <color_fragment>", /* glsl */`#include <color_fragment>
        vec4 nook = mix(vec4(1.0, 0.5, 0.0, 0.0), texture2D(uShade, gl_FragCoord.xy * uPixel), uShadeOn);
        float open = nook.r, rim = (nook.g - 0.5) * 2.0;
        ${finish ? /* glsl */`
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), vFinish.w);
        float wide = noise3(vSpot * 9.0) * 0.6 + noise3(vSpot * 31.0) * 0.4;
        diffuseColor.rgb *= 1.0 + (wide - 0.5) * (0.10 + 0.16 * vFinish.z) * (1.0 - 0.7 * smoothstep(0.85, 0.92, vFinish.x));
        // 고무에는 마른 흙먼지가 고르게 옅게, 골에는 조금 더 (얼룩지게 하면 타이어가 얼룩무늬 천처럼 보인다). 틈새에는 때가 앉는다
        float dust = (1.0 - vFinish.y) * smoothstep(0.4, 0.55, vFinish.z) * (1.0 - step(0.8, vFinish.z));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15, 0.135, 0.115), dust * (0.05 + 0.16 * (1.0 - open)));
        // 유리: 속이 비쳐 어둡고, 하늘이 비스듬히 비친다
        float pane = 1.0 - step(0.1, vFinish.x);
        diffuseColor.rgb *= 1.0 - 0.45 * pane;
        diffuseColor.rgb *= mix(vec3(0.62, 0.55, 0.47), vec3(1.0), smoothstep(0.15, 0.85, open));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.35 + 0.025, clamp(rim, 0.0, 1.0) * 0.7);` : ""}`)
      .replace("#include <roughnessmap_fragment>", finish ? "float roughnessFactor = clamp(vFinish.x + (wide - 0.5) * 0.22, 0.05, 1.0);" : "#include <roughnessmap_fragment>")
      .replace("#include <metalnessmap_fragment>", finish ? "float metalnessFactor = vFinish.y;" : "#include <metalnessmap_fragment>")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>${finish ? /* glsl */`
        {
          vec3 q = vSpot * 420.0; float far = length(fwidth(q));
          float k = vFinish.z * 0.16 * (1.0 - smoothstep(0.35, 1.1, far));
          if (k > 0.004) {
            float n0 = noise3(q);
            vec3 d = vec3(noise3(q + vec3(0.35, 0.0, 0.0)), noise3(q + vec3(0.0, 0.35, 0.0)), noise3(q + vec3(0.0, 0.0, 0.35))) - n0;
            normal = normalize(normal - k * 2.2 * (viewMatrix * vec4(d, 0.0)).xyz);
          }
        }` : ""}`)
      .replace("#include <aomap_fragment>", /* glsl */`
        reflectedLight.indirectDiffuse *= open * 0.68;
        reflectedLight.indirectSpecular *= mix(open * open, 1.0, 0.12);
        reflectedLight.directDiffuse *= mix(1.0, open, 0.45);
        reflectedLight.directSpecular *= mix(1.0, open, 0.6);
        ${finish ? /* glsl */`
        {
          float across = vSpot.y * 1.5 + (vSpot.x + vSpot.z) * 0.8, streak = smoothstep(0.25, 0.4, fract(across * 0.42)) * (1.0 - smoothstep(0.62, 0.7, fract(across * 0.42)));
          float sky = pane * (0.16 + 0.2 * smoothstep(-0.7, 0.9, vSpot.y - 1.6) + 0.13 * streak);
          reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflectedLight.indirectSpecular * sky, pane);
        }` : ""}`);
    if (clear) s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", /* glsl */`
        float slant = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);
        outgoingLight = mix(outgoingLight, vec3(0.36, 0.45, 0.53), pane * clamp(0.25 + slant, 0.0, 0.8));
        diffuseColor.a = mix(1.0, clamp(0.24 + 0.45 * slant, 0.0, 0.7), pane);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => (clear ? "real-clear" : finish ? "real" : "real-flat");
  return m;
}
