import { AXLE } from "./axle3d";
import type { GroupSpec, Model3d, Part3d } from "./model3d";
import { PLANTER_BOOKS, PLANTER_PARTS } from "./planterBooks";
import { PLANTING } from "./planting3d";
import { SHAFTS } from "./shafts3d";
import { AXLE_6, PLANTING_6, SHAFTS_6 } from "./yr6d3d";

/**
 * 떼어 보는 3D 모형을 DA · DAG · 신모델(YR08 · YR06) 부품책의 번호로: DA · DAG 네 권을 YR8D · YR6D 책과 하나씩 맞춰 보니 도면 안의 번호는 모두 같고, 그림 번호와 아래 부품번호만 다르다.
 * 신모델 두 권은 도면 안의 번호도 다시 매겼다(MOVED). 로터케이스 · 식부아암 · 아암커버는 새 부품이고, 나머지는 옛 부품을 그대로 쓴다.
 * 새 책은 옛 책의 새 번호(-1)를 처음부터 쓰므로 기대번호로 가르던 설명이 없어지고, 이 책에서 새로 바뀐 것만 설명을 단다.
 */
type Fix = { /** 도면의 번호 (오른쪽 도면에서 다르면 noRight) */ no?: string; noRight?: string; code?: string; right?: string; name?: string; note?: string };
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
/** 신모델 책에서 바뀐 도면 번호: 묶음 → 옛 번호>새 번호 (오른쪽 도면이 다르면 왼쪽/오른쪽) */
const MOVED: Record<string, string> = {
  "47": "11>13 12>14 13>15 14>16 15>17 16>18 17>19 18>20 19>21 20>22 21>11 22>23 23>24 24>25",
  "111": "3>5 4>6/12 5>7/14 6>8/6 7>9/7 8>10/8 9>11/9 10>12/10 11>13/11 12>14/13 13>15 14>16 15>17 16>20 17>21 18>22 19>23 20>24 21>25 22>26 23>28 24>29 25>30 26>31 27>32 28>33 29>34 30>19 32>40 33>38 34>41 35>42 "
    + "36>43 37>44 38>45 39>46 40>47 41>49 42>39 43>48 44>50 45>51 46>52 47>53 48>54 49>55 50>56 51>57 52>59 53>61 54>62 55>36 56>1 57>2",
  "102": "42>43 43>42", "32": "3>4 4>5 5>3", "35": "3>4 4>5 5>3",
};
const FRESH: Record<string, Fix> = {
  "47-21": { code: "172B02-36350", note: "스프링와셔 10(도면 12번, 22217-100000)을 끼워서 조여요" },
  "102-17": { code: "1C740C-62302" }, "102-42": { code: "1C7890-62900" },
  "111-4": { code: "1C7890-66060", right: "1C7890-66260" }, "111-5": { code: "1C7890-66070", right: "1C7890-66270" }, "111-30": { code: "1C754C-66360", name: "볼트 M6X20" },
  "111-33": { code: "1C7890-66160", right: "1C7890-66360" }, "111-42": { code: "1C7890-66170", right: "1C7890-66370" }, "111-43": { code: "1C754C-66700" }, "111-50": { code: "1C754C-66930" },
  "111-44": { code: "1C754C-66790", name: "오일캡", note: "O링 1AP8(도면 58번, 24311-000080)이 같이 들어가요" },
  "32-5": { code: "1E8361-35430", name: "베어링 6206R" }, "35-5": { code: "1A1680-29180", name: "베어링 6205R" }, "55-4": { code: "1E8379-54580", name: "베어링 6305" }, "64-15": { code: "1C7230-26212" },
};
const OWN_FRESH: Record<string, Record<string, Fix>> = { YR08: { "67-2": { code: "1C724C-27501" } }, YR06: { "67-2": { code: "1C723C-27501" }, "111-57": { code: "1C7080-66140-1", right: "1C7080-66140" } } };
/** 47-13 → 도면 번호 15 */
const movedOf = (key: string): Pick<Fix, "no" | "noRight"> => {
  const [fig, no] = key.split("-"), to = MOVED[fig]?.split(" ").find((x) => x.startsWith(`${parseInt(no, 10)}>`))?.split(">")[1].split("/");
  return to ? { no: to[0], noRight: to[1] ?? to[0] } : {};
};
/** 바탕 책의 새 번호를 알려 주던 설명 */
const CODE = /\d[0-9A-Z]{4,5}-\d{5}/;

function inBook(m: Model3d, first: Model3d, model: string): Model3d {
  const { figs, zones, dense } = PLANTER_PARTS[model], own = OWN_FRESH[model], fixes = { ...COMMON, ...(own ? { ...FRESH, ...own } : OWN[model]) };
  const say = (t: string) => t.replace(/Fig\.(\d+)/g, (_, n: string) => `Fig.${figs[n]}`);
  const part = ({ note, ...p }: Part3d): Part3d => {
    const fix: Fix = { ...fixes[p.key], ...(own && movedOf(p.key)) }, told = fix.note ?? (note && !CODE.test(note) ? say(note) : undefined);
    const right = { ...p.right, ...(fix.right && { code: fix.right }), ...(fix.noRight && { no: fix.noRight }) };
    return { ...p, no: fix.no ?? say(p.no), code: fix.code ?? p.code, name: fix.name ?? p.name, ...(Object.keys(right).length > 0 && { right }), ...(told && { note: told }) };
  };
  return {
    ...m, model, version: true,
    about: `${first.about.replace(/Fig\.[\d·]+/, `Fig.${dense}`)} ${own && first === PLANTING ? `모양은 ${m.model} 것이라 신모델에서 새로 바뀐 로터케이스 · 식부아암 · 아암커버는 조금 달라요.` : `모양은 ${m.model}와 같아요.`} 번호는 ${model} 부품책(${PLANTER_BOOKS[model].edition})의 것이에요.`,
    parts: m.parts.map(part),
    groups: m.groups.map((g): GroupSpec => ({ ...g, fig: { L: g.fig.L && figs[g.fig.L], R: g.fig.R && figs[g.fig.R] } })),
    whole: { ...m.whole, ...(m.whole.zones && { zones: m.whole.zones.map((z) => ({ ...z, figs: zones[z.key].split(" ") })) }) },
  };
}

const versions = (list: Model3d[], models: string[]) => models.flatMap((model) => list.map((m, i) => inBook(m, [AXLE, PLANTING, SHAFTS][i], model)));
export const PLANTER_VERSIONS: Model3d[] = [...versions([AXLE, PLANTING, SHAFTS], ["YR8DA", "YR8DAG", "YR08"]), ...versions([AXLE_6, PLANTING_6, SHAFTS_6], ["YR6DA", "YR6DAG", "YR06"])];
