import type { Area, Machine, Unit } from "./machine3d";
import { BOTH_6114, HEAD_6114 } from "./combineAw";
import { COMBINE4_NEAR } from "./combine4Near";
import { COMBINE5_NEAR } from "./combine5Near";
import { COMBINE7_NEAR } from "./combine7Near";
import { COMBINE_NEAR } from "./combineNear";
import { COMBINE465_NEAR } from "./combine465Near";
import { COMBINE573_NEAR } from "./combine573Near";
import { HEAD_465, HEAD_473, HEAD_573, SPECS_473, SPECS_573 } from "./combineOld";
import { HEAD_470, HEAD_5101, HEAD_570, NAMES_470, PAGES_470, SPECS_470, SPECS_5101 } from "./combineSmall";
import { MODEL_FILES } from "./modelFiles";

/**
 * 콤바인 예취부 3D(6조 YH6115 · YH6140, 7조 YH7115 · YH7140, 5조 YH5101 · YH570, 4조 YH470, 앞선 계열 6조 AW6114 · 7조 AW7114 · 5조 AW573 · 4조 AW465 · AW473)의 부위표. 모형은 scripts/models/yh6115.py, 쓰는 화면과 규칙은 이앙기 전체(machine3d.ts)와 같다.
 * 부품책은 6조와 7조가 한 권이다(YH6115 · YH7115 본체 0CNP6-M05021). 표의 수량 칸을 보고 6조에 쓰이는 그림은 figs, 7조에만 쓰이는 그림은 alt에 적고,
 * alt가 있는 묶음에서 두 기종이 같이 쓰는 그림은 BOTH에 적는다. 화면은 이것을 6조(sixOf)와 7조(sevenOf)로 나눠 따로 고르게 한다.
 * 예취부 그림(14~126 · 207 · 208 · 320 · 328 · 366 · 367 · 372 · 373)은 모두 6조나 7조의 한 묶음(또는 others)에 들어간다.
 */
const AREAS: Area[] = [
  { key: "cover", name: "커버 · 등", hint: "위 커버, 방진커버, 옆 커버, 옆 등", tag: "topcover", dir: [-1, 0.5, 0.9] },
  { key: "divider", name: "분초판", hint: "앞 끝 분초판, 오른쪽 분초판, 옆 봉 받침", tag: "divider", dir: [-1, 0.6, 0.6] },
  { key: "pick", name: "인기 · 픽업", hint: "픽업케이스, 체인과 이, 위쪽 횡축, 인기변속", tag: "pickc", dir: [-1, 0.5, 0.8] },
  { key: "frame", name: "예취 프레임", hint: "아래 프레임, 가운데 프레임", tag: "frame", dir: [-0.8, 0.8, 1] },
  { key: "cutter", name: "예취날", hint: "왼쪽·오른쪽 날, 날 구동", tag: "knifel", dir: [-0.8, 1, 0.6] },
  { key: "drive", name: "구동케이스 · 일자 · T자", hint: "투입케이스, 일자, T자, 좌우 케이스, 입력 벨트", tag: "input", dir: [-0.7, 1.1, -0.9] },
  { key: "star", name: "스타휠 · 끌어모음", hint: "스타휠 6개, 끌어모음프레임, 레이크인케이스", tag: "starl", dir: [-0.8, 0.9, 0.8] },
  { key: "low", name: "하부반송", hint: "아래쪽 반송체인과 가이드", tag: "lowl", dir: [-0.6, 1, 0.8] },
  { key: "upper", name: "상부반송", hint: "위쪽 반송케이스, 롤러, 가이드", tag: "upl", dir: [-0.7, 0.9, 0.9] },
  { key: "tail", name: "종반송 · 보조반송", hint: "뒤로 넘기는 체인과 가이드", tag: "vert", dir: [0.7, 0.8, 1] },
];

type Row = Unit & { /** 7조에만 쓰는 그림 */ alt?: string[] };
const u = (area: string, key: string, name: string, hint: string, figs: string, alt = "", more: Partial<Unit> = {}): Row =>
  ({ key, area, name, hint, figs: figs.split(" "), ...(alt && { alt: alt.split(" ") }), ...more });
