/**
 * 5조 · 4조 콤바인(YH5101 · YH570 · YH470)의 그림 번호표. 부위와 묶음은 6조와 같고(combine3d.ts · combineWhole3d.ts) 번호만 여기 적는다.
 * YH5101은 책 한 권(0CNP6-M07371), YH470과 YH570은 두 기종이 한 권(0CNP6-M03672)이다. 세 책의 부품번호를 YH6115 책과 그림마다 견주고, 책에 인쇄된 이름과
 * 수량 칸(어느 기종에 쓰는지)을 보고 옮긴 표라 번호만 보고 미루어 채우지 않는다. 커터는 세 기종이 같이 쓰는 책이다.
 */
type Column = Readonly<Record<string, string>>;

/** 예취부: 묶음 → 그 기종의 그림들. 날 도면이 하나뿐이라 좌우 날을 한 묶음(knifel)으로 둔다 */
export const HEAD_5101: Column = {
  topcover: "15 45", sidecover: "43", lamps: "44", sidebox: "16", divider: "50", rdivider: "51", sideguide: "52",
  pickl: "38", pickc: "39 40 41", pickr: "37", pickchain: "42", pickshaft: "33", pickcase: "34 35", pickspeed: "36", frame: "46", topframe: "53", knifel: "49", crankl: "47", crankr: "48",
  input: "17 28", icase: "19", tcase: "19 29", lcase: "22 31", rcase: "23 30", column: "24 32", leftlow: "25", lowdrive: "20", vertdrive: "26", rakedrive: "21", auxdrive: "18", belt: "164 165",
  starl: "55", starcl: "56", starcr: "57", starr: "54", framel: "59", framecl: "60", framecr: "61", framer: "58", lowr: "63", lowc: "65", lowl: "64", lowguide: "62",
  upr: "66 69", upc: "67 71 72", upl: "68 70", guider: "73", guidec: "74", guidel: "75", holdguide: "76", vert: "77 78 80", vertguide: "79", aux: "81", auxframe: "82", link: "83",
};
export const HEAD_570: Column = {
  topcover: "20 18 69", sidecover: "67", lamps: "68", sidebox: "21 19", divider: "77", rdivider: "79", sideguide: "81",
  pickl: "59", pickc: "61 63 64", pickr: "57", pickchain: "66", pickshaft: "51", pickcase: "52 53", pickspeed: "55", frame: "71", topframe: "83", knifel: "75", crankl: "72", crankr: "73",
  input: "32 43", icase: "34", tcase: "34 44", lcase: "37 46", rcase: "38 45", column: "39 47", leftlow: "40", lowdrive: "35", vertdrive: "41", rakedrive: "36", auxdrive: "33", belt: "209 210",
  starl: "85", starcl: "87", starcr: "88", starr: "84", framel: "92", framecl: "94", framecr: "95", framer: "90", lowr: "98", lowc: "101", lowl: "100", lowguide: "96",
  upr: "103 108", upc: "104 111 112", upl: "106 110", guider: "114", guidec: "116", guidel: "118", holdguide: "120", vert: "121 122 124", vertguide: "123", aux: "125", auxframe: "127", link: "128",
};
/** 4조에는 가운데 하부반송 · 상부반송 · 끌어모음 구동이 없다 */
export const HEAD_470: Column = {
  topcover: "16 14 69", sidecover: "67", lamps: "68", sidebox: "17 15", divider: "76", rdivider: "78", sideguide: "80",
  pickl: "58", pickc: "60 62", pickr: "56", pickchain: "65", pickshaft: "48", pickcase: "49 50", pickspeed: "54", frame: "70", topframe: "82", knifel: "74", crankl: "72", crankr: "73",
  input: "22 43", icase: "24", tcase: "24 44", lcase: "26 46", rcase: "27 45", column: "28 47", leftlow: "29", lowdrive: "25", vertdrive: "30", auxdrive: "23", belt: "209 210",
  starl: "85", starcl: "86", starr: "84", framel: "91", framecl: "93", framer: "89", lowr: "97", lowl: "99", lowguide: "96",
  upr: "102 107", upl: "105 109", guider: "113", guidec: "115", guidel: "117", holdguide: "119", vert: "121 122 124", vertguide: "123", aux: "125", auxframe: "126", link: "128",
};

