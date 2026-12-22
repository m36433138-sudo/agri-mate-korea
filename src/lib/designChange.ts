import { matchesInventory, inventoryBranchName, type DiagramInventoryRow } from "@/lib/diagramInventory";
import { jdVariants } from "@/lib/partSearch";
import { normCode, splitVariant, type CodeLink } from "@/lib/partCodes";
import { compareLocText } from "@/lib/partLocation";

/**
 * 담은 부품·체크한 부품의 「설계 변경 · 비슷한 번호」.
 * 얀마 번호는 설계가 바뀌면 숫자 한두 자리만 바뀐다 (1C7230-51420 → 1C7230-51421, 1C7230-… → 1C723C-…).
 * 재고 6,700개 번호로 재 보니
 *  - 끝 한 자리만 다르면 대부분 같은 부품 → 그대로 보여 준다
 *  - 앞 마디 한두 자리 / 끝 두 자리째가 다르면 절반은 딴 부품 → 이름이 맞을 때만 보여 준다
 *  - 재고의 「설계변경코드」 칸과 part_code_links 로 이어 둔 번호는 언제나 맨 앞에 보여 준다
 *  - 볼트·링 같은 규격품(2xxxx-xxxxxx)은 숫자가 곧 크기라 이름 속 치수가 같을 때만 보여 준다
 * 같이 보여 줄 뿐 호환된다는 뜻은 아니다 (직원이 도면의 적용 조건을 확인한다).
 */
export type StockRow = DiagramInventoryRow;
export type Names = (string | null | undefined)[];

const YANMAR = /^([0-9][0-9A-Z]{4,5})-([0-9A-Z]{5,6})(?:-(.+))?$/;

/** 꼬리(-YNK, -1, -W …)를 뗀 앞 두 마디. 얀마 번호가 아니면 null */
export function codeCore(code: string): { head: string; tail: string; core: string; suffix: string } | null {
  const m = normCode(code).match(YANMAR);
  return m ? { head: m[1], tail: m[2], core: `${m[1]}-${m[2]}`, suffix: m[3] ?? "" } : null;
}

/** 볼트·너트·링·베어링처럼 번호 뒷자리가 곧 크기인 규격품 */
const isStandard = (head: string) => /^2\d{4}$/.test(head);

/** 길이가 같은 두 글자열에서 다른 자리 (길이가 다르면 null) */
export function diffAt(a: string, b: string): number[] | null {
  if (a.length !== b.length) return null;
  const out: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) out.push(i);
  return out;
}

export type SimilarHow = "tail" | "head" | "tens" | "suffix";

/** 두 번호가 어떻게 다른지. 비슷하지 않으면 null */
export function codeRelation(a: string, b: string): SimilarHow | null {
  const x = codeCore(a), y = codeCore(b);
  if (!x || !y) return null;
  if (x.core === y.core) return x.suffix === y.suffix ? null : "suffix";
  const h = diffAt(x.head, y.head), t = diffAt(x.tail, y.tail);
  if (!h || !t) return null;
  const last = x.tail.length - 1;
  const lastOnly = t.every((i) => i === last);
  if (!h.length) return lastOnly ? "tail" : t.every((i) => i >= last - 1) ? "tens" : null;
  return h.length <= 2 && lastOnly && !isStandard(x.head) && !isStandard(y.head) ? "head" : null;
}

type Name = { flat: string; words: string[]; nums: string[]; sides: string[] };
const NOISE = new Set(["ASSY", "ASY", "CMP", "COMP", "SET", "KIT"]);
const hangul = /[가-힣]/;

function readName(raw: string): Name {
  const s = raw.toUpperCase().replace(/왼쪽|좌측/g, " L ").replace(/오른쪽|우측/g, " R ").replace(/\bLH\b/g, "L").replace(/\bRH\b/g, "R");
  const nums = s.match(/\d+(?:\.\d+)?/g) ?? [];
  const words = (s.match(/[A-Z]{2,}|[가-힣]{2,}/g) ?? []).filter((w) => !NOISE.has(w));
  // 「8 L」「7R」처럼 따로 떨어져 있거나 숫자 뒤에 붙은 왼쪽·오른쪽, A/B
  const sides = [...(s.match(/(?<![A-Z0-9])[A-Z](?![A-Z0-9])/g) ?? []), ...(s.match(/(?<=\d)[LR](?![A-Z0-9])/g) ?? [])];
  return { flat: s.replace(/[^A-Z0-9가-힣]/g, ""), words, nums, sides };
}

