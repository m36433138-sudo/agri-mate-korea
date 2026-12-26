/**
 * AW 계열 콤바인의 그림 번호표. 부위와 묶음은 YH 계열과 같고(combine3d.ts · combineWhole3d.ts) 번호만 여기 적는다.
 * AW6114(6조) · AW7114(7조)는 한 책(본체 0CNP5-M77403, 엔진 0CNP5-M52800, 커터 0CNP5-M78100)이다. YH6115 책과 그림마다 부품번호를 견주고 그림을 나란히 보고 옮겼고,
 * 6조와 7조는 수량 칸(A = AW6114, B = AW7114)을 보고 갈랐다. 번호만 보고 미루어 채우지 않는다.
 */
type Column = Readonly<Record<string, string>>;

/** 예취부: 묶음 → [6조 그림, 7조에만 쓰는 그림]. 둥근 옆 등과 아래 옆 커버, 레이크인케이스, 연결반송 가이드는 이 책에 없다 */
export const HEAD_6114: Readonly<Record<string, [string, string?]>> = {
  topcover: ["49 52 355", "50 53 357"], sidecover: ["51 356", "358"], divider: ["62", "63"], rdivider: ["64"], sideguide: ["65"],
  pickl: ["45"], pickc: ["46", "47"], pickr: ["44"], pickchain: ["48"], pickshaft: ["36", "39"], pickcase: ["37 38", "40 41"], pickspeed: ["42", "43"],
  frame: ["54", "55"], topframe: ["66", "67"], knifel: ["58", "60"], knifer: ["59", "61"], crankl: ["56"], crankr: ["57"],
  input: ["13 34", "23"], icase: ["14", "24"], tcase: ["14 35", "24"], lcase: ["15", "25"], rcase: ["19", "29"], column: ["20", "30"], leftlow: ["21", "31"],
  lowdrive: ["17", "27 32"], vertdrive: ["22", "33"], rakedrive: ["18", "28"], auxdrive: ["16", "26"], belt: ["204 205"],
  starl: ["69"], starcl: ["70", "71"], starcr: ["72", "73 74"], starr: ["68"], framel: ["77", "78"], framecl: ["79", "80"], framecr: ["81", "82 83"], framer: ["75", "76"],
  lowr: ["85", "86"], lowc: ["89", "90"], lowl: ["87", "88"], lowguide: ["84"],
  upr: ["91 97", "92 94 98 99"], upc: ["93 102 105", "106 108 103 107 104"], upl: ["95 100", "96 101"],
  guider: ["109", "110 111"], guidec: ["112", "113"], guidel: ["114", "115"], holdguide: ["116 365", "117"],
  vert: ["118 119 121"], vertguide: ["120"], aux: ["122"], auxframe: ["123", "124"],
};
/** alt가 있는 묶음에서 6조와 7조가 같이 쓰는 그림 */
export const BOTH_6114 = "51 46 34 35";

/** 전체: YH6115 칸과 같은 차례 (「-」는 없는 조각, 「wK16:K16」처럼 이름을 앞에 적은 것은 이 기계에만 있는 조각) */
export const WHOLE_6114: Column = {
  roof: "293 294", cabframe: "295 -", cabglass: "297 298 299", cabdoor: "309 310 311 312", cabtrim: "300 301 302 303+363 323 -", mirror: "292+360 296", aircon: "304 305 306 307 - 308 313 -",
  steering: "237 238+240 239+241", sidecol: "242+244 243+245", frontcol: "246", levers: "248 249 250 251", brake: "247", seat: "268 269", floor: "262 263 264 265 266 267 270 271",
  engine: "1 2 3 E1 E2 E3 E4 E7 E9", engparts: "E5 E6 E8 E10 E11 E12 E13 E14 E15 E16 E17 E18 E19 -", exhaust: "9 -", airclean: "6 7 8", radiator: "10+364 11 12 -", enginecover: "291", fuel: "4 5 -",
  valve: "252+253", hydpipe: "254 255 256+258 257+259", headlift: "260 261",
  mission: "207 200 206 208 225 226", missiongear: "210 211 212 213 214 215 216 217 218 219 220 221 222", axle: "209 223", hst: "224", drivebelt: "201",
  crawler: "285", wheels: "283 279 280 281 284 282", trackframe: "277+278", swing: "286+288 287+289+366", chassis: "273+272 275 276", bodyframe: "290",
  counter: "228 227 236 -", countergear: "229 230 231 232 233 234 235", threshdrive: "202 203", sidebelts: "140 141 142 143 144 145 146 147",
  threshbody: "127 128 129 130 131 132 133 126 137 138 139", threshleft: "134 135 136", drum: "159 160 151 152 156", drumcover: "161 154 155", leftcover: "149+150 148",
  process: "162 163 164 165", feed: "187 188 189 190 191 125 -", sieve: "168 169 170 166 167 171", fan: "173 174 172 175", screw1: "176 177 178 179", screw2: "180 181 182 183 184", suction: "185 186 157",
  strawchain: "192 193 194 199", strawtop: "197+362 198", strawdrive: "158 153 195 196", cutter: "K1 K3 K4 K5 K6 K13 - wK15:K15 wK16:K16 wK17:K17", cuttercover: "K2 K7 K8 K9 K10 K11 K12 wK18:K18",
  tank: "336 - 338 342", tankcover: "337 341", lowauger: "327 328", upauger: "329 330 339", augerjoint: "331 332 333", augerpipe: "334 335+359 - -", augerrest: "340", augerdrive: "324 325 326",
  battery: "315", harness: "317+318 - 319 320 316 322 -", control: "274 -", oiler: "343+345 344+346 347 -",
};
/** 예취부 밖에서 한쪽에만 쓰는 그림. 7조는 앞뒤 기울기까지 맞추는 피칭 사양이라 스티어링 · 배관 · 스윙 도면이 따로다 */
export const ONLY_6 = "149 238 239 242 243 252 256 257 273 277 286 287 317 343 344 348", ONLY_7 = "150 240 241 244 245 253 258 259 272 278 288 289 318 345 346 349";
