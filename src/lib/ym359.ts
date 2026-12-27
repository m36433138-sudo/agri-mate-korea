import type { Area, Machine, Unit } from "./machine3d";
import { MODEL_FILES } from "./modelFiles";
import { YM359_NEAR } from "./ym359Near";

/**
 * 트랙터 YM359A 전체 3D의 부위표. 모형은 scripts/models/ym359.py, 쓰는 화면과 규칙은 machine3d.ts와 같다.
 * 등록된 책은 YM359 하나이고 본체(Fig.1~235)와 엔진(Fig.1~19)이 한 기종명으로 올라 있다: 엔진은 E를 앞에 붙인다 (figIn).
 * 모든 그림이 어느 한 묶음이나 others에 한 번씩 있다. 부품 이름과 「…에서 이어짐」 줄을 보고 자리를 정했다.
 * 앞 웨이트와 캐노피는 따로 다는 것(extra)이라 제 부위에서만 보인다.
 */
const AREAS: Area[] = [
  { key: "bonnet", name: "본네트", hint: "후드, 헤드램프, 옆 커버, 웨이트 브라켓", tag: "bonnet", dir: [-1, 0.55, 0.8] },
  { key: "engine", name: "엔진", hint: "블럭, 연료 분사, 시동모터, ECU, 엔진 커버", tag: "engblock", dir: [-0.55, 0.5, -1], around: ["hoodframe"] },
  { key: "cool", name: "냉각 · 흡기", hint: "라디에이터, 에어클리너, 연료쿨러", tag: "radiator", dir: [-0.9, 0.6, 0.9], around: ["engblock"] },
  { key: "exh", name: "배기 · 연료", hint: "DPF, 배기파이프, 연료탱크, 연료필터 · 펌프", tag: "fueltank", dir: [-0.6, 0.5, 1], around: ["engblock", "hoodframe"] },
  { key: "faxle", name: "앞차축 · 앞바퀴", hint: "차축 케이스, 조향 실린더, 기어케이스, 프로펠러축", tag: "fwheel", dir: [-1, 0.45, 0.9], around: ["hoodframe"], open: true },
  { key: "clutch", name: "클러치 · 하우징", hint: "플라이휠하우징, 클러치하우징, 클러치, 릴리스", tag: "chouse", dir: [-0.6, 0.45, 1], around: ["mcase"] },
  { key: "gear", name: "미션 · 속 축", hint: "미션케이스, 주축, 카운터축, 리버스, 초저속, 4WD", tag: "mcase", dir: [-0.6, 0.45, 1], around: ["chouse"], open: true },
  { key: "pto", name: "P.T.O.", hint: "P.T.O. 밸브와 클러치, 뒤로 나오는 축, 레버", tag: "ptoshaft", dir: [0.6, 0.45, 1], around: ["mcase", "rhousing"] },
  { key: "raxle", name: "뒤차축 · 뒷바퀴", hint: "하우징, 차동기어, 파이널기어, 브레이크, 타이어", tag: "rwheel", dir: [0.8, 0.45, 1], around: ["mcase"], open: true },
  { key: "lift", name: "유압 리프트", hint: "펌프, 실린더케이스, 컨트롤밸브, S.C.V., 필터", tag: "scv", dir: [0.9, 0.7, -0.8], around: ["mcase", "rhousing"] },
  { key: "hitch", name: "3점링크", hint: "톱링크, 로워링크, 리프트링크, 드로바", tag: "lowlink", dir: [1, 0.5, 0.8], around: ["mcase", "rhousing", "liftcase"] },
  { key: "ctrl", name: "핸들 · 레버", hint: "핸들, 페달, 주차, 변속 · 리버서 · 유압 레버", tag: "steer", dir: [-0.4, 0.7, 1], around: ["floor", "mcase"] },
  { key: "body", name: "운전석 · 휀더", hint: "의자, 계기판 커버, 휀더, 바닥, 발판, 안전 프레임", tag: "fender", dir: [-0.6, 0.55, 1], around: ["rwheel"] },
  { key: "elec", name: "전장", hint: "배터리, 배선, 스위치, 램프, 미터", tag: "lamp", dir: [-0.7, 0.5, 1], around: ["floor", "rops", "mcase"] },
  { key: "opt", name: "캐노피 · 웨이트", hint: "따로 다는 햇빛 가리개와 앞 웨이트(30kg)", tag: "canopy", dir: [-0.8, 0.45, 1], around: ["rops", "weight", "bonnet"], extra: true },
];