/** 둘 다 적혀 있는데 서로 다름 (왼쪽/오른쪽, 5X15/5X30). 한쪽이 덜 적힌 것은 다르다고 보지 않는다 */
const clash = (a: string[], b: string[]) => a.length > 0 && b.length > 0 && !a.every((x) => b.includes(x)) && !b.every((x) => a.includes(x));

export type NameMatch = "same" | "alike" | "different" | "unknown";

function matchOne(a: Name, b: Name): NameMatch {
  if (!a.flat || !b.flat) return "unknown";
  if (a.flat === b.flat) return "same";
  if (clash(a.nums, b.nums) || clash(a.sides, b.sides)) return "different";
  const [small, big] = a.words.length <= b.words.length ? [a, b] : [b, a];
  if (!small.words.length) return "unknown";
  if (a.words[0] === b.words[0]) return "alike";
  if (small.words.length >= 2 && small.words.every((w) => big.words.includes(w))) return "alike";
  const k = Math.min(a.flat.length, b.flat.length);
  if (hangul.test(a.flat) && k >= 3 && (a.flat.startsWith(b.flat.slice(0, Math.max(3, k - 1))) || b.flat.startsWith(a.flat.slice(0, Math.max(3, k - 1))))) return "alike";
  return "different";
}

const RANK: Record<NameMatch, number> = { same: 3, alike: 2, different: 1, unknown: 0 };

/** 이름이 같은 부품인지. 영문은 영문끼리, 한글은 한글끼리 견준다 (한쪽만 있으면 unknown) */
export function nameMatch(a: Names, b: Names): NameMatch {
  const read = (list: Names, ko: boolean) => list.map((s) => (s ?? "").trim()).filter((s) => s && hangul.test(s) === ko).map(readName);
  const best = (ko: boolean): NameMatch => {
    let out: NameMatch = "unknown";
    for (const x of read(a, ko)) for (const y of read(b, ko)) { const m = matchOne(x, y); if (RANK[m] > RANK[out]) out = m; }
    return out;
  };
  const en = best(false), ko = best(true);
  if (en === "unknown") return ko;
  // 영문이 L/R·치수까지 적혀 더 자세하다. 한글이 똑같아도 영문이 다르면 「비슷함」까지만 본다
  if (en === "different" && ko === "same" && !read(a, false).some((x) => read(b, false).some((y) => clash(x.nums, y.nums) || clash(x.sides, y.sides)))) return "alike";
  return en;
}

export type SimilarBranch = { branch: string; qty: number; loc: string; price: number | null };
export type SimilarPart = {
  code: string; name: string | null; how: SimilarHow | "link";
  /** 도면·직원이 이은 설계 변경 방향 (이어 둔 것만) */
  turn: "new" | "old" | null;
  names: NameMatch; branches: SimilarBranch[]; total: number;
  /** 고른 번호와 다른 자리 (굵게 보여 준다) */
  diff: number[];
};

const locOf = (r: StockRow) => [r.location_main, r.location_sub].map((x) => x?.trim()).filter(Boolean).join(" / ");
const BRANCH_ORDER = ["장흥", "강진"];
const branchRank = (b: string) => { const i = BRANCH_ORDER.indexOf(b); return i < 0 ? 9 : i; };

/** 같은 번호의 창고별 재고·위치 */
export function branchesOf(rows: StockRow[]): SimilarBranch[] {
  const out = new Map<string, SimilarBranch>();
  for (const r of rows) {
    const branch = inventoryBranchName(r.branch);
    const cur = out.get(branch);
    const loc = locOf(r);
    if (!cur) out.set(branch, { branch, qty: r.quantity ?? 0, loc, price: r.sales_price });
    else { cur.qty += r.quantity ?? 0; if (loc && !cur.loc.split(", ").includes(loc)) cur.loc = [cur.loc, loc].filter(Boolean).join(", "); cur.price ??= r.sales_price; }
  }
  return [...out.values()].sort((a, b) => branchRank(a.branch) - branchRank(b.branch));
}

