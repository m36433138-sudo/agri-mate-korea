import { JD_GROUPS, JD_SECTIONS } from "./jdSections";
import type { Area, Machine } from "./machine3d";
import { MODEL_FILES } from "./modelFiles";

/**
 * 존디어 트랙터 3D: 6M의 겉모습으로 그린 한 대를 모든 존디어 책이 같이 쓴다. 부위와 묶음은 jdSections.ts의 것 그대로다.
 * 얀마 기계와 달리 도면마다 조각이 있지 않다 (한 권에 1,400~1,900장): 묶음마다 부품(jdParts.ts)이 조각이고, 부품을 누르면 그 부품의 도면들이 나온다.
 */
const LOOK: Record<string, Pick<Area, "tag" | "dir" | "around" | "extra" | "open">> = {
  e: { tag: "e-block", dir: [-0.75, 0.5, 1], around: ["ch-frame"] },
  ea: { tag: "ea-exh", dir: [-0.8, 0.5, 0.95], around: ["e-block", "ch-frame"] },
  el: { tag: "el-lamp", dir: [-0.8, 0.45, 1], around: ["cb-frame", "ch-hood"] },
  dt: { tag: "dt-gear", dir: [-0.6, 0.5, 1], around: ["ra-axle"], open: true },
  ra: { tag: "ra-axle", dir: [0.85, 0.5, 1], around: ["dt-range", "ch-rwheel"] },
  fa: { tag: "fa-axle", dir: [-1, 0.5, 0.95], around: ["ch-frame", "ch-fwheel"] },
  hy: { tag: "hy-scv", dir: [0.6, 0.6, 1], around: ["dt-range", "ra-axle"] },
  ri: { tag: "ri-link", dir: [1, 0.5, 0.95], around: ["ra-axle"] },
  fi: { tag: "fi-hitch", dir: [-1, 0.5, 0.95], around: ["ch-frame"] },
  ch: { tag: "ch-hood", dir: [-0.85, 0.42, 1] },
  cb: { tag: "cb-roof", dir: [-0.85, 0.4, 1] },
  os: { tag: "os-cons", dir: [-0.5, 0.6, 1], around: ["cb-seat", "cb-frame"] },
  ov: { tag: "ov", dir: [-0.35, 0.95, 1], extra: true },
};
const COVER = new Set(["ch-hood", "cb-glass", "cb-roof", "cb-frame", "dt-pq", "dt-range"]);
/** 책에 따로 나눈 도면이 없어도 늘 그리는 몸통: 빠지면 기계가 이 빠진 모양이 된다 */
const BODY = new Set(["e-block", "e-head", "e-water", "dt-pq", "dt-range", "ra-axle", "fa-axle", "ch-frame", "ch-hood", "ch-fwheel", "ch-rwheel", "ch-ffen", "cb-frame", "cb-glass", "cb-roof", "cb-seat"]);
/** 케이스 속에 있는 것: 전체에서 고르면 둘레가 비쳐 보이게 */
const INSIDE = new Set(["e-kit", "e-elec", "dt-gear", "dt-pq", "dt-ivt", "dt-range", "dt-mfwd", "dt-opt", "dt-wire", "ra-diff", "ra-brake", "hy-pump", "os-pedal", "os-shift", "os-hyd", "os-cons", "cb-seat", "cb-ac", "el-ecu", "el-wire", "ea-cold", "ea-ac", "ea-cool", "ea-air"]);

export const JD6M: Machine = {
  id: "jd6m", path: "/diagrams/jd6m-3d", file: MODEL_FILES.jd6m, model: "존디어", label: "존디어", title: "트랙터", short: "트랙터 전체",
  book: { all: true }, deep: true, dir: [-0.85, 0.42, 1], around: ["ch-frame", "ch-fwheel", "ch-rwheel"], rest: "", others: [],
  areas: JD_SECTIONS.map((s) => ({ key: s.key, name: s.name, hint: s.hint, ...LOOK[s.key] })),
  units: JD_GROUPS.map((g) => ({ key: g.key, area: g.section, name: g.name, hint: g.hint, figs: [g.key], cover: COVER.has(g.key), inside: INSIDE.has(g.key) })),
};

/** 속을 가리는 덮개가 따로 있는 묶음: 묶음만 볼 때 「덮개 벗기기」가 나온다 (시험이 모형과 맞춰 본다) */
export const JD_LIDDED = new Set("cb-frame cb-glass cb-roof ch-hood dt-ivt dt-opt dt-pq dt-range e-block e-gear e-head ra-axle".split(" "));
/** 이 책에 있는 묶음만 남긴 기계. labels는 묶음마다 이 책에 도면이 있는 부품들의 이름: 묶음만 볼 때 그 부품들을 벌려 보인다 */
export function jdMachine(keys: readonly string[], labels: Readonly<Record<string, Record<string, string>>> = {}): Machine {
  const has = new Set(keys), units = JD6M.units.filter((u) => has.has(u.key) || BODY.has(u.key)).map((u) => (labels[u.key] ? { ...u, labels: labels[u.key] } : u));
  const areas = JD6M.areas.filter((a) => units.some((u) => u.area === a.key && has.has(u.key)));
  // 이름표가 가리킬 묶음이 이 책에 없으면 그 부위의 첫 묶음으로
  return { ...JD6M, units, areas: areas.map((a) => (units.some((u) => u.key === a.tag) ? a : { ...a, tag: units.find((u) => u.area === a.key && has.has(u.key))!.key })) };
}