/**
 * 전체: 묶음 → 조각마다의 그림. 조각은 combineWhole3d.ts의 YH6115 칸과 같은 차례이고, 「-」는 없는 조각, +는 한 조각을 같이 쓰는 사양 다른 도면이다.
 * 이 기종들에만 있는 조각은 「c88:88」처럼 조각 이름을 앞에 적는다 (c = YH5101 책의 번호).
 */
export const WHOLE_5101: Column = {
  roof: "245 246", cabframe: "247+315+316 342", cabglass: "249 250 251", cabdoor: "262 263 264 265", cabtrim: "252+317 253+318 254+326 255 278+321 280", mirror: "244+320 248", aircon: "256 257 258 259 260 261 266 -",
  steering: "200 198 199", sidecol: "201+311 202+312", frontcol: "203", levers: "205 206 207 208", brake: "204", seat: "223+314 224", floor: "217 218 219 220 221+313 222 225 226",
  engine: "1 2 3 E1 E2 E3 E4 E7 E9", engparts: "E5 E6 E8 E10 E11 E12 E13 E14 E15 E16 E17 E18 E19 E20", exhaust: "11 E21", airclean: "8 9+310 10", radiator: "12 13 14 -", enginecover: "243", fuel: "4 5 6+7",
  valve: "209+210", hydpipe: "211 212 213 214", headlift: "215 216",
  mission: "166+328 160+327 167 168+329 186+339 187+340", missiongear: "170 171 172 173 174+330 175+331 176+332 177+333 178+334 179+335 180+336 181+337 182", axle: "169 183", hst: "185+338", drivebelt: "161",
  crawler: "239", wheels: "237+341 233 234 235 238 236", trackframe: "232", swing: "240 241", chassis: "227 230 231 c229:229+319", bodyframe: "242",
  counter: "188 189 197 -", countergear: "190 191 192 193 194 195 196", threshdrive: "162 163", sidebelts: "- - 102 103 104 105 106 107",
  threshbody: "87 90 91 92 94 93 95 86 99 100 101 c88:88 c89:89", threshleft: "96 97 98", drum: "118 119 110 111 115", drumcover: "120+121 113 114", leftcover: "109 108", process: "122 123 124 125", feed: "147 148 149 150 151 85+27 84",
  sieve: "128 129 130 126 127 131", fan: "132 - - 133 c134:134", screw1: "135 136 137 138", screw2: "139 140 141 142 143 c144:144", suction: "145 146 116",
  strawchain: "152 153 154 159", strawtop: "157 158", strawdrive: "117 112 155 156", cutter: "K1 K3 K4 K5 K6 K13 309", cuttercover: "K2 K7 K8 K9 K10 K11 K12",
  tank: "294+324 296 297 301", tankcover: "295+325 300", lowauger: "284 285", upauger: "286 287 298", augerjoint: "288 289 290", augerpipe: "291 292 302 -", augerrest: "299", augerdrive: "281+323 282 283",
  battery: "268", harness: "269+343+344 270 271 272 274+273+345 276+347+348 346 c277:277", control: "293+350 279+349+322+351 c228:228", oiler: "303 304 305 352",
};
export const WHOLE_570: Column = {
  roof: "297 298", cabframe: "299+273+274 384", cabglass: "301 302 303", cabdoor: "314 315 316 317", cabtrim: "304+275 305+278 306 307 331+330 332", mirror: "296+295 300", aircon: "308 309 310 311 312 313 318 -",
  steering: "245+244 242 243", sidecol: "248+246 249+247", frontcol: "250", levers: "252 253 254 255", brake: "251", seat: "271 272", floor: "264+263 265 266 267 269+268 270 276 277",
  engine: "1 2 3 E1 E2 E3 E4 E8 E9", engparts: "E5 E6 - E10 - E11 E12 E13 E14 E15 E16 E17 - E18", exhaust: "10 E7", airclean: "7+6 9+8 -", radiator: "11 12 13 -", enginecover: "294", fuel: "4 5 -",
  valve: "256", hydpipe: "257 258 259 260", headlift: "261 262",
  mission: "212+370 205+369 211 213+371 230+381 231+382", missiongear: "215 216 217 218 219+372 220+373 221+374 222+375 223+376 224+377 225+378 226+379 227", axle: "214 228", hst: "229+380", drivebelt: "206",
  crawler: "290", wheels: "288+383 284 285 286 289 287", trackframe: "283", swing: "291 292", chassis: "279 281 282 c229:368", bodyframe: "293",
  counter: "232 233 241 -", countergear: "234 235 236 237 238 239 240", threshdrive: "207 208", sidebelts: "- - 147 148 149 150 151 152",
  threshbody: "132 135 136 137 139 138 140 131 144 145 146 c88:133 c89:134", threshleft: "141 142 143", drum: "163 164 155 156 160", drumcover: "165+166 158 159", leftcover: "154 153", process: "167 168 169 170", feed: "192 193 194 195 196 130+42 -",
  sieve: "173 174 175 171 172 176", fan: "177 - - 178 c134:179", screw1: "180 181 182 183", screw2: "184 185 186 187 188 c144:189", suction: "190 191 161",
  strawchain: "197 198 199 204", strawtop: "202 203", strawdrive: "162 157 200 201", cutter: "K1 K3 K4 K5 K6 K13 367", cuttercover: "K2 K7 K8 K9 K10 K11 K12",
  tank: "349+347 351 352 356", tankcover: "350+348 355", lowauger: "337 338", upauger: "339 340 353", augerjoint: "341 342 343", augerpipe: "344 345 357 -", augerrest: "354", augerdrive: "334+333 335 336",
  battery: "320", harness: "321+385+386 322 324 323 326+325+387 328+389+390 388 c277:329", control: "346+393 392+391 c228:280", oiler: "360 361 362 394",
};
/** YH470은 같은 책에서 탈곡깊이조절 구동과 주유장치만 다른 도면을 쓴다 */
export const WHOLE_470: Column = { ...WHOLE_570, feed: "192 193 194 195 196 129+31 -", oiler: "358 359 362 394" };

