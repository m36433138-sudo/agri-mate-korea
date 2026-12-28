/**
 * 세무·마감 「재고 수불부」 (migration 0103).
 * 재고 수량이 바뀔 때마다 DB가 inventory_moves 에 한 줄씩 남기고, inventory_ledger RPC 가
 * 부품번호·지점마다 기초 / 매입 / 출고 / 이동 / 조정 / 기말을 이동평균단가로 매겨 돌려준다.
 * 이 파일은 그 줄들을 합치고(지점 합계), 거르고, 엑셀로 내보내는 일만 한다.
 */

export type StockLedgerRow = {
  branch: string;
  part_code: string;
  part_name: string | null;
  open_qty: number; open_amt: number;
  in_qty: number; in_amt: number;
  out_qty: number; out_amt: number;
  move_qty: number; move_amt: number;
  adj_qty: number; adj_amt: number;
  close_qty: number; close_amt: number;
  reval_amt: number;
  /** 재고(중고) 기계를 고치는 데 쓴 부품: 매출원가가 아니라 그 기계의 원가 (0145) */
  mach_qty: number; mach_amt: number;
  avg_cost: number | null;
  /** 지금 매입가의 기준. null = 기준 모름(예전 매입가·손으로 고친 값), 섞임 = 두 지점이 다름 */
  basis: CostBasis | null;
};
export type CostBasis = "공급가" | "포함" | "섞임";
export const BASIS_LABEL: Record<CostBasis, string> = { 공급가: "공급가 기준", 포함: "부가세 포함", 섞임: "지점마다 다름" };
export const basisLabel = (b: CostBasis | null | undefined) => (b ? BASIS_LABEL[b] : "기준 모름");

export type StockMove = {
  id: number;
  at: string;
  move_date: string;
  branch: string;
  part_name: string | null;
  op: string;
  kind: string | null;
  grp: string;
  reason: string | null;
  ref_type: string | null;
  ref_id: string | null;
  actor_name: string | null;
  qty: number;
  cost: number | null;
  amount: number;
  qty_after: number;
  avg_after: number | null;
};

export type StockStatus = {
  started_at: string | null;
  started_on: string | null;
  mismatch_count: number;
  mismatches: { branch: string; part_code: string; stock: number; moves: number }[];
};

export type StockGroup = "기초" | "매입" | "출고" | "기계" | "이동" | "조정";

const num = (v: unknown) => Number(v) || 0;
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/* ── 기간 ─────────────────────────────────────────────────────── */

/** month 가 null 이면 한 해 전체 */
export function ledgerRange(year: number, month: number | null): [string, string] {
  if (month == null) return [`${year}-01-01`, `${year}-12-31`];
  return [`${year}-${pad(month)}-01`, `${year}-${pad(month)}-${pad(lastDay(year, month))}`];
}

/** 기록이 시작되기 전 날짜가 기간에 들어 있으면 알려 줄 말 (없으면 null) */
export function startNotice(startedOn: string | null | undefined, from: string, to: string): string | null {
  if (!startedOn) return "아직 수불 기록이 없어요.";
  if (to < startedOn) return `수불 기록은 ${startedOn}부터 있어요. 이 기간은 기록 전이라 비어 있어요.`;
  if (from < startedOn) return `수불 기록은 ${startedOn}부터 있어요. 그 날 재고를 기초로 봤어요.`;
  return null;
}

/* ── 종류·칸 ──────────────────────────────────────────────────── */

const BUY = new Set(["입고", "매입 반품", "매입 반품 취소"]);
const OUT = new Set(["판매", "판매 취소", "수리", "거래 입력", "거래 입력 반품", "거래 입력 취소", "보험수리", "보험수리 취소"]);

/** DB _inv_group 과 같은 규칙 */
export function groupOf(kind: string | null, op: string): StockGroup {
  if (op === "opening") return "기초";
  if (kind && BUY.has(kind)) return "매입";
  if (kind && OUT.has(kind)) return "출고";
  if (kind === "재고 기계 수리") return "기계";
  if (kind === "창고 이동") return "이동";
  return "조정";
}

/** 화면에 보일 종류 이름 (사유가 안 붙은 줄은 어떤 수정이었는지로) */
export function kindLabel(kind: string | null, op: string): string {
  if (kind) return kind;
  if (op === "insert") return "새 부품";
  if (op === "delete") return "부품 삭제";
  if (op === "rekey") return "번호·지점 변경";
  if (op === "opening") return "기초";
  return "직접 수정";
}

/* ── 합치기·거르기 ─────────────────────────────────────────────── */

