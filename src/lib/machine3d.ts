import { AW465, AW473, AW573, AW6114, AW7114, YH470, YH5101, YH570, YH6115, YH6140, YH7115, YH7140 } from "./combine3d";
import { AW465_ALL, AW473_ALL, AW573_ALL, AW6114_ALL, YH470_ALL, YH5101_ALL, YH570_ALL, YH6115_ALL, YH6140_ALL } from "./combineWhole3d";
import { figLabel, sheetName } from "./diagramBook";
import { hrefOf, type Vec } from "./model3d";
import { MODEL_FILES } from "./modelFiles";
import { PLANTER_BOOKS } from "./planterBooks";
import { PLANTER_NEAR } from "./planterNear";
import { SPRAY_NEAR } from "./sprayNear";
import { VP_BOOKS, type VpBook } from "./vpBooks";
import { VP_NEAR } from "./vpNear";
import { VP8_NEAR } from "./vp8Near";
import { YH1150 } from "./yh1150";
import { SRF6000 } from "./srf6000";
import { WLZ6100 } from "./wlz6100";
import { YT488, YT490, YT5113AR } from "./yt490";
import { YM359 } from "./ym359";
import { YH700M } from "./yh700m";

/**
 * 기계 전체 3D(이앙기 YR8D · YR6D · VP60, 콤바인 YH6115 · YH6140과 그 예취부)의 부위표: 부위(area) → 묶음(unit) → 부품책 도면(figs).
 * 이앙기들은 부위와 묶음이 같고 그림 번호만 다르다 (VP60에만 있는 묶음은 VP_ONLY). 이름 뒤에 글자가 더 붙은 모델(DA, DAG)은 같은 모형을 제 부품책으로 보는 것(version)이라 화면에서 모델을 골라 바꾼다. 콤바인의 표는 combineWhole3d.ts(전체)와 combine3d.ts(예취부)에 있다. 모형(src/assets/models/yr8d.glb.gz · yr6d.glb.gz)은 겉모습만 있고, 부품 하나하나는 도면이나 자세한 모형(models3d.ts)에서 본다.
 * 부품책의 그림 번호는 모두 어느 한 묶음(또는 OTHER_FIGS)에 한 번씩만 들어간다: 어떤 도면이든 기계 어디인지 찾아갈 수 있어야 한다.
 * 이 파일은 three.js를 부르지 않아서 어느 화면에서나 써도 된다.
 */
export type Unit = {
  /** 모형 파일 안의 이름 (같은 것이 여럿이면 key-2, key-3 …) */
  key: string;
  area: string;
  name: string;
  hint: string;
  /** 비어 있으면 등록된 도면이 없어 모양만 있는 묶음 (Machine.unlisted) */
  figs: string[];
  /** 한 도면을 두 묶음이 같이 쓸 때 이 묶음의 부품번호: 고르면 첫 번호를 도면에서 짚어 주고, 그 번호로 찾으면 이 묶음으로 간다 */
  parts?: string[];
  /** 도면마다 먼저 짚어 줄 부품번호. 왼쪽과 오른쪽 그림의 번호가 다를 때 적고, 없으면 parts의 첫째 */
  lead?: Record<string, string>;
  /** 겉을 덮고 있는 것: 「덮개 벗기기」에서 뺀다 */
  cover?: boolean;
  /** 다른 것에 가려져 겉에서는 잘 안 보이는 것 */
  inside?: boolean;
  /** 도면마다 나눈 조각: 조각 이름(YR8D 책의 그림 번호) → 이 책의 그림들. 모양이 같고 사양만 다른 도면은 한 조각을 같이 쓴다 */
  pieces?: Record<string, string[]>;
  /** 케이스 속에 든 조각 (축, 기어): 고르면 같은 묶음의 케이스가 비쳐 보인다 */
  inner?: string[];
  /** 이것이 들어 있는 다른 묶음(케이스): 고르면 그 케이스가 비쳐 보인다 */
  within?: string;
  /** 이 묶음만 따로 볼 때(MachineView.alone) 조각마다 붙일 이름: 여기 적힌 조각만 벌려 놓는다 (존디어) */
  labels?: Record<string, string>;
};
export type Area = { key: string; name: string; hint: string; /** 전체를 볼 때 이름표가 가리키는 묶음 */ tag: string; /** 이 부위만 볼 때의 방향 (카메라가 있는 쪽) */ dir: Vec; /** 이어지는 케이스들: 비쳐 보이되 무엇인지 알아보게 (AROUND보다 또렷하게) */ around?: string[]; /** 덮개가 속을 다 가리는 부위: 부위에 들어가면 덮개가 비쳐 보인다 */ open?: boolean; /** 따로 사서 다는 것 (트랙터의 로더, 델타 크롤러): 제 부위에 들어가거나 전체를 분해했을 때만 보인다 */ extra?: boolean; /** extra 가운데 요즘 거의 달고 나가는 것: 전체를 처음 열 때부터 단 모습이다 (?on=no로 뗀다) */ fitted?: boolean };

/** 그 사양에만 쓰는 도면에 붙는 이름표와 설명 */
export type Spec = { name: string; note: string };
export type Machine = {
  id: string;
  path: string;
  file: string;
  /** 도면에 적힌 기종명 그대로 */
  model: string;
  /** 화면에 보일 기종 */
  label: string;
  /** 한 기종명(한 책)에 조수가 다른 기계가 둘일 때 이 기계를 고르는 주소 값(?m=). 없으면 model */
  m?: string;
  /** 6조 · 7조처럼 화면에 같이 적을 크기 */
  size?: string;
  /** 어느 책인가: 같은 기종명에 그림 번호가 겹치는 책이 여러 권이라 가려야 한다. 이앙기는 책 번호(edition), 책 번호 없이 등록되어 제목의 번호도 틀린 VP60은 올린 시각과 쪽(sheets, vpBooks.ts), 책 번호가 없는 콤바인은 제목에 적힌 책 이름(part), 그 기종명에 책이 한 권뿐이면 all.
   *  parts는 한 기종명의 여러 책을 다 쓰는 것: 제목에 적힌 책 이름 → 그림 번호 앞에 붙일 글자(엔진 책 Fig.5 → E5, 책 이름이 없으면 ""). also는 기종명이 다르게 등록된 딸린 책 */
  book: { edition: string; sheets?: VpBook["sheets"]; /** 따로 올라 있는 엔진 책: 그 기종명과 올린 시각 */ engine?: { model: string; from: number; to: number }; /** 따로 사서 다는 것의 책들 (신모델의 살포기): 그림 번호 앞에 pre를 붙인다 */ add?: { model: string; edition: string; pre: string }[] } | { part: string } | { all: true } | { parts: Record<string, string>; also?: Record<string, string>; /** 이 기종의 엔진 책이 없어 빌려 보는 다른 기계의 책: 그 기종명에서 제목에 part가 적힌 도면만, 번호 앞에 pre. 빌린 도면에서 이 기계로 이어지지는 않는다 */ guest?: { model: string; part: string; pre: string } };
  title: string;
  short: string;
  /** 처음 보는 방향: 왼쪽 앞에서 */
  dir: Vec;
  areas: Area[];
  /** 부위 하나만 볼 때 자리를 알려 주려고 흐리게 같이 보이는 것 */
  around: string[];
  units: Unit[];
  /** 기계 어디라고 할 자리가 없는 도면 */
  others: { name: string; figs: string[] }[];
  /** others에 무엇이 있는지 한 줄로 */
  rest: string;
  /** 기계의 한 부분만 그린 것이면 그 이름: 책의 나머지 도면은 「예취부 밖」이다 */
  only?: string;
  /** 한 책에 같이 든 사양마다 그 사양에만 쓰는 도면 (신모델 이앙기: 일반형 · G형 · 따로 다는 시비기) */
  /** 한 모형에 모델마다 다른 조각을 다 그려 두었으니, 이 책에 없는 조각은 화면에서 뺀다 (VP60 계열) */
  strict?: true;
  specs?: (Spec & { figs: string[] })[];
  /** 조각마다 맞닿아 있는 조각들 (빈칸으로 이은 이름) */
  near?: Record<string, string>;
  /** 제목에 이름이 적혀 있지 않은 도면의 이름 */
  names?: Record<string, string>;
  /** 제목에 다른 번호가 적혀 등록된 도면: 그림 파일 → 책에 인쇄된 번호 */
  pages?: Record<string, string>;
  /** 바탕 모델과 겉모습이 다를 때 책 이름 옆에 적는 말 */
  look?: string;
  /** 무엇을 보고 그렸는지: 적지 않으면 「부품책과 실제 기계 사진, 카탈로그를」 */
  basis?: string;
  /** 등록된 도면이 없는 묶음을 골랐을 때의 설명 */
  unlisted?: string;
  /** 같은 모형을 다른 부품책으로 보는 모델: 주소는 같고 ?m=모델이 붙는다 */
  version?: boolean;
  /** 묶음마다 조각이 많아 묶음만 따로 보는 단계가 있는 기계 (존디어): 부위를 분해하면 묶음까지만 벌린다 */
  deep?: true;
};

