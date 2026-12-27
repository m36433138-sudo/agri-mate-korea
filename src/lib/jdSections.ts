import type { Diagram } from "@/hooks/useDiagrams";
import { JD_PAGES } from "./jdPages";

/**
 * 존디어 트랙터 부품책을 부위로 찾기: 부위(엔진, 미션, 뒤차축 …) → 묶음(디퍼렌셜, 브레이크 …) → 도면.
 * 한 권에 도면이 1,400~1,900장이고 제목이 영어라 목록만으로는 찾기 어렵다. 책이 부위 차례로 되어 있으므로 도면의 쪽으로 자리를 안다 (jdPages.ts).
 * 묶음 이름은 3D 모형(jd6m)의 조각 이름과 같다.
 */
export type JdSection = { key: string; code: string; name: string; hint: string };
export type JdGroup = { key: string; section: string; name: string; hint: string };

export const JD_SECTIONS: JdSection[] = [
  { key: "e", code: "E", name: "엔진", hint: "블럭, 실린더헤드, 윤활, 연료 분사, 터보" },
  { key: "ea", code: "EA", name: "냉각 · 연료 · 흡배기", hint: "라디에이터, 연료탱크, 에어클리너, 배기" },
  { key: "el", code: "EL", name: "전장 · 배선", hint: "배터리, 라이트, 배선, 컨트롤러, GPS" },
  { key: "dt", code: "DT", name: "미션", hint: "클러치, 기어, 레인지, 앞바퀴 구동" },
  { key: "ra", code: "RA", name: "뒤차축 · 브레이크", hint: "디퍼렌셜, 뒤차축, 브레이크" },
  { key: "fa", code: "FA", name: "앞차축 · 조향", hint: "앞차축, 구동축, 핸들, 서스펜션" },
  { key: "hy", code: "HY", name: "유압", hint: "유압펌프, SCV(뒤 유압밸브)" },
  { key: "ri", code: "RI", name: "뒤작업기", hint: "3점 링크, 리프트, P.T.O., 견인고리" },
  { key: "fi", code: "FI", name: "앞작업기", hint: "앞 3점링크, 앞 P.T.O., 로더 유압" },
  { key: "ch", code: "CH", name: "차체 · 바퀴", hint: "본네트, 프레임, 바퀴, 웨이트, 휀더" },
  { key: "cb", code: "CB", name: "캐빈", hint: "유리, 문, 좌석, 에어컨, 거울" },
  { key: "os", code: "OS", name: "운전 조작", hint: "계기판, 페달, 변속 레버, 작업기 레버" },
  { key: "ov", code: "OV", name: "필터 · 차례", hint: "필터만 모은 쪽, 책 차례" },
];