const SUM_KEYS = [
  "open_qty", "open_amt", "in_qty", "in_amt", "out_qty", "out_amt",
  "move_qty", "move_amt", "adj_qty", "adj_amt", "close_qty", "close_amt", "reval_amt", "mach_qty", "mach_amt",
] as const;

export function normalizeRow(r: Partial<StockLedgerRow>): StockLedgerRow {
  const out = {
    branch: String(r.branch ?? ""),
    part_code: String(r.part_code ?? ""),
    part_name: r.part_name ?? null,
    avg_cost: r.avg_cost == null ? null : num(r.avg_cost),
    basis: r.basis ?? null,
  } as StockLedgerRow;
  for (const k of SUM_KEYS) out[k] = num(r[k]);
  return out;
}

/** 두 지점을 부품번호 하나로 합친다 (이동은 서로 지워져 0이 된다). 평균단가 = 기말 금액 ÷ 기말 수량 */
export function combineBranches(rows: StockLedgerRow[]): StockLedgerRow[] {
  const map = new Map<string, StockLedgerRow & { _avgs: number[]; _bases: { b: CostBasis | null; live: boolean }[] }>();
  for (const r of rows) {
    let m = map.get(r.part_code);
    if (!m) {
      m = { ...normalizeRow({ part_code: r.part_code, part_name: r.part_name }), branch: "전체", _avgs: [], _bases: [] };
      map.set(r.part_code, m);
    }
    if (!m.part_name && r.part_name) m.part_name = r.part_name;
    for (const k of SUM_KEYS) m[k] += num(r[k]);
    if (r.avg_cost != null) m._avgs.push(num(r.avg_cost));
    m._bases.push({ b: r.basis ?? null, live: r.close_qty !== 0 });
  }
  return [...map.values()].map(({ _avgs, _bases, ...m }) => ({
    ...m,
    basis: joinBasis(_bases),
    avg_cost: m.close_qty > 0 && m.close_amt > 0 ? Math.round((m.close_amt / m.close_qty) * 100) / 100
      : _avgs.length ? _avgs[0] : null,
  }));
}

/** 재고가 남은 지점의 기준만 본다. 하나라도 모르면 모름, 서로 다르면 섞임 */
function joinBasis(xs: { b: CostBasis | null; live: boolean }[]): CostBasis | null {
  const use = xs.some((x) => x.live) ? xs.filter((x) => x.live) : xs;
  if (use.some((x) => !x.b)) return null;
  return use.every((x) => x.b === use[0].b) ? use[0].b : "섞임";
}

export type StockTotals = Record<(typeof SUM_KEYS)[number], number> & {
  parts: number;
  noCost: number;
  /** 단가는 있는데 공급가인지 부가세 포함인지 모르는(지점끼리 다른) 품목 */
  noBasis: number;
  noBasisAmt: number;
  negative: number;
};

export function ledgerTotals(rows: StockLedgerRow[]): StockTotals {
  const t = { parts: rows.length, noCost: 0, noBasis: 0, noBasisAmt: 0, negative: 0 } as StockTotals;
  for (const k of SUM_KEYS) t[k] = 0;
  for (const r of rows) {
    for (const k of SUM_KEYS) t[k] += num(r[k]);
    if (isNoCost(r)) t.noCost += 1;
    if (isNoBasis(r)) { t.noBasis += 1; t.noBasisAmt += num(r.close_amt); }
    if (r.close_qty < 0) t.negative += 1;
  }
  return t;
}

/** 재고가 남았는데 단가(매입가·공급가)를 몰라 0원으로 잡힌 줄 */
export const isNoCost = (r: StockLedgerRow) => r.close_qty !== 0 && (r.avg_cost == null || r.avg_cost === 0);
/** 재고가 남았고 단가도 있는데 그 단가의 기준(공급가·부가세 포함)을 모르는 줄 */
export const isNoBasis = (r: StockLedgerRow) => r.close_qty !== 0 && !isNoCost(r) && (!r.basis || r.basis === "섞임");
/** 기간 안에 들고 난 것이 있는 줄 */
export const hasMoves = (r: StockLedgerRow) => r.in_qty !== 0 || r.out_qty !== 0 || r.mach_qty !== 0 || r.move_qty !== 0 || r.adj_qty !== 0;

export type LedgerView = "moved" | "stock" | "all" | "nocost" | "nobasis" | "negative";
export const LEDGER_VIEWS: { value: LedgerView; label: string }[] = [
  { value: "moved", label: "들고 난 부품" },
  { value: "stock", label: "재고 있는 부품" },
  { value: "all", label: "모두" },
  { value: "nocost", label: "단가 모름" },
  { value: "nobasis", label: "기준 모름" },
  { value: "negative", label: "재고 마이너스" },
];