const AREAS: Area[] = [
  { key: "body", name: "본네트 · 조작부", hint: "본네트, 핸들, 레버, 페달", tag: "bonnet", dir: [1, 0.75, 0.9] },
  { key: "deck", name: "발판 · 의자", hint: "발판, 옆 발판, 의자", tag: "seat", dir: [-0.8, 0.8, 1] },
  { key: "frame", name: "프레임", hint: "본체 프레임, 앞 프레임, 연결 프레임", tag: "frontframe", dir: [-1, 0.8, 1] },
  { key: "engine", name: "엔진 · 연료", hint: "엔진, 에어클리너, 라디에이터, 소음기, 연료탱크", tag: "engine", dir: [-0.9, 0.6, 1] },
  { key: "electric", name: "배터리 · 전장", hint: "배터리, 릴레이, 컨트롤러, 센서", tag: "battery", dir: [-0.7, 0.8, -1] },
  { key: "mission", name: "미션 · 유압", hint: "미션케이스, H.S.T., 유압펌프, 컨트롤밸브, 파워스티어링", tag: "hst", dir: [-0.6, 0.8, 1] },
  { key: "front", name: "앞차축 · 앞바퀴", hint: "앞다리, 앞차축, 전륜", tag: "fwheel", dir: [-1, 0.4, 0.9], around: ["mission"] },
  { key: "rear", name: "뒤차축 · 뒷바퀴", hint: "후차축케이스, 사이드클러치, 후륜", tag: "rwheel", dir: [1, 0.5, 0.9] },
  { key: "shafts", name: "구동축 · 시일", hint: "미션에서 뒤차축과 식부부로 가는 축, 오일시일", tag: "rshaft", dir: [0.7, 1, -0.25], around: ["mission", "jointframe", "rear", "pto"] },
  { key: "lift", name: "승강 · PTO", hint: "승강실린더, 링크, 히치, P.T.O. 케이스, 롤링", tag: "links", dir: [0.8, 0.7, 1] },
  { key: "planting", name: "식부부", hint: "로터, 식부암, 베벨케이스, 플로트", tag: "rotor", dir: [1, 0.55, 0.8] },
  { key: "leveler", name: "정지로터", hint: "노란 정지로터, 구동축, 와이어, 로터커버", tag: "levelrotor", dir: [-0.75, 0.75, 1], around: ["floats", "rear"] },
  { key: "table", name: "묘탑재대", hint: "묘탑재대, 벨트, 묘누름, 가이드레일, 유니트클러치", tag: "table", dir: [1, 0.6, 0.75] },
  { key: "marker", name: "마커 · 예비묘", hint: "예비묘탑재대, 후사경, 센터·사이드·풍차 마커", tag: "trays", dir: [-1, 0.45, 1] },
  { key: "fert", name: "측조시비기", hint: "호퍼, 롤구동, 블로워, 비료 호스, 작구", tag: "hopper", dir: [-0.8, 0.55, 1] },
];

/**
 * 그림 번호 적는 법: 조각마다 빈칸으로 나누고, 같은 조각을 쓰는 사양 다른 도면은 +로 잇는다. 책마다 YR8D와 같은 차례로 적으며, 그 책에 없는 조각은 「-」, 제 조각이 없는 도면은 「|」 뒤에 적는다.
 * YR8D에 없는 조각은 맨 뒤에 「조각 이름:그림」으로 적는다.
 */
export function piecesOf(base: string, own = base): Pick<Unit, "figs" | "pieces"> {
  const [main, extra = ""] = own.split("|"), split = (s: string) => s.trim().split(" ").filter(Boolean);
  const rows = split(main).map((g, i) => {
    const [name, only] = g.split(":");
    return only ? [name, only.split("+")] as const : [split(base)[i].split("+")[0], g === "-" ? [] : g.split("+")] as const;
  }).filter(([, figs]) => figs.length);
  return { figs: [...rows.flatMap(([, figs]) => figs), ...split(extra)], pieces: Object.fromEntries(rows) }; // 숫자 이름은 객체에서 차례가 바뀌므로 차례는 figs로만 본다
}
/** 묶음마다 조각 차례 (YR8D 책의 그림 번호, 적은 그대로) */
const BASE_FIGS: Record<string, string> = {};
const u = (area: string, key: string, name: string, hint: string, figs: string, more: Partial<Unit> = {}): Unit => { BASE_FIGS[key] = figs; return { key, area, name, hint, ...piecesOf(figs), ...more }; };
const COVER = { cover: true }, INSIDE = { inside: true };