/** 고른 번호 그대로인 재고 줄 (JD- 표기 포함). 꼬리만 다른 -YNK·-W 와 설계변경코드로 이어진 번호는 similarParts 가 보여 준다 */
export function exactRows(code: string, rows: StockRow[]): StockRow[] {
  const t = jdVariants(normCode(code));
  return rows.filter((r) => t.includes(normCode(r.part_code)));
}

/** 재고의 「설계변경코드」 칸 (얀마 명세서에서 바뀌어 온 번호) → 설계 변경 연결 */
export function altLinks(rows: StockRow[]): CodeLink[] {
  const seen = new Map<string, CodeLink>();
  for (const r of rows) {
    const o = normCode(r.part_code), n = normCode(r.alt_part_code);
    if (o && n && o !== n) seen.set(`${o}>${n}`, { old_code: o, new_code: n, kind: "설계변경", source: "재고" });
  }
  return [...seen.values()];
}

/** 이어 둔 설계 변경 번호를 양쪽으로 따라간다. ok 가 아니라고 한 번호에서는 멈춘다 */
export function linkedCodes(code: string, links: CodeLink[], ok: (code: string, link: CodeLink) => boolean = () => true): Map<string, "new" | "old"> {
  const start = [...new Set([normCode(code), splitVariant(code).base, ...jdVariants(normCode(code))])];
  const out = new Map<string, "new" | "old">();
  for (const turn of ["new", "old"] as const) {
    let front = start;
    for (let i = 0; i < 4 && front.length; i++) {
      const next: string[] = [];
      for (const l of links) {
        const from = normCode(turn === "new" ? l.old_code : l.new_code), to = normCode(turn === "new" ? l.new_code : l.old_code);
        if (!front.includes(from) || start.includes(to) || out.has(to) || !ok(to, l)) continue;
        out.set(to, turn); next.push(to);
      }
      front = next;
    }
  }
  return out;
}

/** 다른 자리 (꼬리까지 친 번호 기준). 길이가 달라도 앞 두 마디가 맞으면 꼬리를 다른 자리로 본다 */
function diffOf(a: string, b: string): number[] {
  const x = codeCore(a), y = codeCore(b);
  if (!x || !y) return [];
  const d = diffAt(x.core, y.core) ?? [];
  if (x.suffix === y.suffix) return d;
  return [...d, ...Array.from({ length: Math.max(0, normCode(b).length - y.core.length) }, (_, i) => y.core.length + i)];
}

/**
 * 고른 부품과 같이 보여 줄 번호들: 이어 둔 설계 변경 → 끝자리만 다른 번호 → 이름이 같은 비슷한 번호.
 * rows 는 그 번호들의 재고 줄, supplyNames 는 공급가표 영문 이름(대문자 번호 → 이름).
 */