const norm = (s: string) => s.toLowerCase().replace(/[\s-]/g, "");

export function filterLedger(rows: StockLedgerRow[], q: string, view: LedgerView): StockLedgerRow[] {
  const nq = norm(q.trim());
  return rows.filter((r) => {
    if (view === "moved" && !hasMoves(r)) return false;
    if (view === "stock" && r.close_qty === 0) return false;
    if (view === "nocost" && !isNoCost(r)) return false;
    if (view === "nobasis" && !isNoBasis(r)) return false;
    if (view === "negative" && r.close_qty >= 0) return false;
    if (!nq) return true;
    return norm(r.part_code).includes(nq) || norm(r.part_name ?? "").includes(nq);
  });
}

export type LedgerSort = "code" | "close" | "out" | "in";
export const LEDGER_SORTS: { value: LedgerSort; label: string }[] = [
  { value: "out", label: "출고 금액 큰 순" },
  { value: "in", label: "매입 금액 큰 순" },
  { value: "close", label: "기말 금액 큰 순" },
  { value: "code", label: "부품번호 순" },
];

export function sortLedger(rows: StockLedgerRow[], by: LedgerSort): StockLedgerRow[] {
  const out = [...rows];
  const tie = (a: StockLedgerRow, b: StockLedgerRow) => a.part_code.localeCompare(b.part_code) || a.branch.localeCompare(b.branch);
  if (by === "code") return out.sort(tie);
  const key = by === "close" ? "close_amt" : by === "out" ? "out_amt" : "in_amt";
  return out.sort((a, b) => Math.abs(b[key]) - Math.abs(a[key]) || tie(a, b));
}

/* ── 엑셀 ─────────────────────────────────────────────────────── */

export function ledgerSheetRows(rows: StockLedgerRow[]): Record<string, string | number>[] {
  return rows.map((r) => ({
    지점: r.branch,
    부품번호: r.part_code,
    부품명: r.part_name ?? "",
    기초수량: r.open_qty, 기초금액: r.open_amt,
    매입수량: r.in_qty, 매입금액: r.in_amt,
    출고수량: r.out_qty, 출고금액: r.out_amt,
    "재고기계 수리수량": r.mach_qty, "재고기계 수리금액": r.mach_amt,
    이동수량: r.move_qty, 이동금액: r.move_amt,
    조정수량: r.adj_qty, 조정금액: r.adj_amt,
    기말수량: r.close_qty, 기말금액: r.close_amt,
    이동평균단가: r.avg_cost ?? "",
    "지금 단가 기준": r.avg_cost ? basisLabel(r.basis) : "",
    단가보정: r.reval_amt,
  }));
}

export function totalsSheetRows(t: StockTotals, from: string, to: string, branch: string): Record<string, string | number>[] {
  return [
    { 항목: "기간", 수량: "", 금액: `${from} ~ ${to}` },
    { 항목: "지점", 수량: "", 금액: branch },
    { 항목: "기초 재고", 수량: t.open_qty, 금액: t.open_amt },
    { 항목: "매입 (입고 − 매입 반품)", 수량: t.in_qty, 금액: t.in_amt },
    { 항목: "출고 (판매·수리·거래 입력, 매출원가)", 수량: t.out_qty, 금액: t.out_amt },
    { 항목: "재고 기계 수리에 쓴 부품 (그 기계의 원가)", 수량: t.mach_qty, 금액: t.mach_amt },
    { 항목: "창고 이동 (지점 사이)", 수량: t.move_qty, 금액: t.move_amt },
    { 항목: "조정 (재고 수정·실사·새 부품·삭제)", 수량: t.adj_qty, 금액: t.adj_amt },
    { 항목: "기말 재고", 수량: t.close_qty, 금액: t.close_amt },
    { 항목: "단가 보정", 수량: "", 금액: t.reval_amt },
    { 항목: "단가 모르는 부품 (0원으로 잡힘)", 수량: t.noCost, 금액: "" },
    { 항목: "단가 기준 모르는 부품 (공급가인지 부가세 포함인지)", 수량: t.noBasis, 금액: t.noBasisAmt },
  ];
}

export function moveSheetRows(moves: StockMove[]): Record<string, string | number>[] {
  return moves.map((m) => ({
    날짜: m.move_date,
    지점: m.branch,
    종류: kindLabel(m.kind, m.op),
    칸: m.grp,
    수량: m.qty,
    단가: m.cost ?? "",
    금액: m.amount,
    남은수량: m.qty_after,
    평균단가: m.avg_after ?? "",
    사유: m.reason ?? "",
    한사람: m.actor_name ?? "",
  }));
}
