import { AW465, AW473, AW573, AW6114, AW7114, BASIS_AW, BASIS_OLD, BASIS_SMALL, YH470, YH5101, YH570, YH6115, YH6140, YH7115, YH7140, specsIn } from "./combine3d";
import { ONLY_6, ONLY_7, WHOLE_6114 } from "./combineAw";
import { SPECS_473, SPECS_573, WHOLE_465, WHOLE_473, WHOLE_573 } from "./combineOld";
import { COMBINE_ENGINE_NEAR } from "./combineEngineNear";
import { COMBINE_OLD_NEAR } from "./combineOldNear";
import { COMBINE_SMALL_NEAR } from "./combineSmallNear";
import { NAMES_470, PAGES_470, SPECS_470, SPECS_5101, WHOLE_470, WHOLE_5101, WHOLE_570 } from "./combineSmall";
import { COMBINE_WHOLE_NEAR } from "./combineWholeNear";
import type { Area, Machine, Unit } from "./machine3d";
import { MODEL_FILES } from "./modelFiles";

/**
 * 콤바인 전체 3D(6조 YH6115 · YH6140, 5조 YH5101 · YH570, 4조 YH470, 앞선 계열 AW6114 · AW573 · AW465 · AW473)의 부위표. 모형은 scripts/models/combine.py, 쓰는 화면과 규칙은 이앙기 전체(machine3d.ts)와 같다.
 * YH6115는 본체 · 엔진 · 커터 · 어태치먼트 네 권이 한 기종명으로 등록되어 있고 그림 번호가 겹친다. 본체는 번호 그대로, 나머지는 앞에 E · K · A를 붙여 가린다(machine3d.ts figIn).
 * 예취부는 자세한 3D가 따로 있어서 여기서는 그 부위(커버, 분초판 …)를 한 묶음씩으로만 그리고, 누르면 예취부 3D로 이어진다.
 */
const AREAS: Area[] = [
  { key: "head", name: "예취부", hint: "분초판, 픽업, 예취날, 반송 (자세한 3D가 따로 있어요)", tag: "hcover", dir: [-1, 0.5, 0.8] },
  { key: "cab", name: "캐빈 · 에어컨", hint: "지붕, 유리, 문, 후사경, 에어컨", tag: "roof", dir: [-1, 0.5, -0.9], around: ["steering", "seat"] },
  { key: "ctrl", name: "운전석 · 조작", hint: "핸들, 레버, 의자, 발판, 모니터", tag: "steering", dir: [-0.9, 0.8, 0.9], around: ["cabframe"] },
  { key: "engine", name: "엔진 · 연료", hint: "엔진, 머플러, 에어클리너, 라디에이터, 연료탱크", tag: "enginecover", dir: [-0.5, 0.6, -1], around: ["chassis"], open: true },
  { key: "hyd", name: "유압 · 배관", hint: "유압밸브, 펌프, 배관, 예취 상하실린더", tag: "headlift", dir: [-0.8, 1, 0.8], around: ["chassis", "hst", "counter"] },
  { key: "mission", name: "미션 · H.S.T.", hint: "미션케이스와 속 기어, 차축케이스, H.S.T.", tag: "mission", dir: [-1, 0.6, 0.8], around: ["wheels"] },
  { key: "track", name: "크롤러 · 섀시", hint: "크롤러, 스프로킷, 롤러, 트랙프레임, 스윙, 섀시", tag: "crawler", dir: [-0.7, 0.6, 1] },
  { key: "counter", name: "카운터 · 벨트", hint: "카운터케이스, 탈곡 구동, 왼쪽 옆 벨트", tag: "sidebelts", dir: [-0.6, 0.5, 1], around: ["threshbody", "chassis"] },
  { key: "thresh", name: "탈곡부", hint: "탈곡통, 처리드럼, 피드체인, 커버", tag: "feed", dir: [-0.5, 0.8, 1], open: true },
  { key: "sort", name: "선별 · 풍구", hint: "요동선별, 풍구팬, 1번·2번 컨베이어, 흡인팬", tag: "suction", dir: [-0.4, 0.9, 1], around: ["threshbody"] },
  { key: "straw", name: "짚 배출 · 커터", hint: "짚 배출 체인, 커터, 집속기", tag: "cutter", dir: [1, 0.7, 0.9] },
  { key: "tank", name: "그레인탱크", hint: "곡물탱크, 고정, 커버", tag: "tankcover", dir: [0.4, 0.6, -1] },
  { key: "auger", name: "배출 오거", hint: "하단 오거, 종오거, 오거 관, 배출구, 클러치", tag: "augerpipe", dir: [0.6, 0.7, 1] },
  { key: "elec", name: "전장 · 주유장치", hint: "배터리, 배선, 컨트롤러, 자동 주유", tag: "battery", dir: [-0.8, 0.8, -0.6], around: ["chassis", "bodyframe"] },
];