const UNITS_8: Unit[] = [
  u("body", "bonnet", "본네트", "앞 덮개와 헤드라이트 자리", "72+235", COVER),
  u("body", "panel", "조작패널", "계기판과 스위치", "73+234"),
  u("body", "wheel", "핸들", "스티어링휠과 축", "84 85+236"),
  u("body", "column", "핸들 기둥", "스티어링칼럼, 센서, 유닛", "86+237 238 239"),
  u("body", "levers", "레버", "주변속, 악셀, 엔진 조작", "92+240 97 98"),
  u("body", "pedals", "페달", "변속, 브레이크, 사이드클러치, 차동고정", "94 88 89 87 90 91"),
  u("body", "shift", "조작 로드", "H.S.T.·구동시프트·레이크 연결", "93 95+241 96", INSIDE),

  u("deck", "deck", "발판", "발판, 안쪽·뒤쪽 데크", "74 75 76", COVER),
  u("deck", "sidestep", "옆 발판", "보조발판, 사이드스텝, 보조파이프", "77 78 79"),
  u("deck", "seat", "의자", "의자, 슬라이드, 지지대", "80 81 82", COVER),

  u("frame", "frame", "본체 프레임", "기계 전체를 받치는 틀", "68+233"),
  u("frame", "frontframe", "앞 프레임", "앞 범퍼 쪽 틀", "69"),
  u("frame", "jointframe", "연결 프레임", "미션과 뒤차축을 잇는 틀", "21 22", INSIDE),

  u("engine", "engine", "엔진", "엔진 부착 부품 (속은 엔진 책)", "1+221", INSIDE),
  u("engine", "aircleaner", "에어클리너", "공기 필터", "2", INSIDE),
  u("engine", "radiator", "라디에이터", "냉각수, 호스, 보조탱크", "3", INSIDE),
  u("engine", "muffler", "소음기", "머플러와 배기관", "4", INSIDE),
  u("engine", "belt", "입력 벨트", "엔진에서 미션으로 가는 벨트와 풀리", "20", INSIDE),
  u("engine", "tank", "연료탱크", "의자 밑", "5", INSIDE),
  u("engine", "fuelline", "연료 배관", "호스, 필터, 펌프", "6", INSIDE),

  u("electric", "battery", "배터리", "배터리와 받침", "16", INSIDE),
  u("electric", "relay", "전장품 · 스위치", "배선, 릴레이, 센서, 커플러, 턴스위치", "14+223 15 17 18", INSIDE),
  u("electric", "controller", "컨트롤러", "컨트롤유니트와 브라켓", "19 227", INSIDE),

  u("mission", "mission", "미션", "케이스, 축과 기어(속은 자리만), 브레이크, 변속·클러치 조작", "23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40", { inside: true, inner: ["25", "26", "27", "28", "29", "30", "31", "33", "34"] }),
  u("mission", "hst", "H.S.T.", "무단변속기", "41+228", INSIDE),
  u("mission", "pump", "유압펌프 · 배관", "펌프, 배관, 쿨러", "42+229 43+230 7", INSIDE),
  u("mission", "valve", "컨트롤밸브", "승강 유압 밸브", "45", INSIDE),
  u("mission", "steer", "파워스티어링", "토크제네레이터, 스티어링구동, 드래그로드", "44 46+231 83", INSIDE),

  u("front", "front", "앞차축", "앞다리 케이스, 앞구동축, 베벨기어", "47 48 49 50 51", { inner: ["49", "50"] }),
  u("front", "fwheel", "앞바퀴", "전륜과 휠디스크", "63 232"),

  u("rear", "rear", "후차축케이스", "케이스, 입력축, 중간축, 후차축", "52 53 55 56 57 58 60", { inner: ["56", "57", "60"] }),
  u("rear", "sideclutch", "사이드클러치 조작", "조작축과 로드", "59 61", INSIDE),
  u("rear", "rwheel", "뒷바퀴", "후륜 휠", "62"),

  u("shafts", "rshaft", "왼쪽 뒷바퀴 축", "후방구동축: 미션에서 뒤차축까지, 앞뒤에 오일시일", "54", INSIDE),
  u("shafts", "ptoshaft", "오른쪽 식부 축", "식부구동축: 미션에서 P.T.O. 케이스를 지나 식부부까지", "66 67", INSIDE),

  u("lift", "liftcyl", "승강실린더", "식부부를 들어 올리는 실린더", "8 9", INSIDE),
  u("lift", "links", "톱링크 · 로워링크", "식부부를 잡는 링크", "70 71", INSIDE),
  u("lift", "hitch", "히치", "앞·뒤 히치, 롤링스프링", "118 119 120 121", INSIDE),
  u("lift", "rolling", "롤링실린더", "롤링 밸브·실린더, 유압배관, 브리더", "10 11 12 13+222", INSIDE),
  u("lift", "pto", "P.T.O. 케이스", "식부 간격 케이스, 변속·클러치 조작", "64 65 99 100 101", INSIDE),

  u("planting", "rotor", "로터 · 식부암", "베벨케이스, 로터케이스, 식부암", "102 106 111+214 112+215"),
  u("planting", "beam", "식부 프레임", "알루미늄 가로대와 범퍼", "104 105"),
  u("planting", "center", "센터케이스", "식부부 가운데 기어케이스", "103", INSIDE),
  u("planting", "lateral", "횡이송 · 종이송축", "센터케이스 오른쪽의 이송나사(부츠 두 개), 왼쪽의 종이송축, 양 끝 베어링", "109 110 108", INSIDE),
  u("planting", "pshafts", "식부 횡축", "센터케이스에서 로터로", "107", INSIDE),
  u("planting", "floats", "플로트", "센터·사이드 플로트, 식부깊이", "122 123 124 125"),
  u("leveler", "levelrotor", "정지로터", "로터, 구동축, 와이어, 커버", "113+243 114 115 116 117"),
  u("planting", "pframe", "식부부 뒤틀", "묘탑재대를 받치는 틀", "159 160+161", INSIDE),
  u("planting", "guards", "사이드범퍼", "양옆 범퍼", "162"),
  u("planting", "pickup", "조절 모터 · 승강센서", "식부깊이 모터, 픽업 조정 모터, 승강센서, 레이크", "126 127 128 129", INSIDE),

  u("table", "table", "묘탑재대", "오른쪽·왼쪽 묘탑재대, 플로워캠, 묘대고정", "130 131 132 138 140 141 147 153 155 165"),
  u("table", "tabletop", "묘탑재대 연장", "위쪽 연장대와 묘스토퍼", "149 150"),
  u("table", "tablefeed", "세로 이송 벨트", "벨트 축, 벨트롤러, 종이송클러치, 연동와이어", "134 135 136 137 143 144 145 146 154", INSIDE),
  u("table", "press", "묘누름", "묘누름봉, 묘매트누름, 가이드 롤러", "133 139+212 142 148+213 151 152"),
  u("table", "rail", "가이드레일", "레일, 연장레일, 묘받이슈", "156+216 157+217 158"),
  u("table", "clutch", "유니트클러치", "묘탑재대 뒷면의 모터, 섹터기어, 조작아암, 와이어, 커버", "163", { ...INSIDE, within: "table" }),

  u("marker", "trays", "예비묘탑재대", "예비묘판과 프레임", "164+244 167+245", COVER),
  u("marker", "mirror", "후사경", "거울", "166", COVER),
  u("marker", "cmarker", "센터마커", "앞 가운데 막대", "169"),
  u("marker", "smarker", "사이드마커", "앞 양옆 추", "170", COVER),
  u("marker", "marker", "마커아암 · 풍차마커", "양옆 줄 긋는 마커", "171 172"),
  u("marker", "markerunit", "마커유니트", "마커를 펴고 접는 모터", "168", INSIDE),

  u("fert", "hopper", "호퍼", "비료통, 지지대, 커버, 비료 센서", "205 206 207 181"),
  u("fert", "meter", "롤구동", "롤케이스, 구동 모터, 조정레버, 유니트클러치", "186 187 188 189 190 191 192 193 194"),
  u("fert", "blower", "블로워", "모터, 블로워, 시비기 전장품", "182 183 184 185"),
  u("fert", "airtank", "공기탱크", "블로워 바람이 지나는 관", "196"),
  u("fert", "fframe", "시비기 프레임", "프레임, 보조프레임, 커버", "180 195 197 198"),
  u("fert", "fhoses", "비료 호스", "호스, 부츠, 호스가이드, 훅", "201 202 204"),
  u("fert", "furrow", "작구 · 복토판", "비료 골을 내고 덮는 것", "203 199 200"),
];