export function similarParts(part: { code: string; name?: string | null }, rows: StockRow[], links: CodeLink[] = [], supplyNames: Map<string, string> = new Map()): SimilarPart[] {
  const code = normCode(part.code);
  const exact = exactRows(code, rows);
  const shown = new Set([code, ...jdVariants(code)]);
  const namesOf = (c: string, list: StockRow[]): Names => [...list.flatMap((r) => [r.part_name, r.part_name_en]), supplyNames.get(c)];
  const mine: Names = [part.name, ...namesOf(code, exact)];

  const byCode = new Map<string, StockRow[]>();
  for (const r of rows) { const c = normCode(r.part_code); if (!shown.has(c)) byCode.set(c, [...(byCode.get(c) ?? []), r]); }

  // 도면에서 자동으로 이은 것 중 번호도 이름도 딴판인 짝은 같은 그림의 다른 부품이라 뺀다
  const linked = linkedCodes(code, [...altLinks(rows), ...links], (to, l) => {
    if (l.source !== "도면") return true;
    const d = codeCore(code) && codeCore(to) ? diffAt(codeCore(code)!.core, codeCore(to)!.core) : null;
    const m = nameMatch(mine, namesOf(to, byCode.get(to) ?? []));
    return m === "same" || m === "alike" || (!!d && d.length <= (m === "unknown" ? 3 : 2));
  });

  const out: SimilarPart[] = [];
  const push = (c: string, how: SimilarPart["how"], turn: SimilarPart["turn"], names: NameMatch) => {
    const list = byCode.get(c) ?? [];
    const branches = branchesOf(list);
    out.push({ code: c, name: list.find((r) => r.part_name)?.part_name ?? supplyNames.get(c) ?? null, how, turn, names, branches, total: branches.reduce((s, b) => s + b.qty, 0), diff: diffOf(code, c) });
  };
  for (const [c, turn] of linked) if (!shown.has(c)) { push(c, "link", turn, nameMatch(mine, namesOf(c, byCode.get(c) ?? []))); }
  for (const [c, list] of byCode) {
    if (linked.has(c)) continue;
    const how = codeRelation(code, c) ?? (matchesInventory(code, list[0]) ? "suffix" : null);
    if (!how) {
      // 새 번호의 -YNK·-W 처럼 이어 둔 번호의 꼬리만 다른 것
      const via = [...linked].find(([l]) => codeRelation(l, c) === "suffix");
      if (via) push(c, "link", via[1], nameMatch(mine, namesOf(c, list)));
      continue;
    }
    const m = nameMatch(mine, namesOf(c, list));
    const std = isStandard(codeCore(code)?.head ?? "");
    if (how === "suffix" || (how === "tail" && (!std || m === "same")) || (how === "head" && (m === "same" || m === "alike")) || (how === "tens" && !std && m === "same")) push(c, how, null, m);
  }
  const order: Record<SimilarPart["how"], number> = { suffix: 0, link: 1, tail: 2, head: 3, tens: 4 };
  return out.sort((a, b) => Number(b.total > 0) - Number(a.total > 0) || order[a.how] - order[b.how] || a.code.localeCompare(b.code));
}

/** 재고에서 비슷한 번호를 찾는 조건 (한 번호에 두 개까지): 앞 마디가 같고 뒤 두 자리가 다름 / 뒷마디가 같음 */
export function similarPatterns(code: string): string[] {
  const c = codeCore(code);
  if (!c) return [];
  if (isStandard(c.head)) return [`${c.head}-${c.tail.slice(0, -1)}*`];
  return [`${c.head}-${c.tail.slice(0, -2)}*`, `*-${c.tail.slice(0, -1)}*`];
}

export type PickSpot = { code: string; name: string | null; need: number | null; qty: number; loc: string; instead: string | null };
export type PickPlan = { branches: { branch: string; spots: PickSpot[] }[]; missing: { code: string; name: string | null; need: number | null }[] };

/**
 * 위치 순으로 모아 보기: 창고마다 위치 이름 순서로 한 바퀴 돌며 꺼낼 수 있게.
 * 고른 번호가 두 창고 모두 없으면 재고가 있는 설계 변경·비슷한 번호를 대신 적는다 (instead = 원래 고른 번호).
 */
export function pickPlan(parts: { code: string; name?: string | null; need?: number | null }[], rowsOf: (code: string) => StockRow[], similarOf: (code: string) => SimilarPart[]): PickPlan {
  const by = new Map<string, PickSpot[]>();
  const add = (branch: string, s: PickSpot) => by.set(branch, [...(by.get(branch) ?? []), s]);
  const missing: PickPlan["missing"] = [];
  for (const p of parts) {
    const need = p.need ?? null;
    const own = branchesOf(exactRows(p.code, rowsOf(p.code))).filter((b) => b.qty > 0);
    const name = p.name || exactRows(p.code, rowsOf(p.code)).find((r) => r.part_name)?.part_name || null;
    for (const b of own) add(b.branch, { code: p.code, name, need, qty: b.qty, loc: b.loc, instead: null });
    if (own.length) continue;
    const near = similarOf(p.code).filter((s) => s.total > 0);
    for (const s of near) for (const b of s.branches) if (b.qty > 0) add(b.branch, { code: s.code, name: s.name, need, qty: b.qty, loc: b.loc, instead: p.code });
    if (!near.length) missing.push({ code: p.code, name, need });
  }
  const branches = [...by].sort((a, b) => branchRank(a[0]) - branchRank(b[0])).map(([branch, spots]) => ({
    branch,
    // 위치를 안 적은 것은 맨 뒤
    spots: spots.sort((a, b) => Number(!a.loc) - Number(!b.loc) || compareLocText(a.loc, b.loc) || a.code.localeCompare(b.code)),
  }));
  return { branches, missing };
}