const split = (s: string) => s.trim().split(/\s+/).filter(Boolean);
/** 묶음마다 [YH6115 그림, YH6140 그림]: 조각을 같은 차례로 적는다. 빈칸이 조각, +는 같은 조각을 쓰는 사양 다른 도면, 「-」는 그 책에 없는 조각. YH6140 칸이 더 길면 남는 것은 YH6140에만 있는 조각 */
const FIGS: Record<string, [string, string]> = {};
const u = (area: string, key: string, name: string, hint: string, a: string, b: string, more: Partial<Unit> = {}): Unit => { FIGS[key] = [a, b]; return { key, area, name, hint, figs: [], ...more }; };
const COVER = { cover: true }, INSIDE = { inside: true };

/** 발통의 바퀴 수 (한쪽): 책의 트랙롤러 · 이퀄라이저 · 캐리어롤러 · 크롤러가이드 도면의 수량 칸을 둘로 나눈 것 */
const ROLLERS = (track: number, eq: number, carrier: number, guide: number) => `한쪽에 트랙롤러 ${track} · 이퀄라이저 ${eq} · 캐리어롤러 ${carrier} · 가이드 ${guide}, 스프로킷과 아이들러`;
const UNITS: Unit[] = [
  u("cab", "roof", "캐빈 지붕", "지붕 덮개와 안쪽 천장", "297 298", "293 294", COVER),
  u("cab", "cabframe", "캐빈 몸체", "기둥과 바닥, 작업등, 방진고무", "299 308", "285+290+296 302"),
  u("cab", "cabglass", "캐빈 유리창", "왼쪽 창, 뒤 창, 앞 유리", "301 302 303", "289 292 286"),
  u("cab", "cabdoor", "캐빈 문", "문틀, 시일, 문유리, 잠금장치", "315 316 317 318", "288+355 - 287 -"),
  u("cab", "cabtrim", "캐빈 의장 · 시일", "앞 아래 검은 커버, 시일, 스테레오, 스위치 대", "304 305 306 307 330 332", "298 299 300 301 319 321", INSIDE),
  u("cab", "mirror", "후사경 · 워셔탱크", "양옆 후사경, 유리 닦는 물통", "296 300", "297 295"),
  u("cab", "aircon", "에어컨", "지붕 속 에어컨, 호스, 덕트, 콤프레셔", "309 310 311 312 313 314 319 -", "303 304 - 305 - 306+307 309 308", INSIDE),

  u("ctrl", "steering", "스티어링", "칼럼, 핸들, 핸들 아래 기어", "240 241+243 242+244", "243 244 245", INSIDE),
  u("ctrl", "sidecol", "사이드칼럼", "의자 왼쪽 조작판과 스위치", "245+247 246+248", "246 247", INSIDE),
  u("ctrl", "frontcol", "모니터 · 앞 칼럼", "핸들 앞 모니터와 덮개", "249", "248", INSIDE),
  u("ctrl", "levers", "레버", "주변속, 부변속, 탈곡 클러치", "251 252 253 254", "250 251 252 253", INSIDE),
  u("ctrl", "brake", "브레이크 페달", "페달과 당김줄", "250", "249", INSIDE),
  u("ctrl", "seat", "의자", "의자와 의자 받침", "271 272", "266 267", INSIDE),
  u("ctrl", "floor", "발판 · 바닥판", "바닥 고무판, 앞 덮개, 방진고무, 여는 장치, 발판", "265 266 267 268 269 270 273 274", "- 261 262 263 264 265 - 291"),

  u("engine", "engine", "엔진", "블럭, 헤드, 오일섬프, 기어케이스, 풀리, 마운트", "1 2 3 E1 E2 E3 E4 E7 E9", "1 2 3 T1 - T3 T11 T6 T9 T2 T4 T5 T7 T8 T10 T12 T13", { inside: true, inner: ["E7", "E9", "bT5", "bT7", "bT8", "bT10", "bT12"] }),
  u("engine", "engparts", "흡기 · 연료 · 시동 · 발전", "매니폴드, 터빈, 오일·냉각수, 분사펌프, 시동모터, 발전기, ECU", "E5 E6 E8 E10 E11 E12 E13 E14 E15 E16 E17 E18 E19 E20", "T18 T15 T19 T22 - T23 T25 T27 - T29 T30 T34 T35 T32 T14 T16 T17 T21 T24 T26 T28 T31 T33 T36", INSIDE),
  u("engine", "exhaust", "머플러 · 배기정화", "머플러, ATD유니트(DPF)", "10 E21", "10 T20", INSIDE),
  u("engine", "airclean", "에어클리너 · 인터쿨러", "에어클리너, 프리클리너, 인터쿨러", "7 8 9", "8 - 9", INSIDE),
  u("engine", "radiator", "라디에이터 · 회전스크린", "라디에이터와 팬 통, 도는 망, 검불 흡입기", "11 12 13 -", "11+12 13 14 284"),
  u("engine", "enginecover", "엔진실 커버", "오른쪽 둥근 커버와 속 덮개", "295+369", "283", COVER),
  u("engine", "fuel", "연료탱크 · 요소수탱크", "연료탱크, 급유구와 호스, 요소수탱크", "4 5 6", "4 5 6+7", INSIDE),

  u("hyd", "valve", "유압밸브 · 펌프", "여러 단으로 붙은 밸브와 펌프", "255+256", "254", INSIDE),
  u("hyd", "hydpipe", "유압 배관", "카운터케이스 · H.S.T. · 실린더로 가는 호스, 오일쿨러, 필터", "257 258 259+261 260+262", "255 256 257 258", INSIDE),
  u("hyd", "headlift", "예취 상하실린더 · 회동지점", "예취부를 드는 실린더와 돌아가는 받침", "263 264", "259 260"),

  u("mission", "mission", "미션케이스", "케이스, 커버, 주차브레이크, 센서, 보조시프트, 배관", "210 203 209 211 228 229", "212 205 211 213 230 231", INSIDE),
  u("mission", "missiongear", "미션 속 축 · 기어", "입력축, 주행·회전구동축, P.T.O.축, 유성기어, 감속", "213 214 215 216 217 218 219 220 221 222 223 224 225", "215 216 217 218 219 220 221 222+358 223 224 225 226 227", { inside: true, within: "mission" }),
  u("mission", "axle", "차축케이스 · 스프로킷축", "좌우 차축케이스와 그 속의 축", "212 226", "214 228", { inside: true, inner: ["226"] }),
  u("mission", "hst", "H.S.T.", "미션 뒤에 붙은 무단변속기", "227", "229", INSIDE),
  u("mission", "drivebelt", "주행 구동벨트", "엔진에서 미션으로 가는 벨트와 텐션", "204", "206", INSIDE),

  u("track", "crawler", "크롤러", "고무 크롤러", "289", "279"),
  u("track", "wheels", "스프로킷 · 롤러", ROLLERS(4, 2, 2, 2), "287 283 284 285 288 286", "277 273 274 275 278 276"),
  u("track", "trackframe", "트랙프레임", "롤러를 잡는 좌우 틀", "281+282", "272"),
  u("track", "swing", "스윙(수평제어)", "기체를 올리고 내리는 암과 실린더", "290+292 291+293", "280 281", INSIDE),
  u("track", "chassis", "섀시프레임", "기체 바닥 틀, 머드가이드, 미션 취부", "275+276 279 280", "268 270 271"),
  u("track", "bodyframe", "바닥프레임(기둥)", "섀시에 세운 기둥과 가로대", "294", "282"),

  u("counter", "counter", "카운터케이스", "케이스, 위 밸브, 취부", "231 230 239 368", "234 232 242 233", INSIDE),
  u("counter", "countergear", "카운터케이스 속 축 · 기어", "클러치, 체인, 축, 풀리, 조작", "232 233 234 235 236 237 238", "235 236 237 238 239 240 241", { inside: true, within: "counter" }),
  u("counter", "threshdrive", "탈곡 구동", "엔진에서 카운터케이스로 가는 벨트와 이음축", "205 206", "207 208", INSIDE),
  u("counter", "sidebelts", "왼쪽 옆 벨트", "풍구, 1차·2차, 카운터, 스윙, 커터 벨트", "143 144 145 146 147 148 149 150", "145 146 147 148 149 150 151 152", INSIDE),

  u("thresh", "threshbody", "탈곡 본체", "하부·상부본체, 출구, 뒤 틀, 받이망, 공급판", "130 131 132 133 134 135 136 129 140 141 142", "132 133 134 135 136 137 138 131 142 143 144"),
  u("thresh", "threshleft", "탈곡실 왼쪽 틀", "피드체인 틀, 휠케이스", "137 138 139", "139 140 141"),
  u("thresh", "drum", "탈곡통", "탈곡통과 축, 벨트, 구동케이스", "162 163 154 155 159", "164 165 156 157 161+354", INSIDE),
  u("thresh", "drumcover", "탈곡실 커버", "위로 여는 커버, 앞 커버와 받침봉", "164 157 158", "166+167 159 160", COVER),
  u("thresh", "leftcover", "왼쪽 옆 커버", "흰 커버와 빨간 아래 커버", "152+153 151", "154+155 153", COVER),
  u("thresh", "process", "처리드럼", "처리드럼, 받이망, 축, 커버", "165 166 167 168", "168 169 170 171", INSIDE),
  u("thresh", "feed", "피드체인 · 연결반송", "피드체인, 짚 고정, 연결반송, 탈곡 깊이조절", "190 191 192 193 194 128 127", "192 193 194 195 196 130 129"),

  u("sort", "sieve", "요동선별", "요동선별 틀과 체, 축, 조작", "171 172 173 169 170 174", "174 176 175 172 173 177", INSIDE),
  u("sort", "fan", "풍구팬 · 프리팬", "풍구팬, 프리팬, 2차 팬", "176 177 175 178", "179 - 178 180", INSIDE),
  u("sort", "screw1", "1번 컨베이어 · 양곡", "알곡을 모아 탱크로 올리는 오거", "179 180 181 182", "181 182 183 184", INSIDE),
  u("sort", "screw2", "2번 컨베이어 · 환원", "덜 털린 것을 다시 올리는 오거와 2번처리통", "183 184 185 186 187", "185 186 187 188 189", INSIDE),
  u("sort", "suction", "흡인팬", "뒤쪽 가로 팬과 구동", "188 189 160", "190 191 162", INSIDE),

  u("straw", "strawchain", "짚 배출 체인", "배출 체인, 이삭 끝, 잡이, 오픈", "195 196 197 202", "197 198 199 204", INSIDE),
  u("straw", "strawtop", "짚 배출 덮개", "뒤 위쪽 빨간 덮개와 틀", "200 201", "202 203", COVER),
  u("straw", "strawdrive", "짚 배출 구동 · 절환", "구동케이스, 벨트, 커터로 보낼지 정하는 판", "161 156 198 199", "163 158 200 201", INSIDE),
  u("straw", "cutter", "커터", "커터 틀, 저속·고속 칼날 축, 스크레이퍼, 절환암", "K1 K3 K4 K5 K6 K13 365", "K1 K3 K4 K5 K6 K13 353", { within: "cuttercover" }),
  u("straw", "cuttercover", "커터 구동 · 커버", "커터 구동과 겉 커버", "K2 K7 K8 K9 K10 K11 K12", "K2 K7 K8 K9 K10 K11 K12"),
  u("straw", "binder", "집속기(어태치먼트)", "따로 다는 것: 짚을 모아 떨구는 축과 가이드", "A1 A2 A3 A4 A5", "- - - - -"),

  u("tank", "tank", "곡물탱크", "탱크, 고정, 요동바닥판", "345+347 349 350 354", "334+336 - 338 342"),
  u("tank", "tankcover", "탱크 커버", "오른쪽 겉 커버와 뒤 커버", "346+348 353", "335+337 341", COVER),

  u("auger", "lowauger", "하단 오거", "탱크 바닥의 오거와 뒤 연결 케이스", "336 337", "325 326", INSIDE),
  u("auger", "upauger", "종오거", "곧게 선 오거와 틀, 돌리는 모터", "338 339 351", "327 328 339"),
  u("auger", "augerjoint", "오거 연결케이스", "위에서 꺾이는 케이스, 속 기어, 드는 실린더", "340 341 342", "329 - 330"),
  u("auger", "augerpipe", "오거 관 · 배출구", "긴 오거와 끝 배출구, 무선", "343 344 355 -", "331 333 343 332"),
  u("auger", "augerrest", "오거 받침", "오거를 얹어 두는 받침", "352", "340"),
  u("auger", "augerdrive", "오거 구동 · 클러치", "입력케이스, 벨트, 클러치", "333 334 335", "322 323 324", INSIDE),

  u("elec", "battery", "배터리", "배터리와 케이블", "321", "311", INSIDE),
  u("elec", "harness", "배선", "주행, 그레인탱크, 콤프레셔, 오거, 캐빈, 탈곡 배선", "322+323 324 325 326 327 329 370", "312 313 - 314+315 316 318 -", INSIDE),
  u("elec", "control", "컨트롤러", "섀시의 컨트롤러 묶음, SA-R", "277+278 331", "269 320", INSIDE),
  u("elec", "oiler", "자동 주유장치", "오일통과 펌프, 체인으로 가는 관", "356+358 357+359 360 371", "344+346 345+347 348 -", INSIDE),
];

