/**
 * 고객 가족·관계 + 「미수 함께/따로」(대표 장부) + 이름 정리 도우미.
 * DB(migration 0071): customer_relations(두 고객 사이 관계), customers.bill_to(함께면 대표 장부 고객),
 * ledger_entries.for_customer_id(대표 장부에 적힌 줄의 원래 고객 = 이름표).
 */

export type FamilyPerson = { id: string; name: string; phone: string | null };
export type FamilyRelation = {
  id: string; other_id: string; other_name: string; other_phone: string | null; other_bill_to: string | null;
  /** 이 고객이 상대에게 무엇인지 (예: 아들) / 상대가 이 고객에게 무엇인지 (예: 아버지) */
  my_role: string; other_role: string; note: string | null;
};
export type FamilyInfo = {
  /** 함께면 대표 장부 고객 id */
  bill_to: string | null;
  head: FamilyPerson | null;
  /** 이 고객 장부에 함께 적는 가족 */
  members: FamilyPerson[];
  relations: FamilyRelation[];
  /** 고객 id → 그 장부의 남은 미수 */
  outstanding: Record<string, number>;
};

export const EMPTY_FAMILY: FamilyInfo = { bill_to: null, head: null, members: [], relations: [], outstanding: {} };

export function normalizeFamily(raw: unknown): FamilyInfo {
  const r = (raw ?? {}) as Partial<FamilyInfo>;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(r.outstanding ?? {})) out[k] = Number(v) || 0;
  return {
    bill_to: r.bill_to ?? null, head: r.head ?? null,
    members: Array.isArray(r.members) ? r.members : [], relations: Array.isArray(r.relations) ? r.relations : [],
    outstanding: out,
  };
}

/** 미수: 따로 / A 거래를 B 장부에 / B 거래를 A 장부에 */
export type Billing = "separate" | "a_to_b" | "b_to_a";
/** 지금 두 사람의 장부 상태. both_in = 둘 다 다른 한 분(대표) 장부에 함께 적힌다 */
export type BillingState = Billing | "both_in";

export function billingState(a: { id: string; bill_to: string | null }, b: { id: string; bill_to: string | null }): BillingState {
  if (a.bill_to && a.bill_to === b.id) return "a_to_b";
  if (b.bill_to && b.bill_to === a.id) return "b_to_a";
  if (a.bill_to && a.bill_to === b.bill_to) return "both_in";
  return "separate";
}

/** 천년경영에서 이미 한 계정으로 받던 사이면 그 계정 쪽으로 함께, 둘 다 계정이 있으면 따로가 기본 */
export function defaultBilling(aHasAccount: boolean, bHasAccount: boolean): Billing {
  if (aHasAccount && !bHasAccount) return "b_to_a";
  if (!aHasAccount && bHasAccount) return "a_to_b";
  return "separate";
}

/** [A는 B의 ___, B는 A의 ___] — 자주 쓰는 짝 */
export const RELATION_PAIRS: [string, string][] = [
  ["아들", "아버지"], ["아들", "어머니"], ["딸", "아버지"], ["딸", "어머니"],
  ["아버지", "아들"], ["어머니", "아들"], ["아버지", "딸"], ["어머니", "딸"],
  ["아내", "남편"], ["남편", "아내"], ["형제·자매", "형제·자매"], ["동생", "형제·자매"],
  ["사위", "장인·장모"], ["장인·장모", "사위"], ["며느리", "시부모"], ["시부모", "며느리"],
  ["손자·손녀", "조부모"], ["조부모", "손자·손녀"], ["친척", "친척"], ["가족", "가족"], ["지인·동업", "지인·동업"],
];

/** 같은 말이 여러 짝에 있으면 처음 것 (아들 → 아버지) */
const INVERSE: Record<string, string> = RELATION_PAIRS.reduce<Record<string, string>>((m, [a, b]) => (m[a] ? m : { ...m, [a]: b }), {});