const COVER = { cover: true }, INSIDE = { inside: true };

const UNITS: Row[] = [
  u("cover", "topcover", "위 커버 · 방진커버", "맨 위 빨간 커버와 뒤쪽 검은 덮개", "14 56", "16", COVER),
  u("cover", "sidecover", "옆 커버", "양옆의 세모난 커버와 받침", "54", "", COVER),
  u("cover", "lamps", "옆 등", "양옆의 등 두 개씩", "55", "", COVER),
  u("cover", "sidebox", "아래 옆 커버 · 옆 봉", "아래쪽 빨간 커버, 왼쪽 긴 봉", "15", "17", COVER),

  u("divider", "divider", "분초판", "앞 끝에서 벼를 가르는 판", "65", "66"),
  u("divider", "rdivider", "오른쪽 분초판", "맨 오른쪽 하나", "67"),
  u("divider", "sideguide", "옆 봉 받침", "왼쪽 긴 봉을 잡는 판과 대", "68"),

  u("pick", "pickl", "왼쪽 픽업케이스", "맨 왼쪽 하나", "49", "", COVER),
  u("pick", "pickc", "가운데 픽업케이스", "가운데 네 개", "50 51", "52", COVER),
  u("pick", "pickr", "오른쪽 픽업케이스", "맨 오른쪽 하나", "48", "", COVER),
  u("pick", "pickchain", "인기체인 · 롤러", "체인에 달린 이, 롤러, 스프로켓", "53"),
  u("pick", "pickshaft", "인기횡축", "맨 위를 가로지르는 관과 축", "40", "43", INSIDE),
  u("pick", "pickcase", "인기 구동케이스", "횡축에서 픽업케이스로 내려가는 케이스", "41 42", "44 45", INSIDE),
  u("pick", "pickspeed", "인기변속 레버", "변속 레버와 연결대", "46", "47"),

  u("frame", "frame", "예취 프레임", "가로대와 앞으로 뻗은 관 일곱 개", "57", "58", INSIDE),
  u("frame", "topframe", "가운데 프레임", "위 가로대에서 투입케이스로 내려오는 관", "69", "70", INSIDE),

  u("cutter", "knifel", "왼쪽 예취날", "날, 받침, 누름쇠", "61", "63 366", INSIDE),
  u("cutter", "knifer", "오른쪽 예취날", "날, 받침, 누름쇠", "62", "64 367", INSIDE),
  u("cutter", "crankl", "왼쪽 날 구동", "날을 좌우로 움직이는 암", "59", "", INSIDE),
  u("cutter", "crankr", "오른쪽 날 구동", "날을 좌우로 움직이는 암", "60", "", INSIDE),

  u("drive", "input", "투입케이스", "뒤쪽 풀리로 힘이 들어오는 케이스", "18 38", "28", INSIDE),
  // 일자와 T자는 한 도면(6조 19, 7조 29)에 같이 있다: 부품번호로 가린다. 일자는 6조·7조가 같고 T자는 다르다
  u("drive", "icase", "일자", "투입케이스와 T자를 잇는 관, 도면 3번", "19", "29", { inside: true, parts: ["1E6A80-11201"] }),
  u("drive", "tcase", "T자", "일자 앞에서 좌우로 갈라짐, 도면 4번", "19 39", "29", { inside: true, parts: ["1E6C70-11211", "1E6C70-11210"] }),
  u("drive", "lcase", "왼쪽 케이스", "T자 앞에서 왼쪽 끝까지", "20", "30", INSIDE),
  u("drive", "rcase", "오른쪽 케이스", "T자 앞에서 오른쪽 끝까지", "24", "34", INSIDE),
  u("drive", "column", "인기 구동 기둥", "왼쪽 케이스에서 인기변속까지 올라가는 관", "25", "35", INSIDE),
  u("drive", "leftlow", "왼쪽 반송 구동", "기둥 옆에서 왼쪽 하부·상부반송으로", "26", "36", INSIDE),
  u("drive", "lowdrive", "하부반송 구동", "T자 뒤 구멍에서 위로", "22", "32", INSIDE),
  u("drive", "vertdrive", "종반송 구동", "하부반송 구동 옆으로", "27", "37", INSIDE),
  u("drive", "rakedrive", "끌어모음 구동", "T자 앞 구멍에서 위로, 체인케이스", "23", "33", INSIDE),
  u("drive", "auxdrive", "상부·보조반송 구동", "투입케이스에서 위로", "21", "31", INSIDE),
  u("drive", "belt", "예취 구동 벨트", "본체에서 투입케이스로 오는 벨트, 텐션", "207 208"),

  u("star", "starl", "스타휠 (왼쪽)", "맨 왼쪽", "72", "", INSIDE),
  u("star", "starcl", "스타휠 (가운데 왼쪽)", "둘째, 셋째", "73", "74", INSIDE),
  u("star", "starcr", "스타휠 (가운데 오른쪽)", "넷째, 다섯째", "75", "76 77", INSIDE),
  u("star", "starr", "스타휠 (오른쪽)", "맨 오른쪽", "71", "", INSIDE),
  u("star", "framel", "끌어모음프레임 (왼쪽)", "왼쪽 스타휠을 잡는 틀", "80", "81", INSIDE),
  u("star", "framecl", "끌어모음프레임 (가운데 왼쪽)", "둘째, 셋째 스타휠을 잡는 틀", "82", "83", INSIDE),
  u("star", "framecr", "끌어모음프레임 (가운데 오른쪽)", "넷째, 다섯째 스타휠을 잡는 틀", "84", "85 86", INSIDE),
  u("star", "framer", "끌어모음프레임 (오른쪽)", "오른쪽 스타휠과 오른쪽 기둥", "78", "79", INSIDE),
  u("star", "rakecase", "레이크인케이스", "가운데 스타휠을 돌리는 케이스", "87", "", INSIDE),

  u("low", "lowr", "오른쪽 하부반송", "긴 체인, 롤러, 가이드", "89", "90", INSIDE),
  u("low", "lowc", "가운데 하부반송", "체인, 롤러, 가이드", "93", "94", INSIDE),
  u("low", "lowl", "왼쪽 하부반송", "체인, 롤러, 가이드", "91", "92", INSIDE),
  u("low", "lowguide", "왼쪽 하부반송 구동", "스프로켓과 텐션 롤러", "88", "", INSIDE),

  u("upper", "upr", "오른쪽 상부반송", "케이스, 체인과 이, 롤러", "95 100", "96 101", INSIDE),
  u("upper", "upc", "가운데 상부반송", "케이스, 롤러, 구동", "97 104 107", "108 110 105 109 106", INSIDE),
  u("upper", "upl", "왼쪽 상부반송", "케이스, 체인과 이, 롤러", "98 102", "99 103", INSIDE),
  u("upper", "guider", "오른쪽 상부 가이드", "이삭 쪽을 받치는 판", "111", "112", INSIDE),
  u("upper", "guidec", "가운데 상부 가이드", "벼를 모으는 봉", "113", "114", INSIDE),
  u("upper", "guidel", "왼쪽 상부 가이드", "이삭 쪽을 받치는 판", "115", "116", INSIDE),
  u("upper", "holdguide", "상부 잡이가이드", "벼를 눌러 주는 봉", "117", "118", INSIDE),

  u("tail", "vert", "종반송", "뒤로 넘기는 체인과 가이드", "119 120 122", "", INSIDE),
  u("tail", "vertguide", "세로 잡이가이드", "체인에 벼를 눌러 주는 봉과 스프링", "121", "", INSIDE),
  u("tail", "aux", "보조반송", "체인케이스", "123", "", INSIDE),
  u("tail", "auxframe", "보조반송 가이드", "틀, 이삭 길이 센서, 작업등", "124", "125", INSIDE),
  u("tail", "link", "연결반송 가이드", "탈곡부로 이어지는 봉", "126", "", INSIDE),
];