/** 조각의 이름은 YH6115의 첫 그림 번호, YH6115에 없는 것은 b와 YH6140의 번호 (모형의 조각 이름과 같다) */
export function pairPieces([a, b]: [string, string], col: 0 | 1): Pick<Unit, "figs" | "pieces"> {
  const [x, y] = [split(a), split(b)];
  const rows = y.map((h, i) => { const g = x[i] ?? "-", own = col ? h : g; return [g === "-" ? `b${h.split("+")[0]}` : g.split("+")[0], own === "-" ? [] : own.split("+")] as const; }).filter(([, figs]) => figs.length);
  return { figs: rows.flatMap(([, figs]) => figs), pieces: Object.fromEntries(rows) };
}
/** 적은 그대로 (시험에서 두 책의 조각 수가 같은지 본다) */
export const WHOLE_FIGS: Readonly<Record<string, [string, string]>> = FIGS;

const unitsOf = (col: 0 | 1): Unit[] => UNITS.map((x) => {
  const own = pairPieces(FIGS[x.key], col);
  return { ...x, ...own, ...(x.inner && { inner: x.inner.filter((p) => own.pieces![p]) }) };
}).filter((x) => x.figs.length);
/** 예취부 3D의 부위 하나 = 여기서는 묶음 하나. 모형은 6조이고 7조 도면도 같이 연다 */
const headOf = (m: Machine, seven: Machine): Unit[] => m.areas.map((a) => {
  const own = m.units.filter((x) => x.area === a.key), figs = [...own, ...seven.units.filter((x) => x.area === a.key)].flatMap((x) => x.figs);
  return { key: `h${a.key}`, area: "head", name: a.name, hint: a.hint, figs: [...new Set(figs)], ...(own.every((x) => x.cover) && COVER), ...(own.every((x) => x.inside) && INSIDE) };
});
const seven = (model: string, figs: string) => ({ name: "7조", note: `7조(${model})에만 쓰는 도면이에요. 여기 모형은 6조이고, 7조 모형은 예취부 3D에서 골라요.`, figs: split(figs) });
/** 예취부에서 7조에만 쓰는 그림 */
const headAlt = (m: Machine, seven: Machine) => [...new Set(seven.units.flatMap((x) => x.figs))].filter((f) => !m.units.some((x) => x.figs.includes(f))).join(" ");