/** 직접 쓴 관계의 반대쪽 짐작 (예: 아들 → 아버지). 모르면 가족 */
export function inverseRole(role: string): string {
  const r = role.trim();
  return INVERSE[r] ?? ({ 형: "동생", 오빠: "동생", 누나: "동생", 언니: "동생", 장인: "사위", 장모: "사위", 손자: "조부모", 손녀: "조부모", 조카: "친척" } as Record<string, string>)[r] ?? "가족";
}

/** 받침에 맞춘 「이에요/예요」 (아들이에요 · 아버지예요) */
export function ieyo(word: string): string {
  const ch = (word ?? "").trim().slice(-1);
  const code = ch.charCodeAt(0) - 0xac00;
  if (!ch || code < 0 || code > 11171) return "이에요";
  return code % 28 === 0 ? "예요" : "이에요";
}

/** 「홍길동(홍판서)」 → { base: 홍길동, inner: 홍판서 }. 괄호가 앞에 있거나(「(도암)홍길동」) 없으면 null */
export function splitParenName(name: string): { base: string; inner: string } | null {
  const m = /^\s*([^()（）]+?)\s*[(（]\s*([^()（）]+?)\s*[)）]\s*$/.exec(name ?? "");
  if (!m) return null;
  return { base: m[1].trim(), inner: m[2].trim() };
}

/** 괄호 속 가족 말: 뒤에 붙으면(「홍길순동생」) A가 B의 그것, 앞에 붙으면(「자.홍길동」) B가 A의 그것 */
const KIN: { words: string[]; a: string; b: string }[] = [
  { words: ["아들", "자", "子"], a: "아들", b: "아버지" },
  { words: ["딸", "女"], a: "딸", b: "아버지" },
  { words: ["아버지", "아빠", "부", "父"], a: "아버지", b: "아들" },
  { words: ["어머니", "엄마", "모", "母"], a: "어머니", b: "아들" },
  { words: ["아내", "부인", "와이프", "처", "妻"], a: "아내", b: "남편" },
  { words: ["남편"], a: "남편", b: "아내" },
  { words: ["동생"], a: "동생", b: "형제·자매" },
  { words: ["형", "오빠", "누나", "언니"], a: "형제·자매", b: "동생" },
  { words: ["장인", "장모"], a: "장인·장모", b: "사위" },
  { words: ["사위"], a: "사위", b: "장인·장모" },
  { words: ["며느리"], a: "며느리", b: "시부모" },
  { words: ["손자", "손녀"], a: "손자·손녀", b: "조부모" },
  { words: ["조카"], a: "조카", b: "친척" },
];
const KIN_WORDS = KIN.flatMap((k) => k.words.map((w) => ({ w, k }))).sort((x, y) => y.w.length - x.w.length);

/** 괄호 속을 「사람 이름 + 가족 말」로 나눈다. 이름만 있으면 kin 없음 */
export function parseInner(inner: string): { name: string; kin: { word: string; aRole: string; bRole: string } | null }[] {
  const t = inner.replace(/\s+/g, " ").trim();
  const out: { name: string; kin: { word: string; aRole: string; bRole: string } | null }[] = [{ name: t.replace(/\s/g, ""), kin: null }];
  for (const { w, k } of KIN_WORDS) {
    // 앞: 「자.홍길동」「처 홍길순」 → 괄호 속 사람이 이 고객의 그것
    const pre = new RegExp(`^${w}\\s*[.·:]?\\s*(.+)$`).exec(t);
    if (pre && (w.length > 1 || /^.\s*[.·:]|^.\s/.test(t))) {
      const rest = pre[1].replace(/\s/g, "");
      if (rest.length >= 2) out.push({ name: rest, kin: { word: w, aRole: k.b, bRole: k.a } });
    }
    // 뒤: 「홍길순동생」「홍판서 장인」 → 이 고객이 괄호 속 사람의 그것
    if (t.endsWith(w)) {
      const rest = t.slice(0, -w.length).replace(/[\s.·:]+$/, "").replace(/\s/g, "");
      if (rest.length >= 2) out.push({ name: rest, kin: { word: w, aRole: k.a, bRole: k.b } });
    }
  }
  return out;
}

