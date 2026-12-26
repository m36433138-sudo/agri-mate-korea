/**
 * 앞선 계열 5조 · 4조 콤바인의 그림 번호표: AW573(5조) · AW465(4조)는 한 책(본체 0CNP5-M34400), AW473(4조)은 따로 한 책(0CNP6-M00490)이고 커터 책은 셋이 같이 쓴다.
 * 부위와 묶음은 YH 계열과 같고(combine3d.ts · combineWhole3d.ts) 번호만 여기 적는다. AW465/573 책은 YH470/570 책과, AW473 책은 AW465/573 책과 그림마다 부품번호를 견주고
 * 그림을 나란히 보고 옮겼다. AW573과 AW465, 캐빈이 있고 없는 것은 수량 칸을 보고 갈랐다. 번호만 보고 미루어 채우지 않는다.
 */
type Column = Readonly<Record<string, string>>;
type Spec = { name: string; note: string; figs: string };

/** 예취부. 이 책들은 스타휠과 그 위의 끌어모음벨트 · 틀을, 투입케이스와 상부반송 구동을 한 도면에 그렸다. 둥근 옆 등, 오른쪽 분초판, 레이크인케이스는 도면이 없다 */
export const HEAD_573: Column = {
  topcover: "40 43", sidecover: "42", divider: "53", sideguide: "56", pickl: "31", pickc: "33", pickr: "32", pickchain: "34 35 37 38", pickshaft: "26", pickspeed: "29", frame: "46",
  topframe: "58", knifel: "51", crankl: "48", crankr: "50", input: "17", icase: "19", tcase: "19", lcase: "20", rcase: "22", column: "23", leftlow: "70", lowdrive: "71 72", belt: "189 306",
  starl: "65", starcl: "68", starcr: "67", starr: "63", lowr: "73", lowl: "75", lowc: "77", upr: "79 81 83", upc: "88 89 90", upl: "85 86", guider: "91", guidec: "93", guidel: "95",
  holdguide: "96", vert: "98 100 102 302", aux: "104 303", auxframe: "105",
};
/** AW465: 가운데 픽업케이스가 따로 없고(오른쪽 · 우-우 두 장), T자의 가로로 뻗은 관이 하단케이스(Fig.21) 하나로 되어 있다 */
export const HEAD_465: Column = {
  topcover: "39 44 45", sidecover: "41", divider: "54", sideguide: "55", pickl: "31", pickr: "30 32", pickchain: "35 36 37", pickshaft: "25", pickspeed: "27 28", frame: "47", topframe: "57",
  knifel: "52", crankl: "49", input: "16", icase: "18", tcase: "18", lcase: "21", column: "24", leftlow: "69", belt: "189 306", starl: "60 64", starcl: "61 66", starr: "59 62", lowr: "74",
  lowl: "76", upr: "78 80 82", upl: "84 87", guider: "92", guidel: "94", vert: "97 99 101 302", aux: "103 303", auxframe: "106 107",
};
export const HEAD_473: Column = {
  topcover: "27 29 30", sidecover: "28", divider: "34", sideguide: "35", pickl: "22", pickr: "21 23", pickchain: "24 25 26", pickshaft: "18", pickspeed: "19 20", frame: "31", topframe: "36",
  knifel: "33", crankl: "32", input: "14", icase: "15", tcase: "15", lcase: "16", column: "17", leftlow: "43", belt: "139 262", starl: "38 41", starcl: "39 42", starr: "37 40", lowr: "44",
  lowl: "45", upr: "46 47 48", upl: "49 50", guider: "51", guidel: "52", vert: "53 54 55 259", aux: "56 260", auxframe: "58 57",
};