const split = (s: string) => s.split(" ");
/** 6조와 7조가 같이 쓰는 그림 (alt가 있는 묶음에서만 적는다: 나머지 묶음은 두 기종이 같은 그림을 쓴다) */
const BOTH = { YH6115: "56 50 51 38 39", YH6140: "51 52 39 40" };
const sixOf = (rows: Row[]): Unit[] => rows.map(({ alt: _alt, ...x }) => x);
/** 7조는 자리나 개수가 다르다. 레이크인케이스(YH6115 Fig.87)는 6조에만 있다 */
const WORDS_7: Record<string, Partial<Unit>> = {
  divider: { hint: "앞 끝에서 벼를 가르는 판, 큰 것 넷과 작은 것 셋" }, pickc: { hint: "가운데 다섯 개" }, frame: { hint: "가로대와 앞으로 뻗은 관 여덟 개" },
  tcase: { parts: ["1E6A86-11213", "1E6A86-11212"] }, rakedrive: { hint: "T자 앞 구멍에서 곧게 위로, 가운데 반송까지 돌림" },
  starcr: { hint: "넷째, 다섯째, 여섯째" }, framecr: { hint: "넷째부터 여섯째 스타휠을 잡는 틀" }, framecl: { hint: "둘째, 셋째 스타휠을 잡는 틀과 위에서 내려온 관" },
  lowc: { hint: "짧은 체인 두 벌, 롤러, 가이드" }, upc: { hint: "왼쪽은 체인 케이스, 오른쪽은 손가락 달린 바퀴" },
};
const sevenOf = (rows: Row[], both: string): Unit[] => rows.filter((x) => x.key !== "rakecase").map(({ alt, ...x }) => {
  const kept = alt ? x.figs.filter((f) => split(both).includes(f)) : x.figs;
  return { ...x, ...WORDS_7[x.key], figs: alt && kept[0] !== x.figs[0] ? [...alt, ...kept] : [...kept, ...(alt ?? [])] };
});
const star = (hint: string): Area[] => AREAS.map((a) => (a.key === "star" ? { ...a, hint } : a));
const others = (pedal: string, chain: string): Machine["others"] => [{ name: "페달 · 배선", figs: split(pedal) }, { name: "반송체인 한 벌", figs: [chain] }];