type Spec = { name: string; note: string; figs: string };
const ends = (own: string, other: string) => `명판의 기종명 끝이 ${own}인 기계에만 쓰는 도면이에요. 끝이 ${other}인 기계면 「${other}」 표시가 붙은 도면을 보세요.`;
const NO_CAB = { name: "캐빈 없음", note: "캐빈이 없는 기계에만 쓰는 도면이에요. 지붕과 문이 있는 기계면 표시가 없는 도면을 보세요." };
const KR = { name: "KR", note: ends("KR", "AKR") }, AKR = { name: "AKR", note: ends("AKR", "KR") };
/** 수량 칸을 보고 가린, 한 사양에만 쓰는 그림 */
export const SPECS_5101: Spec[] = [
  { ...NO_CAB, figs: "310 311 312 313 314 315 316 317 318 319 320 321 322 323 324 325 326" },
  { ...KR, figs: "160 166 168 174 175 176 177 178 179 180 181 185 186 187 237 269 273 276 279 293" },
  { ...AKR, figs: "327 328 329 330 331 332 333 334 335 336 337 338 339 340 341 343 344 345 346 347 348 349 350 351 353" },
];
export const SPECS_470: Spec[] = [
  { ...NO_CAB, figs: "14 15 18 19 244 246 247 263 268 273 274 275 278 295 330 333 347 348" },
  { ...KR, figs: "205 212 213 219 220 221 222 223 224 225 226 229 230 231 288 321 325 328 346" },
  { ...AKR, figs: "369 370 371 372 373 374 375 376 377 378 379 380 381 382 383 385 386 387 388 389 390 391 392 393 395 396" },
];

