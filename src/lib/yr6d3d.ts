import { AXLE } from "./axle3d";
import type { GroupSpec, Model3d, Part3d, Vec, Zone } from "./model3d";
import { MODEL_FILES } from "./modelFiles";
import { PLANTING } from "./planting3d";
import { SHAFTS } from "./shafts3d";

/**
 * YR6D(6조)의 자세한 3D 모형. 앞차축·식부암·베벨케이스·시일은 YR8D와 부품번호도 도면의 번호도 같아서(부품책 0CNP6-M04331과 0CNP6-M04321을 하나씩 맞춰 봤다)
 * YR8D의 부품표를 그대로 쓰고, 다른 그림 번호와 다른 부품번호만 바꾼다. 다른 것은 긴 축 두 개와 테이퍼핀뿐이다. (DA · DAG 부품책은 planterVersions3d.ts)
 */
const FIGS: Record<string, string> = { "30": "29", "47": "46", "48": "47", "49": "48", "50": "49", "51": "50", "63": "62", "102": "99", "111": "108", "112": "109", "32": "31", "54": "53", "55": "54", "35": "34", "67": "66", "64": "63" };
const CODES: Record<string, string> = { "54-1": "1C7130-23150-2", "67-2": "1C7230-27500", "111-56": "1C6560-66140-2" };
/** 새 번호로 바뀐 기대번호는 기종마다 다르다 (YR8D → YR6D) */
const SERIALS: Record<string, string> = { F800002: "F600002", F800446: "F601263", F801226: "F603442" };
const say = (t: string) => t.replace(/Fig\.(\d+)/g, (_, n: string) => `Fig.${FIGS[n]}`).replace(/F80\d{4}/g, (s) => SERIALS[s]);

type Change = { id: string; path: string; file?: string; about: string; whole?: Partial<Model3d["whole"]>; /** 가운데가 짧은 모형: 앞뒤 자리를 옮긴다 */ x?: (x: number) => number };
function six(m: Model3d, c: Change): Model3d {
  const at = (v: Vec): Vec => (c.x ? [c.x(v[0]), v[1], v[2]] : v), w = m.whole;
  return {
    ...m, id: c.id, path: c.path, file: c.file ?? m.file, model: "YR6D", about: c.about,
    parts: m.parts.map((p): Part3d => ({ ...p, no: say(p.no), code: CODES[p.key] ?? p.code, ...(p.note && { note: say(p.note) }), ...(p.tip && { tip: at(p.tip) }) })),
    groups: m.groups.map((g): GroupSpec => ({ ...g, fig: { L: g.fig.L && FIGS[g.fig.L], R: g.fig.R && FIGS[g.fig.R] }, ...(g.tag && { tag: { ...g.tag, tip: at(g.tag.tip) } }) })),
    whole: {
      ...w, tag: { ...w.tag, tip: at(w.tag.tip), ...(w.tag.right && { right: { ...w.tag.right, tip: at(w.tag.right.tip) } }) },
      ...(w.names && { names: w.names.map((n) => ({ ...n, tip: at(n.tip) })) }), ...(w.frame && { frame: { min: at(w.frame.min), max: at(w.frame.max) } }), ...c.whole,
    },
  };
}

/** 6조는 식부부의 한쪽이 300씩 좁고(로터 세 조), 가로로 긴 것의 도면이 다르다 */
const ZONES: Record<string, Partial<Zone>> = {
  "w-table": { figs: ["128", "129", "131", "132", "134", "135", "136", "137", "138", "139", "140", "141", "143", "144"], tip: [-520, 520, 600] },
  "w-floats": { figs: ["119", "120", "121"] },
  "w-center": { hint: "엔진 힘을 세 조로 나누는 가운데 케이스", figs: ["100"], tip: [-300, 120, 60] },
  "w-shafts": { figs: ["104"], tip: [-272, 0, 300] },
  "w-frame": { hint: "세 조가 붙는 긴 각관과 취부 볼트", figs: ["101", "103"], tip: [-368, 20, 850] },
};

export const AXLE_6 = six(AXLE, { id: "axle6", path: "/diagrams/yr6d-axle3d", about: `${AXLE.about} 앞차축은 YR8D와 부품번호가 모두 같아요.` });
export const PLANTING_6 = six(PLANTING, {
  id: "planting6", path: "/diagrams/yr6d-planting3d", file: MODEL_FILES.planting6,
  about: PLANTING.about.replace("Fig.214·215", "Fig.197·198"),
  whole: {
    hint: PLANTING.whole.hint.replace("네 조", "세 조"), units: { ...PLANTING.whole.units!, at: [600, 0, -600] },
    zones: PLANTING.whole.zones!.map((z) => ({ ...z, ...ZONES[z.key] })),
  },
});
/** 미션 뒤(x 440)에서 뒤차축 앞(780) 사이가 155 짧다: scripts/models/shapes.py의 SHORT와 같은 자리 */
const shorter = (x: number) => x - 155 * Math.min(1, Math.max(0, (x - 440) / 340));
export const SHAFTS_6 = six(SHAFTS, { id: "shafts6", path: "/diagrams/yr6d-shafts3d", file: MODEL_FILES.shafts6, x: shorter, about: `${SHAFTS.about} 시일과 베어링은 YR8D와 같고, 가운데 긴 축 두 개는 YR6D 것이 짧아서 번호가 달라요.` });