/** 자율주행(G) 모델에만 있는 것. 모형에는 늘 들어 있고, 표에 없는 모델에서는 그리지 않는다 */
const AUTO: Area = { key: "auto", name: "자율주행", hint: "안테나와 아치, 자동 스위치, 공구박스", tag: "antenna", dir: [-1, 0.55, -0.8], around: ["trays"] };
const AUTO_UNITS: Unit[] = [
  u("auto", "antenna", "안테나 · 아치", "머리 위 안테나와 그것을 받치는 흰 관, 배선", ""),
  u("auto", "autobox", "자동 스위치 · 공구박스", "오른쪽 예비묘대의 자동 스위치, 아이솔레이터, 공구박스", ""),
];
/** 신모델(YR08 · YR06)에만 있는 것 */
const DISPLAY = u("body", "display", "디스플레이 · 버튼", "오른쪽 예비묘대에서 나온 팔 끝의 화면과 스위치", "");
const NEW_ONES = ["YR08", "YR06"];
const WORDS_NEW: Record<string, Partial<Unit>> = {
  engine: { name: "엔진 받침", hint: "엔진을 프레임에 받치는 고무와 받침, 벨트 덮개", inside: false },
  battery: { hint: "배터리, 배터리 스위치(아이솔레이터)" }, trays: { hint: "좌우 예비묘탑재대, 따로 파는 레일식" }, levers: { hint: "보조시프트, 악셀, 엔진 조작" },
  antenna: { hint: "G형에만 있어요: 머리 위 안테나와 그것을 받치는 흰 관, 배선" }, autobox: { name: "공구박스", hint: "G형에만 있어요: 오른쪽 예비묘대 아래의 공구박스와 배선" },
};
const WORDS_6: Record<string, Partial<Unit>> = { sidestep: { name: "보조발판 · 손잡이", hint: "딛고 오르는 발판과 보조바" }, table: { hint: "묘탑재대 조립" }, jointframe: { hint: "미션과 뒤차축을 잇는 관" } };

/** 신모델에 따로 사서 다는 살포기: 묘매트살포기(상자처리제) TS08 · TS06(책 0CNP7-M04340 하나에 6조와 8조가 같이 있다)과 약제살포기 PS01(6 · 8조 공용, 책 0CNP7-M04320). 실물처럼 둘을 같이 단 모습으로 그린다 */
const SPRAY_BOOKS = [{ model: "TS06 / TS08", edition: "0CNP7-M04340", pre: "P" }, { model: "PS01", edition: "0CNP7-M04320", pre: "Q" }];
const spray = (ts: string): Area => ({ key: "spray", name: "살포기", hint: `따로 다는 것: 묘매트살포기 ${ts}, 약제살포기 PS01`, tag: "sphopper", dir: [1, 0.5, 0.42], around: ["table", "press", "rail", "beam", "rotor", "guards"], extra: true, fitted: true });
const SPRAY_UNITS = (ts: string): Unit[] => [
  u("spray", "sphopper", `${ts} 호퍼`, "약제를 담는 투명한 통, 뚜껑, 롤, 셔터판, 토출구", "P4 P5"),
  u("spray", "sproll", `${ts} 롤 구동`, "검은 덮개 속의 모터와 기어", "P3"),
  u("spray", "spframe", `${ts} 프레임`, "호퍼를 받치는 각관, 식부부에 붙는 둥근 관, 붙이는 볼트", "P9 P7 P19"),
  u("spray", "spcover", `${ts} 흙받이`, "식부암 위를 덮는 흰 판과 걸이", "P14"),
  u("spray", "spstay", `${ts} 접는 받침`, "묘를 실을 때 살포기를 젖혀 거는 기둥과 갈고리", "P12"),
  u("spray", "spbar", `${ts} 디바이더 바`, "묘누름봉을 잇는 가는 봉", "P11"),
  u("spray", "spctrl", `${ts} 컨트롤러`, "오른쪽 끝의 화면 달린 상자와 하네스", "P2"),
  u("spray", "pshopper", "PS01 호퍼", "가운데 뒤의 큰 투명 통", "| Q11"),
  u("spray", "psbody", "PS01 몸통 · 살포 덮개", "롤케이스와 넓은 덮개, 프레임, 미량조절", "| Q4 Q9 Q8 Q7 Q6 Q15"),
  u("spray", "psmotor", "PS01 모터 · 롤구동", "몸통 양옆의 검은 덮개 속 모터, 롤 구동축, 스피너", "| Q1 Q5 Q10"),
  u("spray", "psctrl", "PS01 컨트롤러", "몸통 왼쪽의 화면 달린 상자와 하네스", "| Q2 Q3"),
];
/** 조수마다 다른 그림: 묶음 → 이 이앙기에 다는 것의 그림. 여기 없는 것은 6조와 8조가 같이 쓴다 */
const SPRAY_6: Record<string, string> = { spframe: "P8 P6 P18", spcover: "P13", spbar: "P10", spctrl: "P1" };
const SPRAY_OTHERS: Machine["others"] = [{ name: "살포기 명판 · 부대품", figs: ["P15", "P16", "P17", "Q12", "Q13", "Q14"] }];

/** 신모델의 엔진(3TNV76)은 엔진 부품책(0CNP7-M04690) 14장이 조각마다 나뉘어 있다. 이 책은 본체 책과 같은 기종명으로 올라 있어 책 번호로 가른다 */
const ENGINE_BOOK = "0CNP7-M04690";
const ENGINE_UNITS: Unit[] = [
  u("engine", "engblock", "블럭 · 기어케이스 · 오일팬", "실린더블럭, 기어케이스와 오일펌프, 뒤판, 오일팬", "E1 E2 E3"),
  u("engine", "enghead", "헤드 · 본네트 · 배기", "실린더헤드, 밸브, 로커암, 예열플러그, 배기메니폴드", "E4 E5"),
  u("engine", "engcrank", "크랭크축 · 피스톤 · 캠축", "블럭 속: 크랭크축, 피스톤, 커넥팅로드, 캠축과 기어, 플라이휠", "E7 E6", { within: "engblock" }),
  u("engine", "englube", "오일필터 · 윤활", "오일필터, 스트레이너, 유량계, 오일관", "E8"),
  u("engine", "engcool", "워터펌프 · 냉각팬", "워터펌프, 서모스탯, 팬벨트, 팬", "E9"),
  u("engine", "engfuel", "분사펌프 · 인젝터", "연료분사펌프, 가버너, 정지 솔레노이드, 분사밸브와 고압관", "E10 E11 E12"),
  u("engine", "engelec", "시동모터 · 발전기", "시동모터, 발전기와 받침", "E13 E14"),
];
/** 엔진이 여러 묶음이 되어, 엔진에 붙는 것은 부위를 따로 둔다 */
const FUEL: Area = { key: "fuel", name: "흡배기 · 연료", hint: "에어클리너, 라디에이터, 소음기, 연료탱크, 입력 벨트", tag: "aircleaner", dir: [-0.9, 0.6, 1], around: ["engblock", "enghead"] };
const FUEL_UNITS = ["aircleaner", "radiator", "muffler", "belt", "tank", "fuelline"];
const freshAreas = (ts: string): Area[] => [...AREAS.flatMap((a) => (a.key === "engine" ? [{ ...a, name: "엔진", hint: "3TNV76 엔진: 블럭, 헤드, 분사펌프, 워터펌프, 시동모터", tag: "enghead", dir: [0.95, 0.55, -0.8] as Vec }, FUEL] : [a])),
  { ...AUTO, name: "자율주행(G형)", hint: "G형의 안테나와 아치, 공구박스" }, spray(ts)];