/** YH6115 · YH7115: 부품책 0CNP6-M05021 본체와 엔진 · 커터 · 어태치먼트 */
export const YH6115_ALL: Machine = {
  id: "yh6115all", path: "/diagrams/yh6115-3d", file: MODEL_FILES.combine6115, model: "YH6115 / YH7115", label: "YH6115", size: "6조",
  book: { parts: { 본체: "", 엔진: "E", 커터: "K", 어태치먼트: "A" } },
  title: "콤바인 전체", short: "콤바인 전체", dir: [-1, 0.45, 0.95], areas: AREAS, around: ["chassis", "trackframe"], near: COMBINE_WHOLE_NEAR, units: [...headOf(YH6115, YH7115), ...unitsOf(0)],
  others: [{ name: "예취 페달 · 배선, 반송체인 한 벌", figs: split("320 328 372 373") }, { name: "부대품 · 설명서", figs: split("361 362 A7") }, { name: "명판", figs: split("363 364 K14 K15 A6") }],
  rest: "명판, 부대품, 반송체인",
  specs: [
    seven("YH7115", `153 276 347 348 358 359 362 ${headAlt(YH6115, YH7115)}`),
    { name: "피칭", note: "앞뒤로도 기울기를 맞추는 피칭(U.F.O.) 사양의 도면이에요. 기계에 이 장치가 있는지 보고 고르세요.", figs: split("243 244 247 248 256 261 262 278 282 292 293 323") },
    { name: "피칭 없음", note: "피칭(U.F.O.)이 없는 사양의 도면이에요. 앞뒤 기울기까지 맞추는 기계면 「피칭」 도면을 보세요.", figs: split("241 242 245 246 255 259 260 277 281 290 291 322") },
  ],
};
/** YH6140 · YH7140: 본체 책 한 권(제목에 책 이름 없음)과 커터 책 0CNP7-M01460(기종명이 「YH6140/7140」). 엔진 · 어태치먼트 책은 등록되어 있지 않다 */
/** 엔진 책이 등록되어 있지 않은 YH6140 · YH7140은 같은 4TN101FDT 엔진을 쓰는 트랙터 YT6135 · YT6145의 엔진 책을 빌려 본다. 다른 것은 설명서의 소모품 표와 트랙터 책의 부품번호를 견줘 확인한 것만 적는다 */
const TRACTOR_ENGINE = { name: "트랙터", note: "트랙터 YT6135·YT6145 엔진 책의 도면이에요. 이 콤바인과 같은 계열 엔진(4TN101FDT)이라 빌려서 보여 드려요. 팬벨트와 유수분리기 필터는 콤바인과 번호가 다르고, ECU처럼 기계에 맞춰 나오는 부품도 다를 수 있어요. 주문하기 전에 실물의 부품번호를 꼭 확인하세요.", figs: Array.from({ length: 36 }, (_, i) => `T${i + 1}`) };
const WORDS_6140: Record<string, Partial<Unit>> = {
  wheels: { hint: ROLLERS(5, 2, 2, 3) },
  engine: { hint: "블럭, 헤드, 플라이휠, 크랭크축, 피스톤, 밸런서, 풀리, 마운트" }, engparts: { hint: "매니폴드, 터빈, EGR, 스로틀, 팬벨트, 공통레일, 시동모터, 발전기, ECU" },
};
export const YH6140_ALL: Machine = {
  ...YH6115_ALL, version: true, file: MODEL_FILES.combine6140, model: "YH6140 / YH7140", label: "YH6140",
  book: { parts: { "": "" }, also: { "YH6140/7140": "K" }, guest: { model: "YT6135 / YT6145", part: "엔진", pre: "T" } }, near: { ...COMBINE_WHOLE_NEAR, ...COMBINE_ENGINE_NEAR },
  areas: AREAS.map((a) => (a.key === "engine" ? { ...a, dir: [-1, 0.65, 0.35] } : a)),   // 라디에이터 뒤에 숨지 않게 배기 쪽에서 본다
  units: [...headOf(YH6140, YH7140), ...unitsOf(1).map((x) => ({ ...x, ...WORDS_6140[x.key] }))],
  others: [{ name: "예취 페달 · 배선, 반송체인 한 벌", figs: split("310 317 356 357") }, { name: "부대품 · 설명서", figs: split("349 350") }, { name: "명판", figs: split("351 352 K14 K15") }],
  // 커터 책은 제목이 모두 「커터」다: YH6115의 커터 책과 그림마다 부품번호를 견줘 차례가 같은 것을 보고 이름을 적었다
  names: Object.fromEntries("프레임 구동 저속축 고속축 변속축 스크레이퍼 본체커버 사이드커버 하부커버 상부커버 알람 취부 절환암 명판 안전명판".split(" ").map((n, i) => [`K${i + 1}`, n])),
  specs: [TRACTOR_ENGINE, seven("YH7140", `155 336 337 346 347 350 ${headAlt(YH6140, YH7140)}`)],
};

