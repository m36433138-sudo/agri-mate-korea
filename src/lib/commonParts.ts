/** 자주 나가는 부품: 고른 기종의 부품책에 있는 번호 가운데 거래 원장에서 실제로 많이 나간 것 + 사용설명서에 가는 때가 적힌 소모품 (common_parts, 0162) */
export type CommonPart = {
  /** 부품책의 번호 */
  code: string;
  /** 직원이 장부에 적은 이름 (없으면 책 이름) */
  name: string | null;
  book_name: string | null;
  diagram_id: string;
  sheets: number;
  /** 나간 횟수 (하루에 한 손님은 한 번) */
  n: number;
  qty: number;
  last_on: string | null;
  /** 실제로 나간 번호들: 호환품(-YNK)이나 설계 변경 앞뒤 번호 */
  forms: { code: string; n: number }[];
  /** 가는 때나 장력이 적힌 정비 자료의 제목 */
  note: string | null;
};
export type CommonParts = { since: string | null; rows: CommonPart[] };

export const PART_GROUPS = ["필터 · 오일", "벨트 · 체인", "칼날 · 식부", "베어링 · 시일", "전기", "볼트 · 핀", "그 밖"] as const;
export type PartGroup = (typeof PART_GROUPS)[number];

// 위에서부터 본다: 「벨트풀리」보다 「필터」가, 「핀」보다 「핀조합 베어링」이 먼저 걸리게
const RULES: [PartGroup, RegExp][] = [
  ["필터 · 오일", /필터|엘리먼트|에어\s*크리너|에어\s*클리너|유수분리|오일(?!\s*시일|\s*실|\s*씰)|카트리지|유알필|그리스(?!\s*니플)|구리스|부동액|요소수|연료필|FILTER|AIR CLEANER/i],
  ["베어링 · 시일", /베어링?|시일|오일실|차축실|씰|[오O]링|패킹|가스켓|BEARING|SEAL|O-?RING|GASKET/i],
  ["벨트 · 체인", /벨트|^[LVH]?[ABCM]-?\d{2,3}\b|\bL[BC]-?\s?\d{2}|체인|스프로[켓킷]|스프라켓|풀리|풀$|러그|크롤러|트랙롤러|이퀄라이저|아이들러|BELT|CHAIN|PULLEY/i],
  ["칼날 · 식부", /예취날|예치날|수확에지|절단|칼날|회전날|처리통?날|커터|디스크|나이프|식부|이앙암|이앙아암|로[터타]케이스|묘받이|가이드|급치|스타휠|분초|푸시로드|규제|안전부츠|로타리발|경운날|KNIFE|BLADE/i],
  ["전기", /스위치|센서|릴레이|램프|전구|배터리|밧데리|퓨즈|하네스|커플러|컨트롤|모터|와이어|발전기|SENSOR|SWITCH|HARNESS|RELAY|LAMP/i],
  ["볼트 · 핀", /볼트|너트|와셔|핀|클립|니플|플러그|키$|^링\s*\(?\d|리벳|BOLT|NUT|WASHER|SCREW|\bPIN\b/i],
];
export function groupOfPart(p: Pick<CommonPart, "name" | "book_name">): PartGroup {
  for (const text of [p.name, p.book_name]) if (text) for (const [g, r] of RULES) if (r.test(text.trim())) return g;
  return "그 밖";
}

/** 보여 줄 번호들: 책 번호 먼저, 그다음 실제로 나간 다른 번호 (한두 번 나간 것은 뺀다). 아무것도 없으면 책 번호만 */
export function numbersOf(p: CommonPart, most = 3): { code: string; n: number }[] {
  const own = p.forms.find((f) => plain(f.code) === p.code && !variant(f.code));
  return [{ code: own?.code ?? p.code, n: own?.n ?? 0 }, ...p.forms.filter((f) => f !== own && f.n >= 3)].slice(0, most);
}
const plain = (c: string) => c.replace(/^JD-/, "");
const variant = (c: string) => /-(YNK|GM|W)$/.test(c);

/** 이름(두 낱말 이상이면 모두)이나 번호로 거른다. 띄어쓰기와 붙임표는 보지 않는다 */
export function findCommon(rows: CommonPart[], term: string): CommonPart[] {
  const tidy = (s: string) => s.toUpperCase().replace(/[^0-9A-Z가-힣]/g, ""), words = term.trim().split(/\s+/).map(tidy).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((p) => { const text = [p.code, p.name, p.book_name, p.note, ...p.forms.map((f) => f.code)].map((s) => tidy(s ?? "")).join("|"); return words.every((w) => text.includes(w)); });
}
