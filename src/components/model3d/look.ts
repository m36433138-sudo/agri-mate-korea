import { BufferAttribute, Vector2, Vector3, Vector4, type BufferGeometry, type InterleavedBufferAttribute, type MeshStandardMaterial, type Texture } from "three";
import { finishOf } from "@/lib/finish";
import { SPREAD } from "./studio";

/**
 * 재질들이 같이 보는 값. uShade: 틈새가 어두운 정도를 적어 둔 그림(shade.ts), uTurn: 사진관 조명이 돌아간 각도(cos, sin), uAbout: 보이는 것의 가운데와 1/등까지의 거리, uStand: 바닥의 높이와 1/바닥에서 가려진 넓이(0이면 바닥 없음), uGlare: 비친 등을 누르는 정도(내려다볼수록 세게),
 * uSpread·uFloor: 그림자 없이 넓게 퍼지는 빛 · 바닥에서 되비치는 빛(studio.ts), uSoft: 멈췄을 때 사방의 빛을 그림자까지 모아 둔 그림(still.ts), uFine: 그 그림을 쓴다
 */
export type Shared = { uShade: { value: Texture | null }; uShadeOn: { value: number }; uPixel: { value: Vector2 }; uTurn: { value: Vector2 }; uAbout: { value: Vector4 }; uStand: { value: Vector2 }; uGlare: { value: number }; uSpread: { value: Vector3[] }; uFloor: { value: Vector3[] }; uSoft: { value: Texture | null }; uFine: { value: number } };
export const newShared = (): Shared => ({ uShade: { value: null }, uShadeOn: { value: 0 }, uPixel: { value: new Vector2(1, 1) }, uTurn: { value: new Vector2(1, 0) }, uAbout: { value: new Vector4(0, 0, 0, 0.3) }, uStand: { value: new Vector2(0, 0) }, uGlare: { value: 0 }, uSpread: { value: SPREAD.rest }, uFloor: { value: SPREAD.floor }, uSoft: { value: null }, uFine: { value: 0 } });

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

/** 사진관의 빛을 읽는다. 조명이 가까이 있으므로(uAbout) 반사가 자리마다 조금씩 달라, 넓고 평평한 판에도 빛의 흐름이 생긴다 */
const STUDIO = /* glsl */`
uniform vec2 uTurn; uniform vec4 uAbout; uniform vec2 uStand; uniform vec3 uSpread[9]; uniform vec3 uFloor[9]; uniform sampler2D uSoft; uniform float uFine;
vec3 toRoom(vec3 d) { return vec3(d.x * uTurn.x - d.z * uTurn.y, d.y, d.x * uTurn.y + d.z * uTurn.x); }
vec3 spread(vec3 s[9], vec3 d) {
  return max(vec3(0.0), s[0] * 0.282095 + 0.488603 * (s[1] * d.y + s[2] * d.z + s[3] * d.x) + 1.092548 * (s[4] * d.x * d.y + s[5] * d.y * d.z + s[7] * d.x * d.z)
    + s[6] * 0.315392 * (3.0 * d.z * d.z - 1.0) + s[8] * 0.546274 * (d.x * d.x - d.y * d.y));
}
vec3 mirrored(vec3 view, vec3 n, float rough, vec3 at) {
  vec3 r = normalize(mix(reflect(-view, n), n, pow4(rough)));
  r = transformDirectionByInverseViewMatrix(r, viewMatrix);
  // 아래로 비치는 것은 바닥인데, 기계 밑의 바닥은 그늘져 있다
  float under = 1.0;
  if (uStand.y > 0.0 && r.y < 0.0) {
    vec2 hit = at.xz - uAbout.xz + r.xz * (at.y - uStand.x) / max(-r.y, 0.02);
    under = mix(1.0, mix(0.22, 1.0, smoothstep(0.25, 1.0, length(hit) * uStand.y)), smoothstep(0.0, 0.25, -r.y));
  }
  vec3 c = textureLod(envMap, toRoom(normalize(r + (at - uAbout.xyz) * uAbout.w)), roughnessToMip(rough)).rgb * under;
  return c / (1.0 + max(0.0, c.g - 1.0) * uGlare);
}
`;