/** 기계 어디라고 할 자리가 없는 도면: 명판, 부대품, 설명서, 키트, 직진(D) 사양의 안테나 */
const others = (antenna: string, plates: string, kits: string): Machine["others"] => [
  { name: "직진(D) 사양 안테나 · 스위치", figs: antenna }, { name: "명판 · 설명서", figs: plates }, { name: "부대품 · 부품 키트", figs: kits },
].flatMap((o) => (o.figs ? [{ ...o, figs: o.figs.split(" ") }] : []));

export const YR8D: Machine = {
  id: "yr8d", path: "/diagrams/yr8d3d", file: MODEL_FILES.yr8d, model: "YR8D", label: "YR8D", book: { edition: "0CNP6-M04321" }, title: "이앙기 전체", short: "이앙기 전체", dir: [-1, 0.5, 0.95],
  areas: AREAS, around: ["frame", "fwheel", "rwheel", "beam"], near: PLANTER_NEAR, rest: "명판, 부대품, 키트",
  units: UNITS_8, others: others("224 225 226 242", "173 179 246 208 209", "174 175 176 218 177 178 219 210 211 220"),
};
/** 같은 기계를 다른 부품책으로. 신모델은 겉모습이 달라 모형 파일도 따로다 */
function inBook(base: Machine, model: string, more: Partial<Machine> = { version: true }): Machine {
  const book = PLANTER_BOOKS[model], fresh = NEW_ONES.includes(model), words = { ...(/^YR0?6/.test(model) && WORDS_6), ...(fresh && WORDS_NEW) };
  const units = [...UNITS_8, DISPLAY, ...AUTO_UNITS].flatMap((x) => (book.figs[x.key] ? [{ ...x, ...words[x.key], ...(BASE_FIGS[x.key] ? piecesOf(BASE_FIGS[x.key], book.figs[x.key]) : { figs: book.figs[x.key].split(" ") }) }] : []));
  const ts = model === "YR06" ? "TS06" : "TS08";
  if (fresh) for (const x of units) if (FUEL_UNITS.includes(x.key)) x.area = FUEL.key;
  if (fresh) units.push(...ENGINE_UNITS, ...SPRAY_UNITS(ts).map((x) => ({ ...x, ...piecesOf(BASE_FIGS[x.key], (ts === "TS06" && SPRAY_6[x.key]) || BASE_FIGS[x.key]) })));
  return { ...base, model, label: model, book: { edition: book.edition, ...(fresh && { add: [...SPRAY_BOOKS, { model, edition: ENGINE_BOOK, pre: "E" }] }) }, units, areas: fresh ? freshAreas(ts) : units.some((x) => x.area === AUTO.key) ? [...AREAS, AUTO] : AREAS,
    others: [...others(...book.others), ...(fresh ? SPRAY_OTHERS : [])], ...(fresh && { near: { ...PLANTER_NEAR, ...SPRAY_NEAR } }), ...(book.specs && { specs: book.specs.map((s) => ({ ...s, figs: s.figs.split(" ") })) }), ...more };
}
export const YR6D: Machine = inBook(YR8D, "YR6D", { id: "yr6d", path: "/diagrams/yr6d3d", file: MODEL_FILES.yr6d });
export const [YR8DA, YR8DAG] = ["YR8DA", "YR8DAG"].map((m) => inBook(YR8D, m));
export const [YR6DA, YR6DAG] = ["YR6DA", "YR6DAG"].map((m) => inBook(YR6D, m));
export const YR08: Machine = inBook(YR8D, "YR08", { version: true, file: MODEL_FILES.yr08, look: "신모델 모습" });
export const YR06: Machine = inBook(YR6D, "YR06", { version: true, file: MODEL_FILES.yr06, look: "신모델 모습" });

/** VP60 계열에만 있는 묶음과, 그것을 놓을 자리(앞의 묶음) */
const VP_ONLY: Record<string, Unit> = {
  shift: u("body", "vlevers", "식부 · 유압 레버", "식부레버, 오토리턴, 유압감도, 마커조작, 유니트클러치 손잡이", ""),
  meter: u("fert", "fdrive", "시비기 구동", "P.T.O.에서 올라오는 축, 마찰구동, 시비량 조정, 클러치", "", INSIDE),
};
const WORDS_VP: Record<string, Partial<Unit>> = {
  pickup: { name: "레버 · 승강센서", hint: "레버가이드와 식부깊이 모터, 승강센서, 픽업 조정 레버" },
  column: { hint: "스티어링칼럼" }, pump: { hint: "펌프와 배관" }, trays: { hint: "예비묘판과 틀, 묘취판보관대" }, mission: { hint: "케이스, 축과 기어(속은 자리만), 브레이크, 변속 조작" },
  meter: { hint: "롤케이스, 접시롤, 조정지클러치, 미량조절", within: "hopper" }, hopper: { hint: "비료통, 보호커버, 비료 센서" }, blower: { hint: "블로워, 시비기 전장품" }, fframe: { hint: "프레임, 보조프레임" }, fhoses: { hint: "호스와 부츠, 호스가이드" },
  rail: { hint: "묘탑재대가 미끄러지는 레일" }, levelrotor: { hint: "로터, 구동축, 와이어" }, controller: { hint: "컨트롤유니트" }, relay: { hint: "배선, 릴레이, 커플러, 턴스위치" },
};
const WORDS_VP6: Record<string, Partial<Unit>> = { ...WORDS_VP, ...WORDS_6, deck: { hint: "발판과 맨 뒤 데크" } };
const WORDS_VP8: Record<string, Partial<Unit>> = {
  ...WORDS_VP, sidestep: { hint: "디딤판, 손잡이가 달린 옆 발판, 뒤를 두르는 보조파이프" }, hopper: { hint: "비료통, 가스스프링, 보호커버, 비료 센서" }, blower: { hint: "블로워와 지지대, 시비기 전장품" }, table: { hint: "오른쪽·왼쪽 묘탑재대, 종이송캠, 묘대고정" },
};
/** VP60과 YR60D는 레버와 와이어로 움직여서 밸브와 유니트클러치가 다르다 */
const WORDS_VP60: Record<string, Partial<Unit>> = {
  valve: { name: "컨트롤밸브 · 플로디바이더", hint: "뒤 프레임의 컨트롤밸브, 미션 위의 플로디바이더" }, clutch: { hint: "예비묘대 옆 손잡이에서 오는 와이어" }, fwheel: { hint: "전륜" },
};
/** 「YR6D,8D,VP60SDX,VP60DX 엔진」 책: VP60SDX로 한 번, VP80DX로 한 번 등록되어 있다 */
const VP_ENGINE = { model: "VP60SDX", from: 1794723707897, to: 1794723718756 }, VP80_ENGINE = { model: "VP80DX", from: 1794723730928, to: 1794723743213 };
const ENGINE_OF: Record<string, typeof VP_ENGINE> = { VP60DX: VP_ENGINE, VP60SDX: VP_ENGINE, VP80DX: VP80_ENGINE };
/** VP60 · VP60DX · VP60SDX: 겉모습이 거의 같아 모형 하나를 같이 쓰고, 그 책에 없는 조각은 화면이 그리지 않는다 */
function vpBook(model: string, more: Partial<Machine> = { version: true }, words = WORDS_VP6): Machine {
  const book = VP_BOOKS[model], engine = ENGINE_OF[model];
  const units = UNITS_8.flatMap((x) => (VP_ONLY[x.key] ? [x, VP_ONLY[x.key]] : [x])).flatMap((x) => (book.figs[x.key] ? [{ ...x, ...words[x.key], ...piecesOf(BASE_FIGS[x.key], book.figs[x.key]) }] : []));
  return { ...YR8D, id: "vp60", path: "/diagrams/vp60-3d", file: MODEL_FILES.vp60, near: VP_NEAR, strict: true, model, label: model, units, names: book.names, others: others(...book.others),
    book: { edition: book.edition, sheets: book.sheets, ...(engine && { engine }) }, ...(book.specs && { specs: book.specs.map((s) => ({ ...s, figs: s.figs.split(" ") })) }), ...more };
}
const LEVERS = { ...WORDS_VP6, ...WORDS_VP60 };
export const VP60: Machine = vpBook("VP60", {}, LEVERS);
export const [VP60DX, VP60SDX] = ["VP60DX", "VP60SDX"].map((m) => vpBook(m));
/** 이름은 YR이지만 미션, 레버, 시비기가 VP60과 같은 부품이고 본네트와 발판은 YR6D의 것이다 (책 0CNP6-M05240). 그래서 겉만 다른 모형을 따로 쓴다 */
export const YR60D: Machine = vpBook("YR60D", { version: true, file: MODEL_FILES.yr60, look: "겉은 YR6D, 속은 VP60", basis: "부품책과 같은 부품을 쓰는 VP60 · YR6D의 사진을" }, LEVERS);
/** VP60DX의 8조. 앞몸통은 같고 식부부, 옆 발판, 비료통이 8조 것이다 (책 0CNP5-M58003) */
export const VP80DX: Machine = vpBook("VP80DX", { id: "vp80", path: "/diagrams/vp80-3d", file: MODEL_FILES.vp80, near: VP8_NEAR, basis: "부품책과 6조인 VP60SDX의 사진을" }, WORDS_VP8);