/** 전체: YH6115 칸과 같은 차례 (「-」는 없는 조각, 「v210:210」처럼 이름을 앞에 적은 것은 이 기계들에만 있는 조각: v는 AW465/573 책, wK는 커터 책의 번호) */
export const WHOLE_573: Column = {
  roof: "261 262", cabframe: "263+237+238 -", cabglass: "264 265 266", cabdoor: "273 - 275 274", cabtrim: "267+239 268+242 - 269 309+310 -", mirror: "260+259 -",
  aircon: "270 - - 271 - 272 276 -", steering: "207 208 209 v210:210 v211:211", sidecol: "212 286+287", frontcol: "213", levers: "219 220 221 222 v214:214+215", brake: "218", seat: "234 -",
  floor: "230 233 - 231+232 235+236 - 240 241", engine: "1 2 3 E1 E2 E3 E4 E7 E9", engparts: "E5 E6 E8 E11 E12 E13 E14+E15 E16 E17 E18 E19 E20 - 277 vE10:E10", exhaust: "11 -",
  airclean: "8 9+10 -", radiator: "12+13 14+291 15 -", enginecover: "258", fuel: "5 6 -", valve: "226 v206:206", hydpipe: "224 225 223 -", headlift: "227 228",
  mission: "193 194 191 289 203 205", missiongear: "196 - 199 197 - - 198 200 - - - 201 - v192:192", axle: "195 202", hst: "204", drivebelt: "188", crawler: "252",
  wheels: "250 246 247 248 251 249", trackframe: "245", swing: "254 255+312", chassis: "243 - 244", bodyframe: "256+257 v216:216+217", counter: "141 - - -", threshdrive: "140 -",
  sidebelts: "126 - 127 128+129 130 131 132 -", threshbody: "110+111 114 - 115 118 117 - 112+113 122 124 -", threshleft: "119 - 120+121", drum: "148 149 135 136 142+145",
  drumcover: "150+151 138 139", leftcover: "133 134", process: "152+153 125 154 155", feed: "179 182 183 181 - 109+305 - v143:143+146+293", sieve: "160 161 162 156+157 158+159 164+165+307",
  fan: "166 - - 167", screw1: "168 169 170 171", screw2: "172 173 174 175 176", suction: "177 178 -", strawchain: "184 185+186 187 -", strawtop: "116 -", strawdrive: "144+147 137 - -",
  cutter: "K1 K3 K4 - - K15 - wK15:K5 wK16:K6 wK17:K7", cuttercover: "K2 K9 K10 K11 K12 K13 K14 wK18:K8", tank: "331 334 - 339", tankcover: "- 337", lowauger: "321 322",
  upauger: "323 326 335+308", augerjoint: "- 328 327", augerpipe: "329 330 - -", augerrest: "336", augerdrive: "313+314 317+190 319+311", battery: "294+295",
  harness: "299+300 288 301 - 280 - - v282:282+284 v283:283 v296:296", control: "278+279 -", oiler: "343 344 - 290",
};
export const WHOLE_465: Column = {
  ...WHOLE_573, floor: "229 233 - 231+232 235+236 - 240 241", airclean: "7 9+10 -", fuel: "4 6 -", crawler: "253", threshbody: "110+111 114 - 115 118 117 - 112+113 122 123 -",
  feed: "179 182 183 180 - 108+304 - v143:143+146+293", sieve: "160 161 162 156+157 158+159 163+165", tank: "332 333 - 340", tankcover: "- 338", lowauger: "320 322", upauger: "324 325 335+308",
  augerdrive: "315+316 318+190 319+311", harness: "297+298 288 301 - 280 - - v282:281+285 v283:283 v296:296", oiler: "341 342 - 290",
};
/** AW473은 오거 연결케이스와 주유장치가 한 장씩이라 같은 번호가 두 조각에 적힌다 */
export const WHOLE_473: Column = {
  roof: "216 217", cabframe: "218+191+192 -", cabglass: "219 220 221", cabdoor: "228 - 230 229", cabtrim: "222+193 223+196 - 224 265+266 -", mirror: "215+214 -",
  aircon: "225 - - 226 - 227 231 -", steering: "157 158 159 v210:160 v211:161", sidecol: "162 242+243", frontcol: "163", levers: "169 170 171+172 173 v214:164+165", brake: "168", seat: "188 -",
  floor: "180+181+182 187 - 183+184+185+186 189+190 - 194 195", engine: "1 2 3 E1 E2 E3 E4 E7 E9", engparts: "E5 E6 E8 E11 E12 E13 E14+E15 E16 E17 E18 E19 E20 - 232 vE10:E10", exhaust: "9 -",
  airclean: "6 7+8 -", radiator: "10+11 12+247 13 -", enginecover: "213", fuel: "4 5 -", valve: "177 v206:156", hydpipe: "175 176 174 -", headlift: "178 179",
  mission: "143 144 141 245 153 155", missiongear: "146 - 149 147 - - 148 150 - - - 151 - v192:142+297", axle: "145 152", hst: "154", drivebelt: "138", crawler: "206",
  wheels: "204 200 201 202 205 203", trackframe: "199", swing: "207 208+268", chassis: "197 - 198", bodyframe: "209+210+211+212 v216:166+167", counter: "90 - - -", threshdrive: "89 -",
  sidebelts: "75 - 76 77+78 79 80 81 -", threshbody: "60+61 64 - 65 68 67 - 62+63 72 73 -", threshleft: "69 - 70+71", drum: "97 98 84 85 91+95", drumcover: "99+100 87 88", leftcover: "82 83",
  process: "101+102 74 103 104", feed: "130 132 133 131 - 59+261 - v143:92+93+250", sieve: "109 110 111 105+106 107+108 113+114+115+112+263", fan: "116 - - 117", screw1: "118 119+120 121 122",
  screw2: "123 124 125 126 127", suction: "128 129 -", strawchain: "134 135+136 137 -", strawtop: "66 -", strawdrive: "94+96 86 - -", cutter: "K1 K3 K4 - - K15 - wK15:K5 wK16:K6 wK17:K7",
  cuttercover: "K2 K9 K10 K11 K12 K13 K14 wK18:K8", tank: "280 281 - 285", tankcover: "- 284", lowauger: "273 274", upauger: "275 276 282+264", augerjoint: "- 277 277",
  augerpipe: "278 279 - -", augerrest: "283", augerdrive: "269+270 271+140 272+267", battery: "251+252", harness: "255+256+257+258 244 254 - 237 - - v282:238+240+241 v283:239 v296:253",
  control: "235+233+234+236 -", oiler: "286 286 - 246",
};