export type CleanupPerson = { id: string; name: string; phone?: string | null };
export type CleanupSuggestion = {
  /** 두 고객 id를 정렬해 이은 값 */
  key: string;
  /** 괄호에 상대 이름을 적어 둔 고객 */
  a: CleanupPerson & { newName: string | null };
  b: CleanupPerson & { newName: string | null };
  /** A는 B의 aRole, B는 A의 bRole */
  aRole: string;
  bRole: string;
  /** 괄호 속에서 찾은 가족 말 (예: 동생) */
  kinWord: string | null;
  /** 이름을 정리하면 이름이 똑같아지는 다른 고객 (같은 분이면 합치기) */
  aDupes: CleanupPerson[];
  bDupes: CleanupPerson[];
};

export const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

/**
 * 「홍길동(홍판서)」처럼 괄호에 다른 고객 이름을 적어 둔 고객 → 이름 정리 + 가족 연결 제안.
 * 괄호 속 이름(가족 말을 떼고)이 다른 고객 한 분과 정확히 맞을 때만 (동네 이름·상호는 건너뛴다).
 * 같은 두 사람은 한 줄로 모으고, 이미 연결된 사이(linked)는 뺀다.
 */
export function cleanupSuggestions(customers: CleanupPerson[], linked: Set<string> = new Set()): CleanupSuggestion[] {
  const exact = new Map<string, CleanupPerson[]>();
  const byBase = new Map<string, CleanupPerson[]>();
  const add = (m: Map<string, CleanupPerson[]>, k: string, c: CleanupPerson) => m.set(k, [...(m.get(k) ?? []), c]);
  for (const c of customers) {
    const nm = (c.name ?? "").trim();
    if (!nm) continue;
    add(exact, nm.replace(/\s/g, ""), c);
    const p = splitParenName(nm);
    if (p) add(byBase, p.base.replace(/\s/g, ""), c);
  }
  const findOne = (name: string, not: string): CleanupPerson | null => {
    const ex = (exact.get(name) ?? []).filter((c) => c.id !== not);
    if (ex.length === 1) return ex[0];
    if (ex.length > 1) return null;
    const bs = (byBase.get(name) ?? []).filter((c) => c.id !== not);
    return bs.length === 1 ? bs[0] : null;
  };
  const dupesOf = (newName: string | null, ...not: string[]) =>
    newName ? (exact.get(newName.replace(/\s/g, "")) ?? []).filter((c) => !not.includes(c.id)) : [];

  const out = new Map<string, CleanupSuggestion>();
  for (const a of customers) {
    const p = splitParenName(a.name ?? "");
    if (!p || p.base.length < 2 || p.inner.length < 2) continue;
    let hit: { b: CleanupPerson; kin: { word: string; aRole: string; bRole: string } | null } | null = null;
    for (const cand of parseInner(p.inner)) {
      const b = findOne(cand.name, a.id);
      if (b) { hit = { b, kin: cand.kin }; break; }
    }
    if (!hit) continue;
    const { b, kin } = hit;
    const key = pairKey(a.id, b.id);
    if (linked.has(key)) continue;
    const prev = out.get(key);
    if (prev) {
      // 서로 괄호에 상대 이름을 적어 둔 사이 (「홍길동(홍길순동생)」·「홍길순(홍길동)」) → 한 줄, 둘 다 이름 정리
      const side = prev.a.id === a.id ? prev.a : prev.b;
      side.newName = p.base;
      if (side === prev.b) prev.bDupes = dupesOf(p.base, a.id, b.id);
      if (!prev.kinWord && kin) {
        // 이번 줄 기준 A(=prev.b)가 B(=prev.a)의 kin.aRole
        prev.aRole = kin.bRole; prev.bRole = kin.aRole; prev.kinWord = kin.word;
      }
      continue;
    }
    out.set(key, {
      key,
      a: { ...a, newName: p.base },
      b: { ...b, newName: null },
      aRole: kin?.aRole ?? "가족", bRole: kin?.bRole ?? "가족", kinWord: kin?.word ?? null,
      aDupes: dupesOf(p.base, a.id, b.id),
      bDupes: [],
    });
  }
  return [...out.values()].sort((x, y) => x.a.name.localeCompare(y.a.name, "ko"));
}