/** YH470 · YH570 책은 등록된 제목이 표지 번호나 붙여 쓴 이름이라, 책에 인쇄된 이름을 적는다. 번호가 둘이면 차례로 앞 뒤 */
const TITLES = `4 연료탱크 (1)|5 연료탱크 (2)|14 18 예취 (1)|15 19 예취 (2)|16 20 예취 (캐빈)(1)|17 21 예취 (캐빈)(2)|22-31 4조 드라이브케이스|32-42 5조 드라이브케이스|44 축케이스 (2차)|48-50 인기횡구동|51-53 인기횡구동|54 55 인기변속
56 57 픽업케이스 (오른쪽)|58 59 픽업케이스 (왼쪽)|60 61 62 63 인기케이스 (중-좌)|65 66 인기체인롤러|67 예취커버 (1)|68 예취커버 (2)|70 71 수확프레임|74 75 예취날|76 77 분초판|78 79 분초판 (우)|80 81 보조분초간|82 83 보조패널
89 90 끌어모음프레임 (우)|91 92 끌어모음프레임 (좌)|97 98 하단이송가이드 (오른쪽)|99 100 하단이송가이드 (왼쪽)|102 103 상단이송케이스 (오른쪽)|104 상반송케이스 (중)|105 106 상단이송케이스 (왼쪽)|107 108 상반송롤러 (우)|109 110 상반송롤러 (좌)
113 114 상단이송가이드 (오른쪽)|115 116 상반송가이드 (중)|117 118 상단이송가이드 (왼쪽)|119 120 상부잡이가이드|122 124 종반송가이드|126 127 보조반송프레임|129 130 탈곡깊이조절|132-134 하부바디프레임|135-136 상부본체|138-139 상단몸체 (후면)
141-142 탈곡실프레임 (좌)|145-146 공급판|147 벨트 (1차)|149 벨트 (2차)|151-152 커터벨트|155-156 탈곡통벨트|158-159 탈곡통커버 (앞)|165-166 탈곡실커버|173-175 스윙|178 팬 (2차)|180 컨베이어 (1차)|184 컨베이어 (2차)|185 수직컨베이어 (2차)
186 2번종반송케이스|187 처리드럼 (2차)|188-189 2번처리통케이스|195-196 연결반송|200-201 짚배출절환|205 369 미션커버|207-208 탈곡구동|212 370 미션케이스|213 371 센서|216 주행구동축 (1번)|217 회전구동축 (1번)|218 주행구동축 (2번)
219 372 주행구동축 (3번)|220 373 주행구동축 (4번)|221 374 P.T.O.축|222 375 회전구동축 (2번)|223 376 회전구동축 (3번)|224 377 회전구동축 (4번)|225 378 회전구동축 (5번)|226 379 유성기어|227 감속|229 380 H.S.T.|230 381 보조시프트|231 382 배관
232-240 카운터케이스|242-243 스티어링|246-247 사이드칼럼|248-249 사이드칼럼 (캐빈)|253-254 부변속|258 배관 (H.S.T.)|259-260 배관|263 단 (1)|264 단 (1)(캐빈)|265 단 (2)|273 바닥|280 컨트롤 (섀시)|288 383 스프로킷|291-292 스윙|305-306 캐빈시일
308-310 에어컨|311-312 에어컨취부|314-316 캐빈 (문)|321 385 배선 (주행)|325 387 배선 (바닥)|328 389 배선 (탈곡)|330 취부|341-343 오거연결케이스|346 393 컨트롤러|347-348 곡물탱크|349-350 곡물탱크 (캐빈)|351-352 탱크고정|353 오거제어 (회동)
357 오거 (무선)|358 360 주유장치 (1)|359 361 주유장치 (2)|362 주유장치 (탈곡)|363 364 부대품|365-366 명판 (안전)|386 배선하네스 (주행)(바닥)|391 컨트롤 (SA-R)|392 컨트롤 (SA-R)(캐빈)|394 부품류 (오일모터)|395 부품 (체인 4)|396 부품 (체인 5)`;
export const NAMES_470: Record<string, string> = Object.fromEntries(TITLES.split(/[|\n]/).flatMap((t): [string, string][] => {
  const [, nos, name] = /^([\d -]+?) (\S*[^\d\s-].*)$/.exec(t)!, run = /^(\d+)-(\d+)$/.exec(nos);
  if (!run) return nos.split(" ").map((n) => [n, name]);
  return Array.from({ length: Number(run[2]) - Number(run[1]) + 1 }, (_, i) => [String(Number(run[1]) + i), `${name} (${i + 1})`]);
}));
/** 제목에 다른 그림을 가리키는 각주의 번호(394)가 적힌 두 장: 그림 파일 → 책에 인쇄된 번호. 394 오일모터는 따로 있다 */
export const PAGES_470: Record<string, string> = { "yh470-570/parts-p417.jpg": "358", "yh470-570/parts-p420.jpg": "360" };