/** YH6115 (6조): 부품책 0CNP6-M05021 본체 */
export const YH6115: Machine = {
  id: "yh6115", path: "/diagrams/yh6115-head3d", file: MODEL_FILES.yh6115, model: "YH6115 / YH7115", label: "YH6115", size: "6조", book: { part: "본체" },
  title: "콤바인 예취부", short: "콤바인 예취부", dir: [-1, 0.5, 0.8], areas: AREAS, around: ["frame", "tcase", "icase", "input", "lcase", "rcase"], near: COMBINE_NEAR, units: sixOf(UNITS),
  others: others("320 328", "372"),
  rest: "페달, 배선, 반송체인", only: "예취부",
};
/** YH7115 (7조): 같은 책의 7조 그림. 분초판 8개 · 픽업케이스 7개 · 스타휠 7개이고 T자의 왼쪽 팔이 길다. 부품책의 7조 그림과 실물 사진으로 그렸다 */
export const YH7115: Machine = {
  ...YH6115, version: true, m: "YH7115", label: "YH7115", size: "7조", file: MODEL_FILES.yh7115, near: COMBINE7_NEAR, areas: star("스타휠 7개, 끌어모음프레임"), units: sevenOf(UNITS, BOTH.YH6115),
  others: others("320 328", "373"),
};

/**
 * YH6140 · YH7140의 그림 번호: 묶음 → [6조, 7조에만] (같이 쓰는 그림은 BOTH). 두 부품책을 부품번호로 하나씩 견줘 옮긴 표라, 번호만 보고 미루어 채우지 않는다.
 * 이 책은 한 권이고 제목에 책 이름이 없다. 끌어모음 구동케이스(YH6115 Fig.87)는 그림이 따로 없다. 예취부 그림은 15~128 · 209 · 210 · 310 · 317 · 356 · 357.
 */