/** 5조 · 4조 기종의 조각: YH6115 칸과 같은 차례로 적힌 그림 번호와, 그 기종에만 있는 조각(「c88:88」) */
function smallPieces(key: string, own: string): Pick<Unit, "figs" | "pieces"> {
  const base = split(FIGS[key][0]), rows = split(own).flatMap((g, i): [string, string[]][] => {
    const [figs, name] = g.split(":").reverse();
    return figs === "-" ? [] : [[name ?? base[i].split("+")[0], figs.split("+")]];
  });
  return { figs: [...new Set(rows.flatMap(([, figs]) => figs))], pieces: Object.fromEntries(rows) };   // AW473의 연결케이스 · 주유장치는 한 도면이 두 조각이다
}
/** 어느 조각이 누구의 것인지 세어 보는 시험용: 칸 수가 6조의 칸 수와 같아야 한다 */
export const smallCounts = (column: Readonly<Record<string, string>>): [string, number, number][] =>
  Object.entries(column).map(([key, own]) => [key, split(own).filter((g) => !g.includes(":")).length, split(FIGS[key][0]).length]);
const WORDS_SMALL: Record<string, Partial<Unit>> = {
  wheels: { hint: ROLLERS(5, 1, 1, 2) },
  threshbody: { hint: "하부바디프레임, 상부본체, 출구, 뒤 틀, 받이망, 공급판" }, fan: { hint: "풍구팬, 2차 팬, 셔터" }, sidebelts: { hint: "1차·2차, 카운터, 스윙, 커터 벨트" }, chassis: { hint: "기체 바닥 틀, 머드가이드, 미션 취부, 웨이트" },
  control: { hint: "섀시의 컨트롤러 묶음, SA-R" }, screw2: { hint: "덜 털린 것을 다시 올리는 오거와 2번처리통" }, fuel: { name: "연료탱크", hint: "연료탱크, 급유구와 호스" }, airclean: { name: "에어클리너", hint: "에어클리너와 흡기 관" },
};
const smallUnits = (column: Readonly<Record<string, string>>, words: Record<string, Partial<Unit>>): Unit[] => UNITS.flatMap((x) => {
  if (!column[x.key]) return [];
  const own = smallPieces(x.key, column[x.key]);
  return [{ ...x, ...words[x.key], ...own, ...(x.inner && { inner: x.inner.filter((p) => own.pieces![p]) }) }];
});
function smallWhole(head: Machine, column: Readonly<Record<string, string>>, words: Record<string, Partial<Unit>>, specs: typeof SPECS_470, more: Pick<Machine, "file" | "others"> & Partial<Machine>): Machine {
  const units = [...headOf(head, head), ...smallUnits(column, words)];
  return {
    ...YH6115_ALL, version: true, model: head.model, m: head.m, label: head.label, size: head.size, basis: BASIS_SMALL, near: COMBINE_SMALL_NEAR, units, specs: specsIn(units, specs),
    areas: AREAS.map((a) => (a.key === "straw" ? { ...a, hint: "짚 배출 체인, 커터" } : a)),
    book: { parts: { 엔진: "E", 커터: "K", "": "" }, also: { "YH470 / YH570 / YH5101": "K" } }, ...more,
  };
}
const smallOthers = (head: string, kit: string, plates: string, chain = ", 반송체인 한 벌"): Machine["others"] => [
  { name: `예취 페달 · 배선${chain}`, figs: split(head) }, { name: "부대품", figs: split(kit) }, { name: "명판", figs: split(plates) }];
