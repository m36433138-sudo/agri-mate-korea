import type { Area, Machine, Unit } from "./machine3d";
import { MODEL_FILES } from "./modelFiles";
import { YH1150_NEAR } from "./yh1150Near";

/**
 * 보통형 콤바인 YH1150 전체 3D의 부위표. 모형은 scripts/models/yh1150.py, 쓰는 화면과 규칙은 machine3d.ts와 같다.
 * 본체 · 엔진 · 스프레더 세 권이 한 기종명으로 등록되어 있고 번호가 겹친다: 본체는 그대로, 엔진은 E, 스프레더는 S를 앞에 붙인다 (figIn).
 * 본체 책에서 등록된 것은 9, 12, 18–130, 152–168, 198, 203, 208, 224–244번뿐이다. 미션 · 크롤러 · 유압 · 전장 · 캐빈 유리는 도면이 없어 모양만 있다 (figs가 빈 묶음).
 */
const AREAS: Area[] = [
  { key: "reel", name: "릴", hint: "릴 거미, 타인, 릴 암, 릴 체인과 변속 벨트", tag: "reel", dir: [-0.75, 0.5, -1], around: ["headframe"] },
  { key: "header", name: "예취대 · 오거", hint: "예취날, 디바이더, 플랫폼 오거, 핑거, 구동축", tag: "headcover", dir: [-0.8, 0.6, -1], open: true },
  { key: "feeder", name: "피더하우스", hint: "피더 체인, 드럼, 좌우 기울기(U.F.O.)", tag: "feedhouse", dir: [-0.5, 0.45, -1], around: ["headframe", "lowerbody"] },
  { key: "cab", name: "캐빈 · 조작부", hint: "핸들, 레버, 사이드칼럼, 조작 로드, 문, 오디오", tag: "cabroof", dir: [-0.9, 0.5, -1], open: true },
  { key: "thresh", name: "탈곡통", hint: "로터, 콘케이브(그물망), 위 덮개, 베벨케이스와 벨트", tag: "drumcover", dir: [-0.6, 0.8, 1], around: ["lowerbody"], open: true },
  { key: "sort", name: "선별 · 풍구", hint: "요동선별, 스윙암, 풍구, 2번 팬, 프리팬", tag: "fan", dir: [-0.5, 0.9, 1], around: ["lowerbody"] },
  { key: "conv", name: "컨베이어 · 환원", hint: "1번 오거, 버킷 승강기, 2번 환원 오거", tag: "pipe2", dir: [-0.5, 0.5, 1], around: ["lowerbody"] },
  { key: "body", name: "본체 · 옆 벨트", hint: "왼쪽 벨트, 겉 커버, 상부 · 하부 본체", tag: "sidecover", dir: [-0.4, 0.35, 1], open: true },
  { key: "tank", name: "곡물탱크", hint: "탱크, 창과 센서, 고정 고리, 아래 덮개", tag: "tank", dir: [-0.6, 0.5, -1] },
  { key: "auger", name: "배출 오거", hint: "하부 오거, 종오거, 횡오거, 배출구, 오거 클러치", tag: "hauger", dir: [0.8, 0.6, -0.8], around: ["chassis"] },
  { key: "engine", name: "엔진", hint: "엔진, 터빈, ATD, 에어클리너, 라디에이터", tag: "enginecover", dir: [1, 0.45, 0.6], around: ["chassis"], open: true },
  { key: "spread", name: "초퍼 · 스프레더", hint: "짚 써는 날, 고정날, 확산커버, 구동 벨트", tag: "spreader", dir: [0.9, 0.4, -1] },
  { key: "track", name: "크롤러 · 미션", hint: "크롤러, 롤러, 차대, 미션 (등록된 도면 없음)", tag: "crawler", dir: [-0.8, 0.3, 1] },
];

const split = (s: string) => s.trim().split(/\s+/).filter(Boolean);
/** 그림 적는 법: 빈칸이 조각, +는 한 조각을 같이 쓰는 그림. 빈 것은 등록된 도면이 없는 묶음 */
const u = (area: string, key: string, name: string, hint: string, figs: string, more: Partial<Unit> = {}): Unit => {
  const rows = split(figs).map((g) => g.split("+"));
  return { key, area, name, hint, figs: rows.flat(), pieces: Object.fromEntries(rows.map((g) => [g[0], g])), ...more };
};
const COVER = { cover: true }, INSIDE = { inside: true };