const FIGS_6140: Record<string, [string, string?]> = {
  topcover: ["15 58", "17 59"], sidecover: ["56"], lamps: ["57"], sidebox: ["16", "18"],
  divider: ["68", "69"], rdivider: ["70"], sideguide: ["71"],
  pickl: ["50"], pickc: ["51 52", "53"], pickr: ["49"], pickchain: ["54 55"], pickshaft: ["41", "44"], pickcase: ["42 43", "45 46"], pickspeed: ["47", "48"],
  frame: ["60", "61"], topframe: ["72", "73"],
  knifel: ["64", "66"], knifer: ["65", "67"], crankl: ["62"], crankr: ["63"],
  input: ["19 39", "29"], icase: ["20", "30"], tcase: ["20 40", "30"], lcase: ["21", "31"], rcase: ["25", "35"], column: ["26", "36"], leftlow: ["27", "37"],
  lowdrive: ["23", "33"], vertdrive: ["28", "38"], rakedrive: ["24", "34"], auxdrive: ["22", "32"], belt: ["209 210"],
  starl: ["75"], starcl: ["76", "77"], starcr: ["78", "79 80"], starr: ["74"], framel: ["83", "84"], framecl: ["85", "86"], framecr: ["87", "88 89"], framer: ["81", "82"],
  lowr: ["91", "92"], lowc: ["95", "96"], lowl: ["93", "94"], lowguide: ["90"],
  upr: ["97 102", "98 103"], upc: ["99 106 109", "110 112 107 111 108"], upl: ["100 104", "101 105"],
  guider: ["113", "114"], guidec: ["115", "116"], guidel: ["117", "118"], holdguide: ["119", "120"],
  vert: ["121 122 124"], vertguide: ["123"], aux: ["125"], auxframe: ["126", "127"], link: ["128"],
};
/** 이 책에서 자리나 번호가 다르게 나오는 것 */
const WORDS_6140: Record<string, Partial<Unit>> = {
  icase: { hint: "투입케이스와 T자를 잇는 관, 도면 1번" },
  tcase: { hint: "일자 앞에서 좌우로 갈라짐, 도면 2번", parts: ["1E6E10-11210"] },
};
const rowsOf = (figs: Readonly<Record<string, [string, string?]>>, words: Record<string, Partial<Unit>>): Row[] => UNITS.flatMap((x): Row[] => {
  const f = figs[x.key];
  return f ? [{ ...x, ...words[x.key], figs: split(f[0]), alt: f[1]?.split(" ") }] : [];
});
const UNITS_6140 = rowsOf(FIGS_6140, WORDS_6140);
/** 배치는 YH6115와 같고 T자와 커버, 그림 번호가 다르다. 모형 파일은 같은 스크립트(6140)로 따로 만든다 */
export const YH6140: Machine = {
  ...YH6115, version: true, file: MODEL_FILES.yh6140, model: "YH6140 / YH7140", label: "YH6140", book: { all: true },
  areas: star("스타휠 6개, 끌어모음프레임"), units: sixOf(UNITS_6140), others: others("310 317", "356"),
};
/** YH7140 (7조): YH7115와 T자까지 같은 부품이고 배치도 같아서 모형 파일을 같이 쓴다. 그림 번호만 다르다 */
export const YH7140: Machine = { ...YH7115, m: "YH7140", model: YH6140.model, label: "YH7140", book: YH6140.book, units: sevenOf(UNITS_6140, BOTH.YH6140).map((x) => (x.key === "tcase" ? { ...x, hint: WORDS_6140.tcase.hint! } : x)), others: others("310 317", "357") };