/**
 * 쇠·칠·고무가 저마다 다르게 빛나게 한다: 칠에는 투명한 겉칠이 덮여 조명이 또렷하게 비치고, 틈새는 어둡다. finish가 false이면 한 가지 색으로 칠하는 재질(고른 부품).
 * clear이면 유리 부분만 속이 비친다: 바로 보면 맑고, 비스듬히 볼수록 조명과 하늘이 비친다. 살포기 통 같은 플라스틱은 제 빛깔을 띠고 반쯤 비친다.
 */
export function real(m: MeshStandardMaterial, shared: Shared, finish = true, clear = false) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${finish ? "attribute vec4 finish; varying vec4 vFinish;" : ""}\nvarying vec3 vSpot; varying vec3 vAt;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${finish ? "vFinish = finish;" : ""}\nvSpot = (modelMatrix * vec4(position, 0.0)).xyz; vAt = (modelMatrix * vec4(position, 1.0)).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform sampler2D uShade; uniform float uShadeOn; uniform vec2 uPixel; uniform float uGlare;\n${finish ? "varying vec4 vFinish;" : ""}\nvarying vec3 vSpot; varying vec3 vAt;\n${NOISE}`)
      .replace("#include <envmap_physical_pars_fragment>", `#include <envmap_physical_pars_fragment>\n${STUDIO}`)
      .replace("#include <color_fragment>", /* glsl */`#include <color_fragment>
        vec4 nook = mix(vec4(1.0, 0.5, 0.0, 0.0), texture2D(uShade, gl_FragCoord.xy * uPixel), uShadeOn);
        float open = nook.r, rim = (nook.g - 0.5) * 2.0, coat = 0.15, pane = 0.0;
        ${finish ? /* glsl */`
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), vFinish.w);
        float wide = noise3(vSpot * 9.0) * 0.6 + noise3(vSpot * 31.0) * 0.4;
        diffuseColor.rgb *= 1.0 + (wide - 0.5) * 0.16 * vFinish.z;
        // 고무에는 마른 흙먼지가 고르게 옅게, 골에는 조금 더 (얼룩지게 하면 타이어가 얼룩무늬 천처럼 보인다)
        float dust = (1.0 - vFinish.y) * smoothstep(0.4, 0.55, vFinish.z) * (1.0 - step(0.8, vFinish.z));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15, 0.135, 0.115), dust * (0.01 + 0.04 * (1.0 - open)));
        pane = 1.0 - step(0.1, vFinish.x);
        // 겉칠: 칠한 판에는 두껍게, 검은 틀과 플라스틱에는 얇게
        coat = (1.0 - vFinish.y) * mix(mix(1.0, 0.2, smoothstep(0.3, 0.4, vFinish.x)), 0.0, smoothstep(0.44, 0.54, vFinish.x)) * (1.0 - pane);
        diffuseColor.rgb *= 1.0 - (0.16 + 0.6 * uGlare) * smoothstep(0.5, 0.9, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));   // 흰 판도 굴곡이 보이게
        diffuseColor.rgb *= 1.0 + clamp(rim, 0.0, 1.0) * 0.15;` : ""}`)
      .replace("#include <roughnessmap_fragment>", finish ? "float roughnessFactor = clamp(vFinish.x + (wide - 0.5) * 0.22 * vFinish.z, 0.02, 1.0);" : "#include <roughnessmap_fragment>")
      .replace("#include <metalnessmap_fragment>", finish ? "float metalnessFactor = vFinish.y;" : "#include <metalnessmap_fragment>")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>${clear ? /* glsl */`
        {
          // 얇은 유리는 앞뒤 면이 점을 나눠 써 법선이 옆을 본다: 그러면 비스듬히 본 유리처럼 새까매지므로 면의 방향을 쓴다
          vec3 plain = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          if (pane > 0.5 && dot(plain, normal) < 0.94) normal = plain;
        }` : ""}${finish ? /* glsl */`
        {
          vec3 q = vSpot * 420.0; float far = length(fwidth(q));
          float k = vFinish.z * 0.16 * (1.0 - smoothstep(0.35, 1.1, far));
          if (k > 0.004) {
            float n0 = noise3(q);
            vec3 d = vec3(noise3(q + vec3(0.35, 0.0, 0.0)), noise3(q + vec3(0.0, 0.35, 0.0)), noise3(q + vec3(0.0, 0.0, 0.35))) - n0;
            normal = normalize(normal - k * 2.2 * (viewMatrix * vec4(d, 0.0)).xyz);
          }
        }` : ""}`)
      .replace("#include <lights_fragment_maps>", /* glsl */`
        vec3 roomNormal = toRoom(transformNormalByInverseViewMatrix(geometryNormal, viewMatrix));
        irradiance = spread(uSpread, roomNormal);
        float fine = 0.0, seen = 1.0;${clear ? "" : /* glsl */`
        vec4 soft = texelFetch(uSoft, ivec2(gl_FragCoord.xy), 0);
        if (uFine > 0.5 && soft.a > 0.5) {
          vec3 got = soft.rgb / soft.a * PI, floorLight = spread(uFloor, roomNormal);
          // 사방의 빛이 얼마나 닿는가: 막힌 곳은 등이 비치지도 않는다 (지붕 밑, 바퀴 안쪽)
          float part = (got.g + 0.3) / (irradiance.g - floorLight.g + 0.3);
          seen = clamp(part * 1.5, 0.0, 1.0);
          irradiance = got + floorLight * open * clamp(part * 2.0, 0.5, 1.0); fine = 1.0;
        }`}
        radiance = mirrored(geometryViewDir, geometryNormal, material.roughness, vAt);
        radiance /= 1.0 + max(0.0, radiance.g - 0.8) * uGlare * 3.0 * metalnessFactor;
        radiance = max(radiance, vec3(2.0, 2.05, 2.1) * uGlare * metalnessFactor);   // 위에서 보면 쇠가 어두운 하늘만 비춰 새까매진다`)
      .replace("#include <aomap_fragment>", /* glsl */`
        // 등이 비치는 것은 환경 그림(반사)이 맡으므로 해의 반짝임은 뺀다
        reflectedLight.directSpecular = vec3(0.0);
        reflectedLight.directDiffuse *= mix(1.0, open, 0.35) * (1.0 - fine);
        reflectedLight.indirectDiffuse *= mix(open, 1.0, fine);
        float shut = seen * computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), open, material.roughness), graze = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 5.0);
        reflectedLight.indirectSpecular *= shut;
        if (coat > 0.01) {
          float f = coat * (0.04 + 0.7 * graze);
          reflectedLight.directDiffuse *= 1.0 - f; reflectedLight.indirectDiffuse *= 1.0 - f;
          reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * (1.0 - f) + mirrored(geometryViewDir, geometryNormal, 0.06, vAt) * f * mix(open, 1.0, 0.3) * seen;
        }`);
    if (clear) s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", /* glsl */`
        if (pane > 0.5 && vFinish.w > 0.2) {
          // 비치는 플라스틱 통: 제 빛깔이 있고, 모서리와 비스듬한 면은 더 진하다
          float side = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
          vec3 shine = mirrored(geometryViewDir, geometryNormal, 0.12, vAt) * (0.05 + 0.6 * graze);
          shine *= 0.35 / max(0.35, max(shine.r, max(shine.g, shine.b)));
          diffuseColor.a = clamp(0.58 + 0.34 * side * side, 0.0, 0.94);
          outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + shine / diffuseColor.a;
        } else if (pane > 0.5) {
          float f = 0.04 + 0.96 * graze;
          vec3 shine = mirrored(geometryViewDir, geometryNormal, 0.03, vAt) * f;
          shine *= max(0.3, 1.0 - 3.0 * uGlare) * 0.4 / max(0.4, max(shine.r, max(shine.g, shine.b)));   // 큰 등이 비쳐도 속의 좌석은 보이게
          diffuseColor.a = clamp(max(1.0 - min(0.86, 0.68 + uGlare) * (1.0 - f), max(shine.r, max(shine.g, shine.b))), 0.0, 0.96);
          outgoingLight = (shine + vec3(0.004, 0.006, 0.007)) / diffuseColor.a;
        } else diffuseColor.a = 1.0;
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => (clear ? "real-clear" : finish ? "real" : "real-flat");
  return m;
}