const split = (s: string) => s.trim().split(/\s+/).filter(Boolean);
/** 빈칸으로 나눈 그림마다 조각이 하나. +는 크기만 다른 도면이라 조각을 같이 쓴다 */
const u = (area: string, key: string, name: string, hint: string, figs: string, more: Partial<Unit> = {}): Unit => {
  const pieces = Object.fromEntries(split(figs).map((p) => { const own = p.split("+"); return [own[0], own]; }));
  return { key, area, name, hint, figs: split(figs).flatMap((p) => p.split("+")), pieces, ...more };
};
const COVER = { cover: true }, INSIDE = { inside: true };
const IN_CASE = { inside: true, within: "mcase" };

const UNITS: Unit[] = [
  u("bonnet", "bonnet", "본네트", "빨간 후드와 앞 그릴, 옆 구멍망", "181", COVER),
  u("bonnet", "rearhood", "뒷커버", "후드 뒤 검은 커버", "182", COVER),
  u("bonnet", "sidecover", "사이드커버", "엔진 옆 검은 커버(양쪽)", "183", COVER),
  u("bonnet", "headlamp", "헤드램프", "앞 양쪽 동그란 전조등 두 개씩", "168", COVER),
  u("bonnet", "hoodlock", "본네트 고정", "후드를 잠그는 고리와 와이어, 받침 로드", "213 214"),
  u("bonnet", "hoodframe", "앞 · 뒤 프레임", "배터리와 라디에이터를 받치는 앞 프레임, 후드 힌지와 가스댐퍼가 달린 뒤 프레임", "179 180"),
  u("bonnet", "weight", "웨이트 브라켓", "맨 앞 검은 상자 모양 받침", "19"),

  u("engine", "engblock", "엔진 몸체", "블럭, 기어케이스, 마운팅플랜지와 오일팬, 헤드커버, 드는 고리", "E1 E2 E3 E4 1"),
  u("engine", "enginner", "크랭크 · 캠축 · 밸런서", "크랭크축과 피스톤, 플라이휠, 캠축과 구동기어, 밸런서", "E9 E8 E10", { inside: true, within: "engblock" }),
  u("engine", "intake", "흡기 · 배기매니폴드", "오른쪽 흡기매니폴드와 EGR, 왼쪽 배기매니폴드", "E5 E6"),
  u("engine", "lube", "윤활 · 오일필터", "오일쿨러와 오일필터 브라켓", "E11"),
  u("engine", "water", "물펌프 · 팬", "냉각수 펌프, 서모스탯, V벨트와 팬", "E12"),
  u("engine", "fuelsys", "연료 펌프 · 분사밸브", "고압펌프, 커먼레일과 인젝터, 연료필터(엔진)와 호스", "E13 E14 E15"),
  u("engine", "starter", "시동모터 · 발전기", "시동모터, 발전기", "E16 E17"),
  u("engine", "ecu", "ECU · 엔진 전장", "엔진 컨트롤러(ECU), 엔진 배선", "E18 E19"),
  u("engine", "engcover", "엔진 커버", "라디에이터 둘레 바람막이 고무, 배선 · 셔터 스테이, 매니폴드 · 스타터 커버", "16 17", COVER),

  u("cool", "radiator", "라디에이터", "라디에이터, 물 호스, 보조탱크, 앞 스크린", "2"),
  u("cool", "aircleaner", "에어클리너", "공기 필터와 엘리먼트, 흡기 호스", "18"),
  u("cool", "fuelcooler", "연료쿨러", "라디에이터 앞 연료를 식히는 작은 쿨러", "13"),

  u("exh", "dpf", "DPF", "엔진 위 매연 거르는 통과 센서", "E7"),
  u("exh", "exhpipe", "배기파이프", "엔진 왼쪽으로 내려와 앞으로 빠지는 관", "5"),
  u("exh", "fueltank", "연료탱크", "왼쪽 발판 앞 검은 탱크, 캡, 받침 프레임과 커버", "6 9 7 15"),
  u("exh", "fuelpump", "연료필터 · 펌프", "오른쪽 물 분리 컵이 달린 필터와 피드펌프, 받침", "12 10"),
  u("exh", "fuelhose", "연료 호스", "탱크, 필터, 엔진을 잇는 호스와 잡아 주는 스테이", "14 8 11"),

  u("faxle", "fbracket", "앞차축 브라켓", "차축을 매다는 브라켓과 캡, 조향 실린더 가드", "20 21"),
  u("faxle", "fpivot", "앞차축 지지대", "앞뒤 지지대(전면서포트)와 부싱, 브리더", "23 22"),
  u("faxle", "faxle", "앞차축 케이스", "차동이 든 가운데 차축 케이스", "29"),
  u("faxle", "pst", "파워스티어링 실린더", "차축 앞 조향 실린더", "42"),
  u("faxle", "tierod", "타이로드", "실린더와 바퀴를 잇는 로드", "24"),
  u("faxle", "fdiff", "앞 차동 · 링기어", "링기어와 피니언, 차동기어", "25 26", { inside: true, within: "faxle" }),
  u("faxle", "fshaft", "프론트샤프트", "차동에서 바퀴로 가는 1축, 세로로 선 2축과 파이널 피니언", "28 31", INSIDE),
  u("faxle", "fcase", "프론트 기어케이스", "세로 기어케이스, 전면기어박스, 스핀들, 어져스트(꺾임 멈춤)", "30 37 33 32"),
  u("faxle", "fwheel", "앞바퀴", "타이어와 휠(9.5-16 또는 8-16), 허브볼트", "34+35 36"),
  u("faxle", "prop", "프로펠러축", "미션에서 앞차축으로 가는 축과 커버", "27"),

  u("clutch", "flyhouse", "플라이휠하우징", "엔진 뒤 하우징과 옆 커버, 캡", "47 48 46"),
  u("clutch", "chouse", "클러치하우징", "검은 앞 하우징, 앞커버, 플러그, 도킹볼트", "50 62 49 51"),
  u("clutch", "clutch", "클러치", "클러치 디스크와 커버(싱글)", "52", { inside: true, within: "flyhouse" }),
  u("clutch", "release", "클러치 릴리스", "릴리스 요크와 아암, 릴리스 베어링", "53 54", { inside: true, within: "chouse" }),
  u("clutch", "clutchlink", "클러치 링크", "페달에서 릴리스 아암으로 가는 로드", "55"),

  u("gear", "mcase", "미션케이스", "가운데 큰 케이스, 센터플레이트, 플러그", "56 57 59"),
  u("gear", "rcover", "뒷커버", "케이스 뒤 P.T.O. 커버와 오일 창", "58"),
  u("gear", "mainshaft", "주축 · 피구동축", "주변속 기어가 도는 위 주축과 아래 피구동축", "63 64", IN_CASE),
  u("gear", "counter", "카운터 · 감속축", "보조시프트 카운터축과 감속축", "65 66", IN_CASE),
  u("gear", "rev", "리버스축", "앞뒤로 바꾸는 싱크로 축", "67", IN_CASE),
  u("gear", "creep", "초저속기어", "초저속(크리프) 축과 기어", "68", IN_CASE),
  u("gear", "fwd", "4WD 드라이브", "앞바퀴로 힘을 보내는 축과 커플링", "91", IN_CASE),
  u("gear", "fork", "변속 포크", "주변속, 리버서, 보조, 초저속, 4WD를 미는 포크와 포크축", "84 85 86 89 92", IN_CASE),

  u("pto", "ptovalve", "P.T.O. 밸브", "클러치를 붙이는 밸브와 솔레노이드, 3-WAY 조인트", "60 61"),
  u("pto", "ptoclutch", "P.T.O. 클러치", "여러 장 겹친 유압 클러치", "69", IN_CASE),
  u("pto", "ptoshaft", "P.T.O. 축", "구동축과 뒤로 나오는 스플라인 축", "71 70", INSIDE),
  u("pto", "ptocover", "P.T.O. 커버", "축 끝 캡과 위 검은 가드", "77 78"),
  u("pto", "ptoshift", "P.T.O. 레버 · 변속", "변속 레버와 노브, 로드, 암, 케이스 속 포크, 레버서포트", "73 74 72 75 76 88"),

  u("raxle", "rhousing", "뒤차축 하우징", "양쪽 차축 하우징과 캡", "97 98"),
  u("raxle", "rdiff", "뒤 차동 · 링기어", "링기어, 차동기어, 차동캐리어", "94 95 96", IN_CASE),
  u("raxle", "rlock", "차동고정", "포크와 슬라이더, 차동고정 페달", "99 100", INSIDE),
  u("raxle", "final", "파이널기어 · 뒤차축", "파이널 피니언, 유성기어, 뒤차축", "102 101 103", { inside: true, within: "rhousing" }),
  u("raxle", "brake", "브레이크", "디스크와 스틸플레이트, 액츄에이터", "107", { inside: true, within: "rhousing" }),
  u("raxle", "brakelink", "브레이크 링크", "페달에서 가는 로드와 브레이크 암", "111 112"),
  u("raxle", "rwheel", "뒷바퀴", "타이어와 휠(13.6-26 또는 12.4-24), 허브볼트", "104+105 106"),

  u("lift", "hydpump", "유압펌프", "엔진 앞 오른쪽 2련 펌프(13/7)", "117"),
  u("lift", "hydpipe", "유압배관", "펌프에서 뒤로 가는 저압 · 고압 파이프", "149"),
  u("lift", "filter", "유압필터", "미션 오른쪽 필터와 스테이", "150 151"),
  u("lift", "liftcase", "유압실린더케이스", "미션 위 리프트 케이스, 피스톤, 리프트크랭크와 리프트아암, 에어브리더", "118 123 122 119 135"),
  u("lift", "cvalve", "컨트롤밸브", "작업기를 올리고 내리는 밸브, 릴리프 · 스톱(낙하속도) · 안전밸브", "124 125 126 127"),
  u("lift", "scv", "S.C.V. (외부유압)", "1차 · 2차 밸브와 플레이트, 브라켓, 볼트", "129 130 128 131 134"),
  u("lift", "scv3", "S.C.V. 3차", "세 번째 외부유압 밸브와 커플러", "231"),
  u("lift", "scvhose", "S.C.V. 호스 · 커플러", "커넥터와 호스, 뒤로 나온 커플러", "141 137 136"),
  u("lift", "scvlink", "S.C.V. 링크", "레버 와이어가 물리는 밸브 쪽 링크", "132 133"),
  u("lift", "hydlink", "유압컨트롤 링크", "포지션 · 드래프트 피드백 링크", "145 146"),

  u("hitch", "toplink", "톱링크", "톱링크와 턴버클, 힌지, 걸어 두는 스프링", "218 120 121 219"),
  u("hitch", "lowlink", "로워링크 · 스테빌라이져", "아래 링크와 끝 볼, 스테빌라이져, 액세서리", "222 234 223"),
  u("hitch", "liftlink", "리프트링크", "오른쪽(R) 길이 조절 링크, 왼쪽(L) 링크", "220 221"),
  u("hitch", "drawbar", "드로바", "견인 드로바 히치와 브래킷", "224 225"),

  u("ctrl", "steer", "핸들 · 칼럼", "핸들, 스티어링 칼럼과 축, 부츠", "41 39 40 38"),
  u("ctrl", "pstvalve", "파워스티어링 밸브", "칼럼 밑 조향 밸브, 파이프와 호스", "43 44 45"),
  u("ctrl", "accel", "악셀", "손 악셀레버와 센서, 발 악셀페달", "3 4"),
  u("ctrl", "pedal", "페달", "왼쪽 클러치, 오른쪽 좌우 브레이크 페달과 고무", "108 109"),
  u("ctrl", "parking", "주차브레이크", "레버와 노브, 브라켓, 와이어", "114 113 115 116"),
  u("ctrl", "shift", "변속 레버", "의자 왼쪽 주변속 · 보조시프트 레버와 노브", "83 79 87 80 82"),
  u("ctrl", "fwdlever", "4WD 레버", "의자 왼쪽 아래 빨간 노브 레버", "93 81"),
  u("ctrl", "creeplever", "크리프 레버", "초저속 레버", "90"),
  u("ctrl", "reverser", "리버서 레버", "핸들 왼쪽 앞뒤 전환 레버와 노브", "216 217"),
  u("ctrl", "hydlever", "포지션 · 드래프트 레버", "의자 오른쪽 유압 레버와 노브", "147 142 143 144 148"),
  u("ctrl", "scvlever", "S.C.V. 레버", "의자 오른쪽 뒤 외부유압 레버와 와이어, 가이드", "138 139 140"),

  u("body", "seat", "의자", "운전석과 서스펜션, 시트브라켓", "200 188"),
  u("body", "dash", "대시보드 · 칼럼커버", "계기판 둘레 커버와 옆 패널, 핸들 칼럼 커버", "184 185", COVER),
  u("body", "leverguide", "레버 가이드", "의자 양옆 회색 커버", "186 187", COVER),
  u("body", "fender", "휀더", "양쪽 빨간 휀더와 손잡이, 받침 프레임, 테두리 고무", "190 189 233", COVER),
  u("body", "case", "액세서리 케이스", "휀더 위 수납통", "203"),
  u("body", "floor", "바닥", "바닥판과 고무 매트", "192 191"),
  u("body", "step", "발판 · 플로어서포트", "왼쪽 발판, 바닥 받침과 방진고무", "193 194 195 196"),
  u("body", "mudguard", "더스트 · 머드가이드", "운전석 앞 투명 흙막이와 틀, 먼지막이 커버", "199 198 197"),
  u("body", "mirror", "리어뷰 미러", "왼쪽 · 오른쪽 거울과 대", "201 202"),
  u("body", "rops", "안전 프레임 (ROPS)", "접히는 윗틀과 아랫틀, 번호판 스테이", "227 226 212"),

  u("elec", "battery", "배터리", "라디에이터 앞 배터리, 클램프, 케이블과 스위치", "155 156 164"),
  u("elec", "harness", "와이어하네스", "스타터 · 엔진 · 바닥 배선과 배선 커버, 가드", "152 153 154 167 215 178"),
  u("elec", "switch", "스위치", "시동, 안전시동, 브레이크, 주차, 램프, P.T.O. · 비상등, 위치(인터로크), 부저스톱", "162 163 158 110 160 161 159 165 157 232"),
  u("elec", "lamp", "램프 · 반사경", "앞 · 뒤 콤비램프, 반사경, 경광등(비컨), 작업램프", "166 169 170 235"),
  u("elec", "meter", "미터", "계기판", "171"),
  u("elec", "horn", "혼 · 부저", "혼, 경고 부저 두 개", "172 173 174"),
  u("elec", "socket", "커플러(트레일러 · SA-R)", "뒤 트레일러 소켓, 진단 커넥터", "175 177"),
  u("elec", "relay", "릴레이", "대시보드 속 릴레이 묶음", "176"),

  u("opt", "canopy", "캐노피", "안전 프레임에 다는 햇빛 가리개", "230"),
  u("opt", "fweight", "프론트웨이트", "웨이트 브라켓에 거는 30kg 웨이트", "229"),
];

export const YM359: Machine = {
  id: "ym359", path: "/diagrams/ym359-3d", file: MODEL_FILES.ym359, model: "YM359", label: "YM359A", title: "트랙터", short: "트랙터 전체",
  book: { parts: { 엔진: "E", "": "" } }, dir: [-0.8, 0.42, 1], areas: AREAS, units: UNITS, around: ["hoodframe", "faxle", "rhousing"], near: YM359_NEAR,
  others: [{ name: "명판, 사용설명서", figs: split("204 205 206 207 208 209 210 211 228") }], rest: "명판, 사용설명서",
  basis: "부품책의 부품 이름과 새 YM359A의 실물 사진을",
};