/** 3D 화면마다 하나 */
export const MACHINES: Machine[] = [YR8D, YR6D, VP60, VP80DX, YH6115_ALL, YH6115, YH1150, YH700M, YT490, YM359, SRF6000, WLZ6100];
/** 화면에서 고를 수 있는 모델까지 모두: 나온 순서대로. 같은 기종이면 전체가 예취부보다 먼저 */
export const ALL_MACHINES: Machine[] = [YR8D, YR8DA, YR8DAG, YR08, YR6D, YR6DA, YR6DAG, YR06, VP60, VP60DX, VP60SDX, YR60D, VP80DX, YH6115_ALL, YH6140_ALL, YH5101_ALL, YH570_ALL, YH470_ALL, AW6114_ALL, AW573_ALL, AW465_ALL, AW473_ALL, YH6115, YH7115, YH6140, YH7140, YH5101, YH570, YH470, AW6114, AW7114, AW573, AW465, AW473, YH1150, YH700M, YT490, YT5113AR, YT488, YM359, SRF6000, WLZ6100];
/** 한 화면에서 바꿔 가며 보는 모델들 */
export const versionsOf = <T extends { id: string }>(m: { id: string }, all: readonly T[]): T[] => all.filter((x) => x.id === m.id);

/** 모형 조각 → 묶음 (rotor-3 → rotor, mission_24-2 → mission) */
export const unitOfMesh = (mesh: string): string => mesh.replace(/-\d+$/, "").split("_")[0];
/** 모형 조각 → 묶음 안의 조각 (mission_24-2 → 24). 나누지 않은 묶음은 null */
export const pieceOfMesh = (mesh: string): string | null => mesh.replace(/-\d+$/, "").split("_")[1] ?? null;
/** 조각 이름 끝의 꼬리표: 「unit_조각_lid_r-2」 */
const tagged = (tag: string) => (mesh: string): boolean => mesh.replace(/-\d+$/, "").split("_").slice(1).includes(tag);
/** 덮개 조각인가: 같은 도면에 있는 속의 것을 가리므로 「덮개 벗기기」에서 뺀다 (유니트클러치 커버) */
export const isLid = tagged("lid");
/** 기계에 정해진 자리가 없는 조각인가 (수리 키트, 경고 표시 …): 그 묶음만 벌려 볼 때 나온다 */
export const isOwn = tagged("own");
/** 왼쪽 것을 뒤집은 오른쪽 짝인가: 묶음만 벌려 볼 때는 하나만 보인다 */
export const isTwin = tagged("r");
/** 겉에서는 어느 쪽으로 돌려도 안 보이는 조각인가: 조립한 전체에서는 그리지 않아 휴대폰이 가벼워진다 */
export const isInner = tagged("in");
/** 이 그림을 나타내는 조각 */
export const pieceOfFig = (unit: Unit | null | undefined, fig: string | null | undefined): string | null =>
  (fig && Object.entries(unit?.pieces ?? {}).find(([, figs]) => figs.includes(fig))?.[0]) || null;
export const areaOf = (m: Machine, key: string | null | undefined): Area | null => m.areas.find((a) => a.key === key) ?? null;
export const unitOf = (m: Machine, key: string | null | undefined): Unit | null => m.units.find((x) => x.key === key) ?? null;
export const unitsOf = (m: Machine, area: string): Unit[] => m.units.filter((x) => x.area === area);
/** 이 그림이 있는 묶음. 두 묶음이 같이 쓰는 그림이면 부품번호로 가리고, 모르면 앞의 것 */
export function unitOfFig(m: Machine, fig: string | null | undefined, codes: readonly (string | null | undefined)[] = []): Unit | null {
  const on = fig ? m.units.filter((x) => x.figs.includes(fig)) : [];
  return on.find((x) => x.parts && codes.length > 0 && codes.every((c) => c && x.parts!.includes(c))) ?? on[0] ?? null;
}
/** 이 조각에 붙어 있는 다른 묶음의 조각들 (planterNear.ts: 모형에서 맞닿은 순서). 조각을 고르지 않았으면 묶음 전체에 붙어 있는 것 */
export function nearOf(m: Machine, unit: Unit | null | undefined, piece: string | null, most = 8): { unit: Unit; fig: string }[] {
  if (!unit) return [];
  const keys = piece ? [`${unit.key}_${piece}`, unit.key] : [unit.key, ...Object.keys(unit.pieces ?? {}).map((p) => `${unit.key}_${p}`)];
  const out: { unit: Unit; fig: string }[] = [];
  for (const k of keys) for (const n of (m.near?.[k] ?? "").split(" ").filter(Boolean)) {
    const [key, part] = n.split("_"), u = unitOf(m, key), fig = part ? u?.pieces?.[part]?.[0] : u?.figs[0];
    if (u && fig && !unit.figs.includes(fig) && !out.some((o) => o.fig === fig)) out.push({ unit: u, fig });   // 같은 도면을 나눠 쓰는 이웃은 이미 보고 있는 도면이다
  }
  return out.slice(0, most);
}
/** 이 그림이 이 기계에는 없고 같은 책의 조수가 다른 기계에만 있으면 그 기계 (예취부 6조 ↔ 7조) */
export const otherOf = (m: Machine, fig: string | null | undefined): Machine | null =>
  (fig && !m.units.some((x) => x.figs.includes(fig)) && ALL_MACHINES.find((x) => x !== m && x.id === m.id && x.model === m.model && x.units.some((u) => u.figs.includes(fig)))) || null;