const G = (text: string): JdGroup[] => text.trim().split("\n").map((l) => { const [key, name, hint] = l.split("|").map((x) => x.trim()); return { key, section: key.split("-")[0], name, hint }; });
export const JD_GROUPS: JdGroup[] = G(`
  e-block | 블럭 · 크랭크 · 피스톤 | 실린더블럭, 크랭크축, 커넥팅로드, 밸런서
  e-head | 실린더헤드 · 밸브 | 헤드, 헤드커버, 로커암, 밸브
  e-gear | 기어케이스 · 플라이휠 | 타이밍기어 커버, 앞판, 아이들기어, 플라이휠
  e-oil | 윤활 | 오일팬, 오일펌프, 오일쿨러, 오일필터, 게이지
  e-water | 물펌프 · 팬 | 물펌프, 써모스탯, 팬벨트, 텐셔너
  e-fuel | 연료 분사 | 분사펌프, 노즐, 연료필터, 연료관
  e-air | 흡배기 · 터보 | 흡기, 배기 매니폴드, 터보, EGR, 매연필터
  e-elec | 시동 · 센서 · 배선 | 시동모터, 발전기, 예열, 센서, 엔진 배선
  e-kit | 수리 키트 · 교환 엔진 | 가스켓 세트, 오버홀 키트, 엔진 전체
  ea-cool | 라디에이터 · 냉각 | 라디에이터, 물호스, 팬 덮개, 쿨러
  ea-air | 에어클리너 · 흡기 | 에어클리너, 흡기관, 배기관(옛 책)
  ea-exh | 배기 · 요소수 | 머플러, 매연 후처리, 요소수 탱크
  ea-fuel | 연료탱크 · 필터 | 연료탱크, 연료관, 앞 필터
  ea-cold | 겨울 시동 · 예열 | 냉각수 히터, 예열 장치
  ea-ac | 에어컨 콤프레서 | 콤프레서, 브래킷, 콘덴서
  ea-throttle | 액셀 | 액셀 레버, 케이블
  el-batt | 배터리 · 발전기 | 배터리, 발전기, 시동 배선
  el-lamp | 라이트 | 전조등, 작업등, 방향지시등, 경광등
  el-wire | 배선 | 배선 다발, 퓨즈, 릴레이, 소켓
  el-ecu | 컨트롤러 | 컨트롤러(ECU), 센서
  el-gps | GPS · 모니터 | 수신기, 화면, 자동조향
  dt-gear | 클러치 · 기어 | 클러치, 기어, 축, 케이스
  dt-pq | 파워쿼드 (PowrQuad) | 파워쿼드 미션
  dt-ivt | 무단변속 (AutoPowr) | 무단변속 미션
  dt-range | 레인지 | 레인지 기어, 뒤 케이스
  dt-mfwd | 앞바퀴 구동 클러치 | 앞바퀴 구동축 클러치와 기어
  dt-opt | 크리퍼 · 선택 장치 | 크리퍼, 후진기
  dt-oil | 미션 오일관 | 오일관, 필터, 스트레이너
  dt-wire | 미션 배선 | 밸브 배선, 센서
  ra-axle | 뒤차축 | 차축 케이스, 최종 감속
  ra-diff | 디퍼렌셜 | 피니언, 링기어, 디퍼록
  ra-brake | 브레이크 | 브레이크 디스크, 밸브, 관
  ra-hand | 핸드브레이크 | 주차 브레이크 레버, 케이블
  fa-axle | 앞차축 | 차축 케이스, 킹핀, 감속기, 디퍼렌셜
  fa-shaft | 앞 구동축 | 구동축, 조인트, 덮개
  fa-steer | 핸들 · 조향 | 핸들, 조향 밸브, 실린더, 관
  fa-tls | 앞 서스펜션 (TLS) | 실린더, 축압기, 밸브
  hy-pump | 유압펌프 · 관 | 펌프, 필터, 탱크, 유압관
  hy-scv | 뒤 유압밸브 (SCV) | SCV, 커플러
  hy-mid | 가운데 유압밸브 | 가운데 SCV, 앞으로 가는 관
  ri-lift | 리프트 | 리프트 실린더, 리프트암, 밸브, 센서
  ri-link | 3점 링크 | 하부링크, 톱링크, 체크체인
  ri-pto | 뒤 P.T.O. | P.T.O. 클러치, 축, 덮개
  ri-bar | 드로바 | 드로바와 지지대
  ri-hitch | 견인고리 | 견인고리, 픽업 히치
  ri-tbr | 트레일러 브레이크 | 유압·공기 브레이크, 콤프레서
  fi-hitch | 앞 3점링크 | 앞 링크, 실린더, 밸브
  fi-pto | 앞 P.T.O. | 클러치, 축, 덮개
  fi-load | 로더 유압 | 로더용 관, 커플러, 조이스틱
  ch-hood | 본네트 | 본네트, 그릴, 옆판
  ch-frame | 프레임 | 앞 받침, 옆 프레임, 앞 웨이트
  ch-fwheel | 앞바퀴 | 앞 휠, 타이어
  ch-rwheel | 뒷바퀴 | 뒤 휠, 타이어
  ch-ww | 웨이트 | 바퀴 웨이트
  ch-ffen | 휀더 | 앞 휀더, 뒤 휀더(옛 책)
  ch-tool | 공구함 · 번호판 | 공구함, 번호판, 도구
  cb-frame | 캐빈 틀 · 발판 | 틀, 바닥, 발판, 받침 고무
  cb-glass | 유리 · 문 | 앞유리, 문, 뒤창
  cb-roof | 지붕 | 지붕, 지붕 창
  cb-seat | 좌석 | 운전석, 보조석, 안전띠
  cb-trim | 내장 | 천장, 바닥 매트, 커버
  cb-ac | 에어컨 · 히터 | 송풍기, 에바, 히터, 필터
  cb-mirror | 거울 · 라디오 | 거울, 라디오, 햇빛 가리개
  cb-wash | 와이퍼 · 워셔 | 와이퍼, 워셔 통
  cb-rops | 안전 프레임 | 캐빈 없는 기계의 안전 프레임
  cb-decal | 데칼 · 도료 | 데칼, 안전 표시, 도료
  os-cons | 계기판 · 콘솔 | 계기판, 스위치, 콘솔
  os-hyd | 리프트 · 유압 레버 | 리프트 레버, SCV 레버
  os-pedal | 페달 | 클러치, 브레이크, 액셀 페달
  os-shift | 변속 레버 | 변속 레버, 케이블
  ov | 필터 일람 | 필터만 모아 놓은 쪽
  ov-index | 차례 · 찾아보기 | 책 차례, 번호 찾아보기
`);
const GROUP = new Map(JD_GROUPS.map((g) => [g.key, g]));
export const groupOfKey = (key: string | null | undefined) => (key ? GROUP.get(key) ?? null : null);
export const sectionOfKey = (key: string | null | undefined) => { const s = key?.split("-")[0]; return JD_SECTIONS.find((x) => x.key === s) ?? null; };