/** YH5101 (5조): 본체 · 엔진 한 권과, 세 기종이 같이 쓰는 커터 책 */
export const YH5101_ALL: Machine = smallWhole(YH5101, WHOLE_5101, { ...WORDS_SMALL, fuel: {}, airclean: {} }, SPECS_5101, { file: MODEL_FILES.combine5101, others: smallOthers("267 275 353", "306", "307 308 K14 K15") });
/** YH570 (5조) · YH470 (4조): 한 책의 두 기종. 예취부와 주유장치, 탈곡깊이조절만 다르고 나머지는 같은 도면이다 */
const BOOK_470 = { names: NAMES_470, pages: PAGES_470 };
export const YH570_ALL: Machine = smallWhole(YH570, WHOLE_570, WORDS_SMALL, SPECS_470, { ...BOOK_470, file: MODEL_FILES.combine570, others: smallOthers("319 327 396", "364", "365 366 K14 K15") });
export const YH470_ALL: Machine = smallWhole(YH470, WHOLE_470, WORDS_SMALL, SPECS_470, { ...BOOK_470, file: MODEL_FILES.combine470, others: smallOthers("319 327 395", "363", "365 366 K14 K15") });

/** AW6114 · AW7114: YH6115보다 앞선 계열. 배치와 도면의 차례가 거의 같고, 요소수 장치와 어태치먼트가 없는 대신 커터 밑에 짚을 펴 뿌리는 확산장치(커터 책 Fig.15~18)가 있다 */
const WORDS_AW: Record<string, Partial<Unit>> = {
  exhaust: { name: "머플러", hint: "엔진 옆 머플러와 관" }, fuel: { name: "연료탱크", hint: "연료탱크, 급유구와 호스" }, cutter: { name: "커터 · 확산장치", hint: "칼날 축, 밑에서 짚을 펴 뿌리는 나사" },
  roof: { hint: "지붕과 앞의 검은 챙, 전조등 네 개, 속 천장" }, mirror: { hint: "양옆 거울, 유리 닦는 물통" },
};
/** AW 계열에만 있는 확산장치는 커터 틀과 덮개에 맞닿아 있다 */
const SPREADER_NEAR = { cutter_wK15: "cutter_wK17 cutter_wK16 cuttercover_K9", cutter_wK16: "cutter_wK17 cuttercover_wK18 cutter_wK15 cuttercover_K9", cutter_wK17: "cutter_wK16 cutter_wK15 cutter_K1 cuttercover_wK18", cuttercover_wK18: "cutter_wK16 cutter_wK17 cuttercover_K9" };
export const AW6114_ALL: Machine = {
  ...YH6115_ALL, version: true, m: "AW6114", file: MODEL_FILES.combineaw, model: AW6114.model, label: "AW6114", basis: BASIS_AW, book: AW6114.book,
  areas: AREAS.map((a) => (a.key === "straw" ? { ...a, hint: "짚 배출 체인, 커터, 확산장치" } : a)), units: [...headOf(AW6114, AW7114), ...smallUnits(WHOLE_6114, WORDS_AW)],
  near: { ...COMBINE_WHOLE_NEAR, ...SPREADER_NEAR },
  others: smallOthers("314 321", "348 349 361", "350 351 352 353 354 K14 K19"), rest: "명판, 부대품",
  specs: [seven("AW7114", `${ONLY_7} ${headAlt(AW6114, AW7114)}`), { name: "6조", note: "6조(AW6114)에만 쓰는 도면이에요. 7조(AW7114)면 「7조」 표시가 붙은 도면을 보세요.", figs: split(`${ONLY_6} ${headAlt(AW7114, AW6114)}`) }],
};

