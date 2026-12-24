import { AXLE } from "./axle3d";
import type { GroupSpec, Model3d, Part3d } from "./model3d";
import { PLANTER_BOOKS, PLANTER_PARTS } from "./planterBooks";
import { PLANTING } from "./planting3d";
import { SHAFTS } from "./shafts3d";
import { AXLE_6, PLANTING_6, SHAFTS_6 } from "./yr6d3d";

/**
 * 떼어 보는 3D 모형을 DA · DAG 부품책의 번호로: 네 권을 YR8D · YR6D 책과 하나씩 맞춰 보니 도면 안의 번호는 모두 같고, 그림 번호와 아래 부품번호만 다르다.
 * 새 책은 옛 책의 새 번호(-1)를 처음부터 쓰므로 기대번호로 가르던 설명이 없어지고, 이 책에서 새로 바뀐 것만 설명을 단다.
 */
type Fix = { code?: string; right?: string; name?: string; note?: string };
const newer = (no: string, code: string, from: string): Fix => ({ note: `새 번호 ${code} (도면 ${no}, ${from})` });
const since = (serial: string, d: string) => `기대 ${serial}부터, 직진(D) 사양은 ${d}부터`;
const COMMON: Record<string, Fix> = {
  "47-1": { code: "1C723C-21030" }, "47-4": { code: "1C7500-21070" }, "47-5": { code: "1C7100-21102-1", right: "1C7100-21112-1" }, "47-12": { code: "22312-080200", name: "평행핀" },
  "51-1": { code: "1C7230-22401" }, "51-3": { code: "1C7500-23480", name: "오일시일 40X68X15" },
  "102-10": { code: "1C7500-61512" }, "102-33": { code: "1C7200-62331" }, "102-35": { code: "1C7500-62651" }, "102-39": { code: "1C7500-62601" },
  "111-33": { code: "1C723C-66602", right: "1C723C-66612" }, "111-42": { code: "1C723C-66771", right: "1C723C-66781" }, "111-56": { code: "1C6560-66140-2" },
  "111-43": { note: "새 번호 1C754C-66700 (2026년 1월부터)" }, "111-50": { note: "새 번호 1C754C-66930 (2026년 1월부터)" },
  "35-2": { code: "1C7230-16211" }, "64-3": { code: "1C7200-26112" },
};
const OWN: Record<string, Record<string, Fix>> = {
  YR8DA: { "102-17": newer("17-1", "1C740C-62302", since("F500252", "F600571")), "102-42": newer("42-1", "1C7890-62900", since("F501175", "F601603")), "64-15": newer("15-1", "1C7230-26212", since("F501177", "F601603")) },
  YR8DAG: { "102-17": { code: "1C740C-62302" }, "64-15": newer("15-1", "1C7230-26212", "2026년 2월부터") },
  YR6DA: { "47-5": { code: "1C7100-21101-1", right: "1C7100-21112-1" }, "102-17": newer("17-1", "1C740C-62302", since("F500776", "F600392")), "102-42": newer("42-1", "1C7890-62900", since("F502312", "F600640")), "64-15": newer("15-1", "1C7230-26212", since("F502312", "F600640")) },
  YR6DAG: { "47-5": { code: "1C7100-21102", right: "1C7100-21112-1" }, "102-17": { code: "1C740C-62302" }, "102-42": { code: "1C7890-62900" }, "64-15": newer("15-1", "1C7230-26212", "2026년 2월부터") },
};
/** 바탕 책의 새 번호를 알려 주던 설명 */
const CODE = /\d[0-9A-Z]{4,5}-\d{5}/;

function inBook(m: Model3d, first: Model3d, model: string): Model3d {
  const { figs, zones, dense } = PLANTER_PARTS[model], fixes = { ...COMMON, ...OWN[model] };
  const say = (t: string) => t.replace(/Fig\.(\d+)/g, (_, n: string) => `Fig.${figs[n]}`);
  const part = ({ note, ...p }: Part3d): Part3d => {
    const fix = fixes[p.key] ?? {}, told = fix.note ?? (note && !CODE.test(note) ? say(note) : undefined);
    return { ...p, no: say(p.no), code: fix.code ?? p.code, name: fix.name ?? p.name, ...(fix.right && { right: { ...p.right, code: fix.right } }), ...(told && { note: told }) };
  };
  return {
    ...m, model, version: true,
    about: `${first.about.replace(/Fig\.[\d·]+/, `Fig.${dense}`)} 모양은 ${m.model}와 같고, 번호는 ${model} 부품책(${PLANTER_BOOKS[model].edition})의 것이에요.`,
    parts: m.parts.map(part),
    groups: m.groups.map((g): GroupSpec => ({ ...g, fig: { L: g.fig.L && figs[g.fig.L], R: g.fig.R && figs[g.fig.R] } })),
    whole: { ...m.whole, ...(m.whole.zones && { zones: m.whole.zones.map((z) => ({ ...z, figs: zones[z.key].split(" ") })) }) },
  };
}

const versions = (list: Model3d[], models: string[]) => models.flatMap((model) => list.map((m, i) => inBook(m, [AXLE, PLANTING, SHAFTS][i], model)));
export const PLANTER_VERSIONS: Model3d[] = [...versions([AXLE, PLANTING, SHAFTS], ["YR8DA", "YR8DAG"]), ...versions([AXLE_6, PLANTING_6, SHAFTS_6], ["YR6DA", "YR6DAG"])];