/** 엔진 옵션 번호의 앞 두 자리 (「5110 Cylinder Head」의 51): 존디어 엔진은 어느 책에서나 이 번호로 부위를 나눈다 */
const CODES: Record<string, string> = {
  "e-block": "13 45 46 47 48 68", "e-head": "11 49 51", "e-gear": "14 15 36 44 52 95 98", "e-oil": "12 19 29 40 50 59 88",
  "e-water": "20 21 22 23 24 25 26 39 57 86 87", "e-fuel": "16 35 37 63 81", "e-air": "17 28 54 61 64 65 73 89", "e-elec": "30 31 43 62 66 67 74 76 84", "e-kit": "56 97 99",
};
const BY_CODE = new Map(Object.entries(CODES).flatMap(([g, c]) => c.split(" ").map((x) => [x, g] as const)));
/** 번호 없이 이름만 있는 책: 앞의 것부터 맞춰 본다 (영어, 독일어) */
const BY_NAME: [string, RegExp][] = [
  ["e-kit", /overhaul|engine gasket|^gasket kit|short block|replacement engine|liquid gasket|paint|removal gasket/i],
  ["e-elec", /sensor|switch|wiring|harness|starting|starter|alternator|tachometer|glow plug|air heater/i],
  ["e-air", /turbo|exhaust|intake manifold|air intake|intercooler|recirculation|air inlet/i],
  ["e-fuel", /fuel|injection|injector|nozzle|water separator|filters/i],
  ["e-water", /water pump|water pum\b|thermostat|fan\b|belt tensioner|coolant|ventilator system/i],
  ["e-oil", /oil (pan|pump|cooler|filter|filler|dipstick)|dipstick|breather|ventilation|ventilating|control valve/i],
  ["e-head", /cylinder head|head bolts|rocker|valve/i],
  ["e-gear", /flywheel|front plate|idler? gear|timing gear|intermediate housing|front brackets|lift strap|rear oil seal|drive pulley/i],
  ["e-block", /cylinder block|crankshaft|piston|connecting rod|camshaft|balancer|bearing|thrust|damp/i],
];
const plain = (title: string) => title.replace(/^p\.\S+\s*/, "").replace(/\s*\([^()]*\)\s*$/, "");
/** 엔진 도면을 제목으로 더 나눈다. 모르면 수리 키트 칸으로 */
export function engineGroup(title: string): string {
  const t = plain(title), code = /^(\d\d)[0-9A-Z]{1,2}\b/.exec(t)?.[1];
  return (code && BY_CODE.get(code)) || BY_NAME.find(([, re]) => re.test(t))?.[0] || "e-kit";
}

type Sheet = Pick<Diagram, "title" | "image_path" | "model_name" | "catalog_edition">;
const books = new Map<string, { page: number; group: string }[]>();
/** 책 번호 (PC4687). 존디어 책이 아니거나 아직 나누지 않은 책이면 빈 글자 */
export const jdBookNo = (d: Sheet) => {
  const no = (d.catalog_edition ?? "").trim().split(" ")[0].toUpperCase();
  if (no) return Object.prototype.hasOwnProperty.call(JD_PAGES, no) ? no : "";
  const m = (d.model_name ?? "").trim().toUpperCase();
  return m === "JD4045" ? m : m.startsWith("5200 /") ? "PC2332" : "";   // 책 번호 없이 등록된 두 권
};
/** 이 책을 3D로 볼 주소. sec는 보던 자리(ra, ra-diff) */
export const jd3dPath = (d: Sheet | undefined, sec?: string | null) => {
  const q = new URLSearchParams(), no = d ? jdBookNo(d) : "", s = sectionOfKey(sec);
  if (no) q.set("m", no);
  if (s) q.set("a", s.key);
  if (s && groupOfKey(sec) && sec !== s.key) q.set("u", sec!);
  const text = q.toString();
  return `/diagrams/jd6m-3d${text ? `?${text}` : ""}`;
};
function pagesOf(no: string) {
  let own = books.get(no);
  if (!own) {
    const w = no ? JD_PAGES[no].split(" ") : [];
    books.set(no, own = Array.from({ length: w.length / 2 }, (_, i) => ({ page: Number(w[i * 2]), group: w[i * 2 + 1] })));
  }
  return own;
}
/** 그림 파일 이름의 PDF 쪽 (pdf-import/<올린 때>-<쪽>-<임의>.webp) */
export const sheetPage = (path: string) => Number(/^pdf-import\/\d+-(\d+)-/.exec(path)?.[1] ?? NaN);