/** AW573 (5조) · AW465 (4조) · AW473 (4조): 카운터케이스 대신 두 쪽짜리 탈곡입력케이스가 있고, 나머지 배치는 YH570 · YH470과 거의 같다. 커터 밑에는 AW6114처럼 확산장치가 있다 */
const WORDS_OLD: Record<string, Partial<Unit>> = {
  ...WORDS_SMALL, roof: { hint: "지붕과 앞의 검은 챙, 전조등 두 개, 속 천장" }, cabframe: { hint: "기둥과 문턱, 의자 뒤 칼럼" }, cabdoor: { hint: "문틀, 문유리, 잠금장치" }, cabtrim: { hint: "앞 아래 검은 커버, 시일, 스테레오, 뒤 칸막이" },
  mirror: { name: "후사경", hint: "양옆 거울" }, aircon: { hint: "지붕 속 에어컨, 덕트, 콤프레셔" }, steering: { hint: "칼럼, 핸들, 미션으로 내려가는 막대" }, seat: { hint: "의자와 받침" },
  levers: { hint: "주변속, 부변속, 탈곡 클러치, 짚 절환" }, floor: { hint: "바닥 고무판, 앞 덮개, 방진고무, 발판" }, engparts: { hint: "매니폴드, 터빈, 오일·냉각수, 분사펌프, 유압펌프, 시동모터, 발전기, ECU" },
  exhaust: { name: "머플러", hint: "엔진 옆 머플러와 관" }, airclean: { name: "에어클리너", hint: "에어클리너와 프리클리너" }, valve: { name: "유압밸브", hint: "여러 단으로 붙은 밸브, 탈곡클러치 실린더" }, hydpipe: { hint: "H.S.T. · 탈곡클러치 · 곡물탱크 쪽 호스" },
  missiongear: { hint: "입력축, 카운터축, 회전축, P.T.O.축, 유성기어, 스티어링브레이크" }, chassis: { hint: "기체 바닥 틀, 미션 취부" }, bodyframe: { name: "엔진실프레임", hint: "엔진을 둘러싼 틀, 미션 뒤 기둥" },
  counter: { name: "탈곡입력케이스", hint: "엔진 벨트를 받아 탈곡통과 1차 벨트로 보내는 케이스" }, threshdrive: { hint: "엔진에서 탈곡입력케이스로 가는 벨트와 클러치" }, sidebelts: { hint: "풍구, 1차·2차, 카운터, 스윙, 흡입 벨트" },
  feed: { name: "피드체인", hint: "피드체인, 짚 고정, 피드체인케이스, 탈곡 깊이조절" }, sieve: { hint: "요동선별 틀과 체, 축, 조작" }, fan: { hint: "풍구팬, 2차 팬" }, strawchain: { hint: "배출 체인, 이삭 끝, 잡이" }, strawtop: { hint: "뒤 위쪽 빨간 덮개" },
  strawdrive: { name: "짚 배출 구동", hint: "구동케이스와 벨트" }, cutter: { name: "커터 · 확산장치", hint: "칼날 축, 밑에서 짚을 펴 뿌리는 나사" }, tank: { hint: "탱크, 고정, 스윙플레이트" }, tankcover: { hint: "오른쪽 겉 커버" },
  augerpipe: { hint: "긴 오거와 끝 배출구" }, augerdrive: { hint: "입력케이스, 붓기 벨트, 클러치" }, harness: { name: "배선 · 등", hint: "배선하네스, 작업등 · 방향지시등, 경음기, 와이퍼" }, control: { hint: "섀시와 사이드칼럼의 컨트롤러" },
};
const oldWhole = (head: Machine, column: Readonly<Record<string, string>>, specs: typeof SPECS_573, more: Pick<Machine, "file" | "others">): Machine => ({
  ...smallWhole(head, column, WORDS_OLD, specs, more), basis: BASIS_OLD, near: { ...COMBINE_OLD_NEAR, ...SPREADER_NEAR }, rest: "명판, 부대품", book: { parts: { 엔진: "E", 커터: "K", "": "" }, also: { "AW465 / AW473 / AW573": "K" } },
  areas: AREAS.map((a) => (a.key === "straw" ? { ...a, hint: "짚 배출 체인, 커터, 확산장치" } : a.key === "counter" ? { ...a, name: "탈곡 입력 · 벨트", hint: "탈곡입력케이스, 탈곡 구동, 왼쪽 옆 벨트" } : a)),
});
export const AW573_ALL: Machine = oldWhole(AW573, WHOLE_573, SPECS_573, { file: MODEL_FILES.combine573, others: smallOthers("292", "356", "348 349 350 351 353 354 K16 K17", "") });
export const AW465_ALL: Machine = oldWhole(AW465, WHOLE_465, SPECS_573, { file: MODEL_FILES.combine465, others: smallOthers("292", "355", "345 346 347 351 352 354 K16 K17", "") });
export const AW473_ALL: Machine = oldWhole(AW473, WHOLE_473, SPECS_473, { file: MODEL_FILES.combine465, others: smallOthers("248 249", "296", "287 288 289 290 291 292 293 294 295 K16 K17", "") });