/** 5조 · 4조: 배치는 6조와 같고 줄 수가 적다. 날 도면이 하나뿐이라 좌우 날을 한 묶음으로 둔다 */
const WORDS_5: Record<string, Partial<Unit>> = {
  topcover: { hint: "맨 위 빨간 커버와 뒤쪽 검은 덮개" }, pickc: { hint: "가운데 세 개" }, frame: { hint: "가로대와 앞으로 뻗은 관 여섯 개" }, knifel: { name: "예취날", hint: "좌우 날, 받침, 누름쇠" },
  sideguide: { name: "옆 봉 레버", hint: "왼쪽 긴 봉을 접고 펴는 레버와 연결대" }, icase: { hint: "투입케이스와 T자를 잇는 관, 도면 2번", parts: ["1E6B90-11200"] }, tcase: { hint: "일자 앞에서 좌우로 갈라짐, 도면 3번", parts: ["1E6C00-11210"] },
  starcr: { name: "스타휠 (가운데 오른쪽)", hint: "넷째" }, framecl: { hint: "둘째, 셋째 스타휠을 잡는 틀" }, framecr: { hint: "넷째 스타휠을 잡는 틀" }, rakedrive: { hint: "T자 앞 구멍에서 위로" },
};
const WORDS_4: Record<string, Partial<Unit>> = {
  ...WORDS_5, pickc: { hint: "가운데 두 개" }, frame: { hint: "가로대와 앞으로 뻗은 관 다섯 개" }, tcase: { ...WORDS_5.tcase, parts: ["1E6B90-11210"] },
  starcl: { name: "스타휠 (가운데)", hint: "둘째, 셋째" }, framecl: { name: "끌어모음프레임 (가운데)", hint: "둘째, 셋째 스타휠을 잡는 틀" },
};
const small = (figs: Readonly<Record<string, string>>, words: Record<string, Partial<Unit>>): Unit[] =>
  sixOf(UNITS).flatMap((x) => (figs[x.key] ? [{ ...x, ...words[x.key], figs: split(figs[x.key]) }] : []));
/** 5조 · 4조는 아직 실물 사진이 없다 */
export const BASIS_SMALL = "부품책과 카탈로그, 같은 계열인 YH6115의 실물 사진을";
/** 그 기계의 묶음에 있는 그림만 남긴 사양 */
export const specsIn = (units: Unit[], specs: { name: string; note: string; figs: string }[]): NonNullable<Machine["specs"]> =>
  specs.map((s) => ({ ...s, figs: split(s.figs).filter((f) => units.some((x) => x.figs.includes(f))) })).filter((s) => s.figs.length);
const smallHead = (size: string, near: Machine["near"], units: Unit[], specs: typeof SPECS_470, more: Pick<Machine, "file" | "model" | "label" | "others"> & Partial<Machine>): Machine => ({
  ...YH6115, version: true, size, near, units, basis: BASIS_SMALL, book: { parts: { 엔진: "E", "": "" } }, specs: specsIn(units, specs),
  areas: star(`스타휠 ${size[0]}개, 끌어모음프레임`).map((a) => (a.key === "cutter" ? { ...a, hint: "날, 날 구동" } : a.key === "divider" ? { ...a, hint: "앞 끝 분초판, 오른쪽 분초판, 옆 봉 레버" } : a)), ...more,
});
/** YH5101 (5조): 부품책 0CNP6-M07371 */
export const YH5101: Machine = smallHead("5조", COMBINE5_NEAR, small(HEAD_5101, WORDS_5), SPECS_5101, { file: MODEL_FILES.yh5101, model: "YH5101", label: "YH5101", others: others("267 275", "353") });
/** YH570 (5조) · YH470 (4조): 한 책(0CNP6-M03672)이다. YH570의 예취부는 YH5101과 부품이 거의 같아 모형을 같이 쓴다 */
const BOOK_470 = { model: "YH470 / YH570", names: NAMES_470, pages: PAGES_470 };
export const YH570: Machine = smallHead("5조", COMBINE5_NEAR, small(HEAD_570, WORDS_5), SPECS_470, { ...BOOK_470, m: "YH570", file: MODEL_FILES.yh5101, label: "YH570", others: others("319 327", "396") });
export const YH470: Machine = smallHead("4조", COMBINE4_NEAR, small(HEAD_470, WORDS_4), SPECS_470, { ...BOOK_470, m: "YH470", file: MODEL_FILES.yh470, label: "YH470", others: others("319 327", "395") });

