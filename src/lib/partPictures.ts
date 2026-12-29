import { jdParts } from "./jdParts";
import { groupOfKey, JD_GROUPS, JD_SECTIONS, sectionOfKey } from "./jdSections";
import { MODEL_FILES } from "./modelFiles";

/**
 * 부위 그림: 3D 모형의 부위(엔진, 미션 …)를 하나씩 찍어 한 장에 늘어놓은 것 (src/assets/models/parts). 글보다 그림으로 고르는 것이 빠르다.
 * 그림은 모형과 재질을 그대로 찍은 것이라, 모형이나 look.ts를 고치면 다시 찍는다. 칸 차례가 부위 차례와 다르면 시험(partPictures.test.ts)이 알려 준다.
 */
const FILES = import.meta.glob<string>("../assets/models/parts/*.webp", { eager: true, query: "?url", import: "default" });
const COLS = 6;
/** 그림에 늘어놓은 부위의 차례: 모형 이름들 → 부위 */
const ORDER: [string, string][] = [
  ["yr8d yr6d", "body deck frame engine electric mission front rear shafts lift planting leveler table marker fert auto"],
  ["yr08 yr06", "body deck frame engine fuel electric mission front rear shafts lift planting leveler table marker fert auto spray"],
  ["vp60 yr60 vp80", "body deck frame engine electric mission front rear shafts lift planting leveler table marker fert"],
  ["combine6115 combine6140 combine5101 combine570 combine470 combineaw combine573 combine465", "head cab ctrl engine hyd mission track counter thresh sort straw tank auger elec"],
  ["yh6115 yh7115 yh6140 yh5101 yh470 aw6114 aw7114 aw573 aw465", "cover divider pick frame cutter drive star low upper tail"],
  ["yh1150", "reel header feeder cab thresh sort conv body tank auger engine spread track"],
  ["yh700m", "reel header feeder cab ctrl engine mission track thresh sort conv body tank auger spread elec"],
  ["yt490", "bonnet engine cool exh faxle frame mission gear pto raxle lift hitch ctrl cab room air elec delta loader"],
  ["ym359", "bonnet engine cool exh faxle clutch gear pto raxle lift hitch ctrl body elec opt"],
  ["srf6000", "frame fold drive rotor wheel"],
  ["wlz6100", "hitch frame fold cover rotor board elec"],
];
export const PART_SHEETS: Record<string, string[]> = {
  ...Object.fromEntries(ORDER.flatMap(([names, keys]) => names.split(" ").map((n) => [n, keys.split(" ")]))),
  jd6m: JD_SECTIONS.map((s) => s.key), "jd6m-units": JD_GROUPS.map((g) => g.key),
};
/** 존디어 부품 그림은 부위마다 한 장 (jd6m-p-ra): 고른 부위의 것만 받는다 */
export const jdPartKeys = (section: string) => JD_GROUPS.filter((g) => g.section === section).flatMap((g) => jdParts(g.key).map((p) => `${g.key}_${p.key}`));
const NAMES = new Map(Object.entries(MODEL_FILES).map(([name, file]) => [file, name]));

export type PartPicture = { src: string; size: string; at: string };
const cut = (sheet: string, key: string, keys = PART_SHEETS[sheet]): PartPicture | null => {
  const src = FILES[`../assets/models/parts/${sheet}.webp`], i = keys?.indexOf(key) ?? -1;
  if (!src || i < 0) return null;
  const rows = Math.ceil(keys.length / COLS), y = Math.floor(i / COLS);
  return { src, size: `${COLS * 100}% ${rows * 100}%`, at: `${((i % COLS) / (COLS - 1)) * 100}% ${rows > 1 ? (y / (rows - 1)) * 100 : 0}%` };
};
/** 이 모형의 부위 그림. 아직 찍지 않은 부위는 null */
export const areaPicture = (file: string, area: string) => cut(NAMES.get(file) ?? "", area);
/** 존디어 부위(ra)나 묶음(ra-diff)의 그림 */
export const jdPicture = (key: string) => cut(JD_SECTIONS.some((s) => s.key === key) ? "jd6m" : "jd6m-units", key) ?? cut("jd6m-units", key);
/** 존디어 부품(ra-diff, gear)의 그림. 이름을 모르는 「그 밖」은 묶음 그림으로 */
export const jdPartPicture = (group: string, part: string) => {
  const s = sectionOfKey(groupOfKey(group)?.key)?.key;
  return (s && cut(`jd6m-p-${s}`, `${group}_${part}`, jdPartKeys(s))) || jdPicture(group);
};