/** 한 사양에만 쓰는 도면이면 그 사양 (전체 3D의 7조, G형, 따로 다는 시비기 …) */
export const specOf = (m: Machine, fig: string | null | undefined): Spec | null => (fig && m.specs?.find((s) => s.figs.includes(fig))) || null;

/** 전체를 볼 때 속에 있는 것을 고르면 나머지를 흐리게 해서 자리를 보여 준다 (덮개를 벗겨 보고 있을 때는 그대로) */
export const seeThrough = (m: Machine, bare: boolean, selected: string | null): boolean => !bare && !!unitOf(m, selected)?.inside;

const nameOf = (model: string | null | undefined) => (model ?? "").trim().toUpperCase();
/** 3D가 있는 기종이면 그 기계 (전체가 있으면 전체) */
export const machineOf = (model: string | null | undefined): Machine | null => ALL_MACHINES.find((m) => m.model === nameOf(model)) ?? null;
/** 이 기계의 책이 등록된 기종명들 (커터 책만 이름이 다른 것까지). 빌려 보는 책은 빼고 */
export const modelsOfBook = (m: Machine): string[] => [...new Set([m.model, ...("parts" in m.book ? Object.keys(m.book.also ?? {}) : "edition" in m.book ? [m.book.engine?.model, ...(m.book.add ?? []).map((x) => x.model)].filter((x): x is string => !!x) : [])])];
/** 화면이 도면을 읽어 올 기종명들: 제 책과 빌려 보는 책 */
export const sheetModelsOf = (m: Machine): string[] => [...modelsOfBook(m), ...("parts" in m.book && m.book.guest ? [m.book.guest.model] : [])];
type Titled = { title: string; model_name?: string | null; catalog_edition?: string | null; image_path?: string | null };
/** PDF 자동 등록이 붙인 이름 「pdf-import/<올린 시각>-<쪽>-…」 */
const uploadOf = (path: string | null | undefined): [at: number, page: number] | null => { const x = /^pdf-import\/(\d+)-(\d+)-/.exec(path ?? ""); return x && [Number(x[1]), Number(x[2])]; };
const during = (at: number, x: { from: number; to: number }) => at >= x.from && at <= x.to;
const PAGES = new Map<string, string[]>();
/** 쪽마다의 그림 번호 (「1-19 19-42」) */
function figsByPage(runs: string): string[] {
  if (!PAGES.has(runs)) PAGES.set(runs, runs.split(" ").flatMap((x) => { const [a, b = a] = x.split("-").map(Number); return Array.from({ length: b - a + 1 }, (_, i) => String(a + i)); }));
  return PAGES.get(runs)!;
}
/** 본체 책과 번호가 겹쳐 따로 두는 엔진 책의 도면인가: 이앙기의 책 번호 없는 도면. VP60 계열은 올린 시각으로 안다 (책 번호가 원래 없다) */
export function isEngineSheet(m: Machine, d: Titled): boolean {
  if (!("edition" in m.book) || d.catalog_edition) return false;
  const { sheets, engine } = m.book, up = uploadOf(d.image_path);
  return sheets ? !!engine && nameOf(d.model_name) === engine.model && !!up && during(up[0], engine) : nameOf(d.model_name) === m.model;
}
/** 「YH6115·YH7115 본체 Fig.57 수확프레임」은 본체 책의 도면 */
export const inPart = (title: string, part: string): boolean => new RegExp(`(^|\\s)${part}\\s+Fig`, "i").test(title);
/** 이 도면이 이 기계의 책에 든 것이면 부위표에 적은 그림 번호 (엔진 책 Fig.5 → E5), 아니면 null */
export function figIn(m: Machine, d: Titled): string | null {
  const { book } = m, name = nameOf(d.model_name), no = figLabel(d.title, d.model_name).no;
  if ("edition" in book && book.sheets && name === m.model) {
    const up = uploadOf(d.image_path);
    if (up && during(up[0], book.sheets)) return figsByPage(book.sheets.figs)[up[1] - book.sheets.first] ?? null;
  }
  if (name === m.model && m.pages?.[d.image_path ?? ""]) return m.pages[d.image_path!];
  if (!no) return null;
  if ("parts" in book) {
    if (!/fig/i.test(d.title)) return null;   // 커터 책의 표지 · 목차 쪽
    const { guest } = book;
    if (guest && name === guest.model) return inPart(d.title, guest.part) ? guest.pre + no : null;
    const pre = name === m.model ? Object.entries(book.parts).find(([part]) => !part || inPart(d.title, part))?.[1] : book.also?.[name];
    return pre === undefined ? null : pre + no;
  }
  const add = "edition" in book ? book.add?.filter((x) => x.model === name) ?? [] : [], from = add.find((x) => d.catalog_edition?.startsWith(x.edition));
  if (from) return from.pre + no;
  if (add.length && name !== m.model) return null;
  if (name !== m.model) return null;
  return ("edition" in book ? d.catalog_edition?.startsWith(book.edition) : "all" in book || inPart(d.title, book.part)) ? no : null;
}
/** 이 부품책의 도면인가 */
export const inMachineBook = (m: Machine, d: Titled): boolean => figIn(m, d) !== null;
const BOOKS: Record<string, string> = { E: "엔진", K: "커터", A: "어태치먼트", S: "스프레더", T: "트랙터 엔진", P: "살포기", Q: "PS01" };
/** 좁은 칸에 적을 그림 번호: E5 → 「엔진 5」. 빌려 보는 트랙터 책은 옆에 「트랙터」 표시(specOf)가 붙으므로 「엔진 18」 */
export const figText = (fig: string): string => (BOOKS[fig[0]] ? `${fig[0] === "T" ? "엔진" : BOOKS[fig[0]]} ${fig.slice(1)}` : fig);
/** 「Fig.130」, 「엔진 Fig.5」 */
export const figName = (fig: string): string => (BOOKS[fig[0]] ? `${BOOKS[fig[0]]} Fig.${fig.slice(1)}` : `Fig.${fig}`);
/** 화면에 적을 도면 이름: 모든 제목에 붙어 있는 책 이름을 뺀다 (「본체 하부본체」 → 「하부본체」). 제목에 이름이 없으면 Machine.names */
export function titleIn(m: Machine, d: Titled): string {
  const parts = "part" in m.book ? [m.book.part] : "parts" in m.book ? [...Object.keys(m.book.parts), m.book.guest?.part ?? ""].filter(Boolean) : [];
  return m.names?.[figIn(m, d) ?? ""] ?? parts.reduce((t, p) => t.replace(new RegExp(`^${p}\\s+`), ""), sheetName({ title: d.title, model_name: d.model_name ?? null })).replace(/^(\d) (?:조|(?=드라이브))/, "$1조 ");
}
/** 한 책에 기종이 둘이면(YH570 · YH470) 같은 기종의 것, 없으면 그 책의 첫 모형 */
const twin = (m: Machine, all: Machine[]): Machine | undefined => all.find((x) => x.m === m.m) ?? all[0];
/** 이 부위만 따로 자세히 그린 모형 (콤바인 전체의 예취부 → 예취부 3D) */
export const closeUpOf = (m: Machine, area: string | null | undefined): Machine | null =>
  (!m.only && twin(m, ALL_MACHINES.filter((x) => x.only && x.model === m.model && x.only === areaOf(m, area)?.name))) || null;