/** AW6114 (6조) · AW7114 (7조): YH6115 · YH7115보다 앞선 계열로, 배치는 같고 덮개와 옆 커버, 등이 다르다. 한 책(0CNP5-M77403)이고 둥근 옆 등, 레이크인케이스, 연결반송 가이드는 도면이 없다 */
const WORDS_6114: Record<string, Partial<Unit>> = {
  topcover: { hint: "맨 앞 위 빨간 띠와 뒤쪽 검은 덮개" }, sidecover: { hint: "양옆을 통째로 덮는 세모난 커버와 작은 옆 등" }, topframe: { hint: "위 가로대에서 투입케이스로 내려오는 관, 양옆 헤드램프" },
  sideguide: { name: "옆 봉", hint: "양옆으로 벼를 밀어내는 긴 봉과 레버" }, icase: { parts: ["1E6A80-11201", "1E6A80-11200"] }, tcase: { parts: ["1E6A80-11210"] },
  rakedrive: { hint: "T자 앞 구멍에서 위로, 옆으로 체인을 건 케이스" },
};
const WORDS_7114: Record<string, Partial<Unit>> = {
  tcase: { parts: ["1E6A86-11212", "1E6A86-11211"] }, lowdrive: { hint: "T자 뒤 구멍에서 위로, 앞쪽 상부반송까지 올라가는 축" }, upr: { hint: "앞뒤 두 벌로 나뉜 케이스, 체인과 이, 롤러" }, guider: { hint: "앞뒤 두 장으로 된 이삭 쪽 판" },
};
const UNITS_6114 = rowsOf(HEAD_6114, WORDS_6114);
export const BASIS_AW = "부품책과 같은 계열인 일본 AG6114R의 보도 사진, YH6115의 실물 사진을";
const awAreas = (hint: string): Area[] => star(hint).map((a) => (a.key === "cover" ? { ...a, name: "커버", hint: "위 커버, 방진커버, 옆 커버" } : a.key === "divider" ? { ...a, hint: "앞 끝 분초판, 오른쪽 분초판, 옆 봉" } : a));
export const AW6114: Machine = {
  ...YH6115, version: true, m: "AW6114", file: MODEL_FILES.aw6114, model: "AW6114 / AW7114", label: "AW6114", basis: BASIS_AW, book: { parts: { 엔진: "E", 커터: "K", "": "" } },
  areas: awAreas("스타휠 6개, 끌어모음프레임"), units: sixOf(UNITS_6114), others: [{ name: "페달 · 배선", figs: split("314 321") }], rest: "페달, 배선",
};
export const AW7114: Machine = {
  ...AW6114, m: "AW7114", label: "AW7114", size: "7조", file: MODEL_FILES.aw7114, near: COMBINE7_NEAR, areas: awAreas("스타휠 7개, 끌어모음프레임"),
  units: sevenOf(UNITS_6114, BOTH_6114).map((x) => ({ ...x, ...WORDS_7114[x.key] })),
};