/** 이 도면이 들어가는 묶음. 존디어 책이 아니거나 아직 나누지 않은 책이면 null */
export function jdGroupOf(d: Sheet): JdGroup | null {
  const pages = pagesOf(jdBookNo(d)), page = sheetPage(d.image_path);
  if (!pages.length || !(page >= pages[0].page)) return null;
  let lo = 0, hi = pages.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (pages[mid].page <= page) lo = mid; else hi = mid - 1; }
  const key = pages[lo].group;
  return groupOfKey(key === "e" ? engineGroup(d.title) : key);
}

export type JdBoard<T extends Sheet = Diagram> = { sections: { section: JdSection; groups: { group: JdGroup; sheets: T[] }[] }[]; rest: T[] };
/** 고른 책의 도면들을 부위로 나눈다. 부위를 아는 도면이 없으면 null (목록으로 보면 된다) */
export function jdBoard<T extends Sheet>(sheets: T[]): JdBoard<T> | null {
  const by = new Map<string, T[]>(), rest: T[] = [];
  for (const d of sheets) {
    const g = jdGroupOf(d);
    if (!g) { rest.push(d); continue; }
    const own = by.get(g.key);
    if (own) own.push(d); else by.set(g.key, [d]);
  }
  if (!by.size) return null;
  return { rest, sections: JD_SECTIONS.map((section) => ({ section, groups: JD_GROUPS.filter((g) => g.section === section.key && by.has(g.key)).map((group) => ({ group, sheets: by.get(group.key)! })) })).filter((s) => s.groups.length > 0) };
}

export type JdPlace<T extends Sheet = Diagram> = { section: JdSection | null; group: JdGroup | null; /** 이 자리의 묶음들 (부위를 고르기 전에는 없다) */ groups: { group: JdGroup; sheets: T[] }[]; /** 묶음까지 골랐을 때만: 볼 도면 */ sheets: T[] | null };
/** 주소에 남긴 자리(sec=ra, ra-diff)를 이 책에서 찾는다. 묶음이 하나뿐인 부위는 바로 도면으로, 이 책에 없는 자리는 한 단계 위로 */
export function jdPlace<T extends Sheet>(board: JdBoard<T>, sec: string | null | undefined): JdPlace<T> {
  const own = board.sections.find((s) => s.section.key === sectionOfKey(sec)?.key);
  if (!own) return { section: null, group: null, groups: [], sheets: null };
  const at = own.groups.find((g) => g.group.key === sec) ?? (own.groups.length === 1 ? own.groups[0] : null);
  return { section: own.section, group: at?.group ?? null, groups: own.groups, sheets: at?.sheets ?? null };
}

/** 등록된 존디어 책들: 번호와 화면에 적을 이름. 같은 기종의 책이 두 권이면(6140M) 책 번호까지 */
export function jdBooks<T extends Sheet>(sheets: readonly T[]): { no: string; label: string; sheets: T[] }[] {
  const by = new Map<string, T[]>();
  for (const d of sheets) {
    const no = jdBookNo(d);
    if (!no) continue;
    const own = by.get(no);
    if (own) own.push(d); else by.set(no, [d]);
  }
  const rows = [...by].map(([no, own]) => ({ no, name: (own[0].model_name ?? no).trim(), sheets: own }));
  return rows.map((b) => ({ no: b.no, label: rows.some((x) => x !== b && x.name === b.name) ? `${b.name} (${b.no})` : b.name, sheets: b.sheets }))
    .sort((a, b) => a.label.localeCompare(b.label, "ko", { numeric: true }));
}