const UNITS: Unit[] = [
  u("reel", "reel", "릴", "가운데 축, 디스크, 거미, 타인(러그바), 플레이트, 슬라이드", "21 22 23 24 25 26"),
  u("reel", "reelarm", "릴 암", "릴을 올리고 앞뒤로 미는 양옆 팔", "27 33"),
  u("reel", "reeldrive", "릴 구동 체인", "카운터축과 릴 체인, 텐션 (오른쪽 빨간 커버 속)", "28 29", INSIDE),
  u("reel", "reelshift", "릴 변속", "변속 풀리와 벨트, 변속 암, 변속 모터 (예취대 뒤, 피더 오른쪽)", "30 31 32", INSIDE),
  u("reel", "reelcover", "릴 커버", "오른쪽 빨간 커버, 예취대 뒤 변속 풀리 커버, 카운터 커버", "47 45 46", COVER),

  u("header", "headframe", "수확프레임", "예취대 틀, 옆판, 밑 슬레드", "34 35"),
  u("header", "floor", "바닥판", "오거 밑 판, 스트리퍼, 전방플레이트", "36 37"),
  u("header", "knife", "예취날", "수확에지(손가락)와 날", "41"),
  u("header", "knifedrive", "예취날 구동", "오른쪽 빨간 커버 속 벨트, 드라이브케이스와 암", "40 38 39", INSIDE),
  u("header", "divider", "디바이더", "왼쪽, 오른쪽, 옆 디바이더", "42 43 44"),
  u("header", "paug", "플랫폼 오거", "벼를 가운데로 모으는 오거, 핑거 구멍 커버", "52 53"),
  u("header", "finger", "끌어모음 핑거", "오거 속 핑거, 지지, 조절, 크롭가이드", "54 55 56 57"),
  u("header", "augdrive", "오거 구동 · 안전클러치", "오거 체인과 넘치면 헛도는 클러치", "50 51", INSIDE),
  u("header", "headshaft", "예취대 구동축", "예취대 뒤를 지나는 P.F. 구동축과 릴구동축, 피더와 잇는 도킹샤프트", "18 19 20"),
  u("header", "headpipe", "플랫폼 배관", "예취대로 가는 유압 호스", "72"),
  u("header", "headcover", "예취대 옆 커버", "왼쪽 · 오른쪽 빨간 커버", "48 49", COVER),

  u("feeder", "feedhouse", "피더하우스", "예취대와 본체를 잇는 통, 바닥과 위 판", "68 66"),
  u("feeder", "feedchain", "피더 체인 · 드럼", "컨베이어체인과 슬랫, 앞 드럼, 텐션 스프링", "65 64 67", { inside: true, within: "feedhouse" }),
  u("feeder", "feeddrive", "피더 구동", "뒤 구동축, 오른쪽 풀리와 체인, 텐션, 왼쪽 리버스 기어", "58 59 60 71", INSIDE),
  u("feeder", "feedcover", "피더 체인커버", "오른쪽 구동부 덮개", "63", COVER),
  u("feeder", "rolling", "회동(U.F.O.)", "예취대를 좌우로 기울이는 메탈, 롤러가이드, 프레임", "61 62 69 70"),

  u("cab", "cabroof", "캐빈 천장", "지붕, 안쪽 천장, 와이퍼 스위치, 실내등", "198", COVER),
  u("cab", "cabdoor", "캐빈 도어", "문유리, 시일, 가스스프링", "203", COVER),
  u("cab", "audio", "오디오", "라디오, 스피커, 안테나", "208", INSIDE),
  u("cab", "steering", "스티어링", "칼럼, 핸들, 조작부", "152 153+154 155+156+157", INSIDE),
  u("cab", "sidecol", "사이드칼럼", "의자 왼쪽 조작판과 스위치, C.S. 칼럼", "158 159 160", INSIDE),
  u("cab", "levers", "레버 · 브레이크", "브레이크, 주변속, 보조시프트", "161 162 163", INSIDE),
  u("cab", "rods", "조작 로드 · 클러치", "조작 로드, D.K. 클러치, 탈곡클러치 벨트와 모터", "164 165 166 167 168", INSIDE),
  u("cab", "seat", "의자", "운전석", "", INSIDE),
  u("cab", "cabfloor", "바닥 · 발판", "바닥판과 오른쪽 빨간 발판", ""),
  u("cab", "cabframe", "캐빈 몸체", "기둥과 의장", ""),
  u("cab", "cabglass", "캐빈 유리창", "앞 · 옆 · 뒤 유리", "", COVER),
  u("cab", "mirror", "후사경", "양옆 후사경", ""),

  u("thresh", "drum", "로터(탈곡통)", "앞 원뿔과 날개, 임펠러와 톱니, 앞뒤 베어링", "102 103 104", INSIDE),
  u("thresh", "concave", "콘케이브", "로터 밑 그물망(프레임스크린)", "105", INSIDE),
  u("thresh", "drumcover", "로터커버", "흰 덮개, 여는 장치, 안쪽 송진밸브(가이드)", "83 84 85", COVER),
  u("thresh", "drumdrive", "로터 구동", "베벨케이스, 축과 기어, 로터풀리와 벨트", "91 92 93 94 95", { inside: true, inner: ["92"] }),

  u("sort", "sieve", "스윙프레임(선별)", "요동판, 왕겨체, 스트로랙, 시일", "109 110 111 112", INSIDE),
  u("sort", "swing", "요동축 · 스윙암", "흔드는 축과 앞뒤 스윙암", "106 107 108", INSIDE),
  u("sort", "chaff", "왕겨조정 · 자동선별", "왕겨 레버와 와이어, 자동선별 모터", "113 114", INSIDE),
  u("sort", "fan", "풍구", "풍구풍통과 풍구팬", "115 116", INSIDE),
  u("sort", "fan2", "2번 팬 · 프리팬", "2차 팬과 풍통, 앞쪽 프리팬", "117 118 119", INSIDE),

  u("conv", "conv1", "1번 컨베이어", "나락을 오른쪽으로 보내는 오거", "120", INSIDE),
  u("conv", "bucket", "버킷 승강기", "나락을 탱크로 올리는 케이스와 버킷", "121 122", { inside: true, inner: ["122"] }),
  u("conv", "level", "레벨링", "탱크 위에서 나락을 고르게 뿌리는 디스크", "123 124", INSIDE),
  u("conv", "conv2", "2번 컨베이어", "덜 털린 이삭을 모으는 오거와 아래 기어케이스", "125 126", INSIDE),
  u("conv", "pipe2", "수직파이프(2번 환원)", "왼쪽에 비스듬히 선 빨간 관과 오거", "127"),
  u("conv", "top2", "상부구동(2번)", "환원 관 위 케이스, 축과 기어, 탈곡통으로 넣는 슈트", "128 129 130"),

  u("body", "belts", "왼쪽 벨트", "선별, 풍구, 2번 팬, 프리팬, 1차 · 2차 컨베이어 벨트", "96 97 98 99 100 101", INSIDE),
  u("body", "sidecover", "겉 커버", "왼쪽 빨간 측면커버, 방향지시등, 버킷 커버, 앞 · 뒷커버", "88 89 90 86 87", COVER),
  u("body", "lowerbody", "하부본체", "좌 · 우 · 앞 · 뒤 벽, 몸체바닥, 연결 틀", "73 74 75 76 77 78", INSIDE),
  u("body", "upperbody", "상부본체", "좌, 입구, 가운데 칸막이, 뒤", "79 80 81 82", INSIDE),
  u("body", "ladder", "사다리", "왼쪽 앞에서 올라가는 사다리", ""),

  u("tank", "tank", "곡물탱크", "탱크, 곡물센서와 받침, 위 커버, 창과 청소구", "236 237 238 239"),
  u("tank", "tanklock", "탱크 고정 · 회동", "잠그는 고리와 레버, 탱크가 열리는 돌쩌귀", "240 241"),
  u("tank", "tankcover", "커버곡물탱크", "탱크 아래 빨간 덮개", "244", COVER),

  u("auger", "lowauger", "하부 곡물 오거", "흔들판, 탱크 밑 오거, 종오거로 잇는 케이스", "226 227 228", INSIDE),
  u("auger", "vauger", "종오거", "위로 올리는 오거와 관", "229"),
  u("auger", "elbow", "오거연결케이스", "꺾이는 곳의 케이스, 축과 체인", "230 231"),
  u("auger", "hauger", "횡오거 · 배출구", "앞 관과 작업등, 뒤 관, 청소 덮개, 배출구", "232 233 234 235"),
  u("auger", "augerturn", "오거회동 · 오거받침", "오거를 돌리는 모터, 앞쪽 받침", "242 243"),
  u("auger", "augerclutch", "오거클러치", "배출 풀리와 텐션, 체인", "224 225", INSIDE),

  u("engine", "engine", "엔진", "블럭, 기어케이스, 오일섬프, 헤드, 캠축, 크랭크축", "E1 E2 E3 E4 E7 E9", { inside: true, inner: ["E7", "E9"] }),
  u("engine", "engparts", "엔진 부품", "매니폴드, 터빈, 윤활, 냉각수, 연료, 시동모터, 발전기, ECU · DCU, ATD", "E5 E6 E8 E10 E11 E12 E13 E14 E15 E16 E17 E18 E19 E20 E21", INSIDE),
  u("engine", "airclean", "에어클리너", "공기 필터와 호스, 위 프리클리너", "9", INSIDE),
  u("engine", "radiator", "라디에이터", "라디에이터와 팬 통", "12", INSIDE),
  u("engine", "mounts", "엔진 받침 · 출력 풀리", "방진고무와 벨트 풀리", "", INSIDE),
  u("engine", "enginecover", "엔진실 커버", "오른쪽 빨간 커버와 둥근 망", "", COVER),
  u("engine", "enginetop", "배기 보호망", "엔진 위 검은 망", "", COVER),

  u("spread", "spreader", "초퍼 · 스프레더", "프레임, 날 달린 주축, 고정날(초퍼), 확산 · 옆 · 위 커버", "S1 S4 S10 S5 S6 S7"),
  u("spread", "spreaddrive", "스프레더 구동", "텐셔너, 벨트와 풀리, 회전센서, 붙이는 틀", "S2 S3 S8 S9"),

  u("track", "crawler", "크롤러", "고무 크롤러", ""),
  u("track", "wheels", "스프로켓 · 롤러", "앞 스프로켓, 아이들러, 윗롤러 · 한쪽에 트랙롤러 6개, 이퀄라이저 1개 (사진에서 센 수)", ""),
  u("track", "trackframe", "트랙프레임", "롤러가 달린 틀", ""),
  u("track", "chassis", "차대", "기계 전체를 받치는 틀", ""),
  u("track", "mission", "미션 · H.S.T.", "변속기와 무단변속기", "", INSIDE),
];

export const YH1150: Machine = {
  id: "yh1150", path: "/diagrams/yh1150-3d", file: MODEL_FILES.yh1150, model: "YH1150", label: "YH1150",
  book: { parts: { 엔진: "E", 스프레더: "S", "": "" } },
  title: "보통형 콤바인 전체", short: "콤바인 전체", dir: [-1, 0.4, 0.95], areas: AREAS, around: ["chassis", "trackframe"], near: YH1150_NEAR, units: UNITS,
  others: [{ name: "스프레더 명판 · 부대품", figs: split("S11 S12 S13") }],
  rest: "명판, 부대품",
  specs: [{ name: "F430262 이전", note: "기대번호 F430262 이전 기계에만 쓰는 도면이에요. 기계 명판의 번호를 먼저 보세요.", figs: ["38", "39"] },
    { name: "F430195 이전", note: "기대번호 F430195 이전 기계에만 쓰는 도면이에요. F430196 뒤로는 부품이 달라요 (바뀐 도면은 아직 등록되지 않았어요).", figs: ["73", "74", "75", "76", "77", "78", "79", "80", "115", "117", "119"] }],
  unlisted: "이 자리의 부품책 쪽은 아직 등록되어 있지 않아요. 모양과 자리만 봐 주세요.",
};