/** 기계의 한 부분만 그린 모형이면 그 기계 전체 */
export const wholeOf = (m: Machine): Machine | null => (m.only && twin(m, ALL_MACHINES.filter((x) => !x.only && x.model === m.model))) || null;

/** 이 그림이 기계 어디인지 보여 주는 주소. 7조에만 있는 그림이면 7조 모형으로 */
export function machinePath(m: Machine, fig: string | null | undefined, code?: string | null): string | null {
  const x = unitOfFig(m, fig, [code]), other = x ? null : otherOf(m, fig);
  if (other) return machinePath(other, fig, code);
  return x ? hrefOf(m, { a: x.area, u: x.key, f: fig, p: code }) : null;
}

/** 묶음을 고르거나 그 도면을 열 때 먼저 짚어 줄 부품번호 */
export const leadOf = (unit: Unit | null | undefined, fig?: string | null): string | null => (fig && unit?.lead?.[fig]) || unit?.parts?.[0] || null;
/** 여러 묶음이 나눠 쓰는 도면에서 이 묶음의 부품번호들. 혼자 쓰는 도면이면 null */
export const shareOf = (m: Machine, unit: Unit | null | undefined, fig: string | null | undefined): string[] | null =>
  (fig && unit?.parts && m.units.filter((x) => x.figs.includes(fig)).length > 1 && unit.parts) || null;

export type PartFound = { unit: Unit | null; fig: string; codes: string[]; n: number };
/** 부품 찾기 결과(도면마다)를 묶음 순서로 모은다. 한 그림이 두 쪽이면 하나로, 여러 묶음이 나눠 쓰는 도면은 묶음마다 하나씩, 자리가 없는 도면은 맨 뒤에 */
export function placesOf(m: Machine, hits: { fig: string | null; codes: string[]; n: number }[]): PartFound[] {
  const by = new Map<string, PartFound>();
  for (const h of hits) {
    if (!h.fig) continue;
    const was = by.get(h.fig);
    if (was) { was.codes = [...new Set([...was.codes, ...h.codes])]; was.n += h.n; } else by.set(h.fig, { unit: null, fig: h.fig, codes: [...h.codes], n: h.n });
  }
  const found = [...by.values()].flatMap((p): PartFound[] => {
    if (!m.units.some((x) => x.parts && x.figs.includes(p.fig))) return [{ ...p, unit: unitOfFig(m, p.fig, p.codes) }];
    const own = new Map<Unit | null, string[]>();
    for (const c of p.codes) { const x = unitOfFig(m, p.fig, [c]); own.set(x, [...(own.get(x) ?? []), c]); }
    return own.size > 1 ? [...own].map(([unit, codes]) => ({ unit, fig: p.fig, codes, n: codes.length })) : [{ ...p, unit: unitOfFig(m, p.fig, p.codes) }];
  });
  const at = (p: PartFound) => (p.unit ? m.units.indexOf(p.unit) : m.units.length);
  return found.sort((a, b) => at(a) - at(b) || a.fig.localeCompare(b.fig, "en", { numeric: true }));
}

export type ChipIn = { key: string; x: number; y: number; w: number; /** 위 줄에 놓을 것 */ up: boolean };
export type ChipOut = ChipIn & { lx: number; ly: number };
/**
 * 부위 이름표 자리: 기계를 가리지 않게 위와 아래에 줄 맞춰 놓는다. 한 줄에 안 들어가면 여러 줄로 나누되, 가리키는 자리의 왼쪽·오른쪽 순서를 지킨다.
 * top은 위쪽 단추 자리.
 */
export function placeChips(items: readonly ChipIn[], view: { w: number; h: number; top: number }, height = 32, gap = 5): ChipOut[] {
  const out: ChipOut[] = [];
  for (const up of [true, false]) {
    const own = items.filter((i) => i.up === up).sort((a, b) => a.x - b.x);
    if (!own.length) continue;
    // 줄마다 너비가 비슷하게 차례로 나눠 담는다. 넘치는 줄이 있으면 넓은 것부터 다시 담아 보고, 그래도 넘치면 한 줄 늘린다
    const wide = (l: ChipIn[]) => l.reduce((a, i) => a + i.w + gap, gap);
    let lines: ChipIn[][] = [];
    const share = (order: ChipIn[], rows: number) => {
      const l: ChipIn[][] = Array.from({ length: rows }, () => []);
      for (const i of order) l.reduce((a, x) => (wide(x) < wide(a) ? x : a)).push(i);
      return l;
    };
    const fits = () => lines.every((l) => wide(l) <= view.w);
    for (let rows = Math.ceil(wide(own) / view.w); rows <= own.length; rows++) {
      lines = share(own, rows);
      if (!fits()) lines = share([...own].sort((a, b) => b.w - a.w), rows).map((l) => l.sort((a, b) => a.x - b.x));
      if (fits()) break;
    }
    for (const [r, line] of lines.entries()) {
      const y = up ? view.top + height / 2 + r * (height + gap) : view.h - gap - height / 2 - r * (height + gap);
      const at = line.map((i) => Math.min(view.w - gap - i.w / 2, Math.max(gap + i.w / 2, i.x)));
      for (let i = 1; i < line.length; i++) at[i] = Math.max(at[i], at[i - 1] + (line[i - 1].w + line[i].w) / 2 + gap);
      let end = view.w - gap;
      for (let i = line.length - 1; i >= 0; i--) { at[i] = Math.min(at[i], end - line[i].w / 2); end = at[i] - line[i].w / 2 - gap; }
      line.forEach((i, n) => out.push({ ...i, lx: at[n], ly: y }));
    }
  }
  return out;
}
/** 이름표를 위에 둘 것과 아래에 둘 것으로 나눈다: 가리키는 자리가 높은 것부터 반을 위로. 한쪽만 줄이 늘어나면 가운데 것 한두 개를 반대쪽으로 보낸다 */
export function splitChips(items: readonly Omit<ChipIn, "up">[], view: { w: number; h: number; top: number }): Set<string> {
  const sorted = [...items].sort((a, b) => a.y - b.y), half = Math.ceil(sorted.length / 2);
  const upTo = (n: number) => new Set(sorted.slice(0, n).map((i) => i.key));
  let best = upTo(half), least = Infinity;
  for (const n of [half, half + 1, half - 1, half + 2, half - 2]) {
    if (n < 0 || n > sorted.length) continue;
    const keys = upTo(n), chips = placeChips(items.map((i) => ({ ...i, up: keys.has(i.key) })), view);
    const rows = (up: boolean) => new Set(chips.filter((c) => c.up === up).map((c) => c.ly)).size;
    const cost = Math.max(rows(true), rows(false)) * 10 + rows(true) + rows(false);
    if (cost < least) { best = keys; least = cost; }
  }
  return best;
}