/** AW573 (5조) · AW465 (4조) · AW473 (4조): AW6114와 같은 계열의 작은 기종. 도면을 크게 묶어 그려 묶음이 적고(끌어모음 틀은 스타휠에, 인기 구동케이스는 인기횡축에), 일자와 T자는 YH 계열과 다른 부품이다 */
const WORDS_573: Record<string, Partial<Unit>> = {
  topcover: { hint: "맨 앞 위 빨간 띠와 뒤쪽 검은 덮개" }, sidecover: { hint: "양옆을 통째로 덮는 세모난 커버" }, sideguide: { name: "옆 봉", hint: "옆으로 벼를 밀어내는 긴 봉(보조분초간)" },
  pickl: { hint: "왼쪽에서 첫째와 셋째" }, pickr: { hint: "왼쪽에서 둘째와 다섯째" }, pickc: { hint: "왼쪽에서 넷째" }, pickshaft: { hint: "맨 위를 가로지르는 관과 축, 픽업케이스로 내려가는 케이스" },
  frame: { hint: "가로대와 앞으로 뻗은 관 여섯 개" }, topframe: { hint: "위 가로대에서 투입케이스로 내려오는 관, 덮개 밑 전조등" }, knifel: { name: "예취날", hint: "좌우 날, 받침, 누름쇠" },
  input: { hint: "뒤쪽 풀리로 힘이 들어오는 케이스, 상부·보조반송으로 올라가는 축" }, icase: { hint: "투입케이스와 T자를 잇는 관, 도면 4번", parts: ["1E9560-11250"] },
  tcase: { hint: "일자 앞에서 좌우로 갈라짐, 도면 5번", parts: ["1E9560-11260"] }, lowdrive: { hint: "가운데 하부반송과 스타휠을 돌리는 케이스와 축" }, belt: { hint: "본체에서 투입케이스로 오는 벨트, 텐션, 자동 클러치" },
  starl: { hint: "맨 왼쪽 스타휠, 위의 끌어모음벨트와 틀" }, starcl: { hint: "둘째, 셋째 스타휠, 위의 끌어모음벨트와 틀" }, starcr: { hint: "넷째 스타휠, 위의 끌어모음벨트와 틀" }, starr: { hint: "맨 오른쪽 스타휠, 위의 끌어모음벨트와 틀" },
  vert: { hint: "뒤로 넘기는 체인, 잡이, 센서" }, aux: { hint: "체인케이스와 센서" }, auxframe: { hint: "보조반송 위의 틀과 봉" },
};
const WORDS_465: Record<string, Partial<Unit>> = {
  ...WORDS_573, pickr: { hint: "왼쪽에서 둘째와 맨 오른쪽" }, frame: { hint: "가로대와 앞으로 뻗은 관 다섯 개" }, crankl: { name: "날 구동", hint: "날을 좌우로 움직이는 암" },
  icase: { hint: "투입케이스와 T자를 잇는 관, 도면 4번", parts: ["1E9330-11251"] }, tcase: { name: "T자 (목)", hint: "일자와 하단케이스를 잇는 짧은 목, 도면 2번", parts: ["1E9060-11041"] },
  lcase: { name: "하단케이스", hint: "T자 앞에서 좌우로 길게 뻗은 관" }, starcl: { name: "스타휠 (가운데)", hint: "둘째, 셋째 스타휠, 위의 끌어모음벨트와 틀" },
  starr: { hint: "맨 오른쪽 스타휠(책 제목은 「스타휠(좌)」), 위의 끌어모음벨트와 틀" },
};
const WORDS_473: Record<string, Partial<Unit>> = {
  ...WORDS_465, icase: { hint: "투입케이스와 T자를 잇는 관, 도면 5번", parts: ["1E9330-11251"] }, tcase: { ...WORDS_465.tcase, hint: "일자와 하단케이스를 잇는 짧은 목, 도면 3번" }, starr: { hint: "맨 오른쪽 스타휠, 위의 끌어모음벨트와 틀" },
};
/** 실물 사진이 없는 계열이라 겉모습은 AW6114 모형을 따랐다 */
export const BASIS_OLD = "부품책과 같은 계열 AW6114의 모습(일본 AG6114R 보도 사진), YH6115의 실물 사진을";
const oldHead = (label: string, size: string, units: Unit[], specs: typeof SPECS_573, pedal: string, more: Partial<Machine>): Machine => ({
  ...AW6114, m: label, label, size, units, around: AW6114.around.filter((k) => units.some((x) => x.key === k)), basis: BASIS_OLD, model: "AW465 / AW573", specs: specsIn(units, specs), others: [{ name: "페달 · 배선", figs: split(pedal) }],
  areas: awAreas(`스타휠 ${size[0]}개, 끌어모음벨트와 틀`).map((a) => (a.key === "cutter" ? { ...a, hint: "날, 날 구동" } : a.key === "divider" ? { ...a, hint: "앞 끝 분초판, 옆 봉" } : a.key === "pick" ? { ...a, tag: "pickl" } : a)), ...more,
});
export const AW573: Machine = oldHead("AW573", "5조", small(HEAD_573, WORDS_573), SPECS_573, "292", { file: MODEL_FILES.aw573, near: COMBINE573_NEAR });
export const AW465: Machine = oldHead("AW465", "4조", small(HEAD_465, WORDS_465), SPECS_573, "292", { file: MODEL_FILES.aw465, near: COMBINE465_NEAR });
/** AW473: 부품책 0CNP6-M00490. 예취부의 배치와 부품이 AW465와 거의 같아 모형을 같이 쓴다 */
export const AW473: Machine = oldHead("AW473", "4조", small(HEAD_473, WORDS_473), SPECS_473, "248 249", { m: undefined, model: "AW473", file: MODEL_FILES.aw465, near: COMBINE465_NEAR });