const NO_CAB = { name: "캐빈 없음", note: "캐빈이 없는 기계에만 쓰는 도면이에요. 지붕과 문이 있는 기계면 「캐빈」 표시가 붙은 도면을 보세요." };
const CAB = { name: "캐빈", note: "캐빈이 있는 기계에만 쓰는 도면이에요. 캐빈이 없는 기계면 「캐빈 없음」 표시가 붙은 도면을 보세요." };
/** 수량 칸을 보고 가린, 한 사양에만 쓰는 그림 */
export const SPECS_573: Spec[] = [
  { ...NO_CAB, figs: "9 12 27 44 107 214 216 231 235 237 238 239 242 256 259 283 309 313 315" },
  { ...CAB, figs: "10 13 28 45 106 215 217 232 236 257 260 261 262 263 264 265 266 267 268 269 270 271 272 273 274 275 276 280 295 301 310 314 316" },
];
export const SPECS_473: Spec[] = [
  { ...NO_CAB, figs: "7 10 19 29 57 113 164 166 181 183 184 189 191 192 193 196 209 210 214 233 239 257 265 269" },
  { ...CAB, figs: "8 11 20 30 58 114 165 167 180 185 186 190 211 212 215 216 217 218 219 220 221 222 223 224 225 226 227 228 229 230 231 234 237 252 254 258 266 270" },
];
