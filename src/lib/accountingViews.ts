/**
 * 세무·마감의 전표·월 손익·부가세 집계를 표로 보여 줄 때의 줄 만들기 (화면 모양만; 셈은 profitLoss.ts · vatSummary.ts 그대로).
 * 모르는 값은 0 이 아니라 「모름」 글로 넣어 인쇄·엑셀에서도 0 으로 보이지 않게 한다.
 */
import { TAX_TYPE_LABEL, TAX_TYPES } from "./taxType";
import type { Pl, PlBlock } from "./profitLoss";
import { VAT_PERIODS, vatPeriodRange, type Amt, type VatMonth, type VatPeriodKey, type VatSummary } from "./vatSummary";

const pad = (n: number) => String(n).padStart(2, "0");
const monthEnd = (y: number, m: number) => `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;

/** 월 손익의 기간: 달 단위로만 셈하므로 고른 날짜를 그 달의 첫날·끝날로 넓힌다 */
export type MonthSpan = {
  from: string; to: string;
  /** 고른 날짜가 달 중간이라 넓혔는가 */
  snapped: boolean;
  months: number;
  /** month = 한 달, ytd = 1월부터 그 달까지, span = 그 밖의 여러 달 */
  mode: "month" | "ytd" | "span";
  /** 끝 달 (YYYY-MM) */
  ym: string;
};
export function monthSpan(from: string, to: string): MonthSpan {
  const fy = Number(from.slice(0, 4)), fm = Number(from.slice(5, 7)), ty = Number(to.slice(0, 4)), tm = Number(to.slice(5, 7));
  const f = `${fy}-${pad(fm)}-01`, t = monthEnd(ty, tm), months = (ty - fy) * 12 + tm - fm + 1;
  return { from: f, to: t, snapped: f !== from || t !== to, months, mode: months === 1 ? "month" : fy === ty && fm === 1 ? "ytd" : "span", ym: to.slice(0, 7) };
}
/** 「한 달」「1월부터」를 눌렀을 때의 기간: 끝 달은 그대로 두고 시작만 바꾼다 */
export function spanFor(mode: "month" | "ytd", to: string): [string, string] {
  const s = monthSpan(to, to);
  return [mode === "ytd" ? `${to.slice(0, 4)}-01-01` : s.from, s.to];
}
/** 큰 숫자 위에 적는 기간 이름: 「12월」 「2026년 1월부터 12월까지」 「2026년 7월 ~ 9월」 */
export function spanName(s: MonthSpan): string {
  const y = s.to.slice(0, 4), m = Number(s.to.slice(5, 7)), fy = s.from.slice(0, 4), fm = Number(s.from.slice(5, 7));
  if (s.mode === "month") return `${m}월`;
  if (s.mode === "ytd") return `${y}년 1월부터 ${m}월까지`;
  return `${fy}년 ${fm}월 ~ ${fy === y ? "" : `${y}년 `}${m}월`;
}

/** 월 손익을 표 한 장으로 (인쇄·엑셀). v·was 가 글이면 모르는 값 */
export type PlRow = { id: string; label: string; code: string; kind?: "sub" | "total"; depth: number; v: number | string | null; was: number | string | null; memo: string };
export function plFlatRows(pl: Pl, old: Pl | null, opts: { noPay: boolean }): PlRow[] {
  const out: PlRow[] = [], costUnknown = pl.mj || pl.noCost, oldCostUnknown = !!old && (old.mj || old.noCost);
  const block = (b: PlBlock, o: PlBlock | undefined, minus: boolean, unknown?: string, wasUnknown?: boolean) => {
    out.push({ id: `b:${b.key}`, label: `${minus ? "− " : ""}${b.label}`, code: "", kind: "sub", depth: 0, v: unknown ?? b.total, was: wasUnknown ? "모름" : o ? o.total : null, memo: "" });
    if (unknown) return;
    for (const l of b.lines) out.push({ id: `l:${b.key}:${l.key}`, label: l.label, code: `${l.code} ${l.account}`.trim(), depth: 1, v: l.amount, was: wasUnknown ? null : o ? o.lines.find((x) => x.key === l.key)?.amount ?? 0 : null, memo: l.sure ? "" : "계정 세무사 확인 전" });
  };
  const total = (id: string, label: string, v: number | null, was: number | null | undefined, memo: string) => out.push({ id, label: `= ${label}`, code: "", kind: "total", depth: 0, v: v ?? "모름", was: !old ? null : was ?? "모름", memo });
  const b = pl.blocks, o = old?.blocks;
  block(b.sales, o?.sales, false);
  block(b.cogs, o?.cogs, true, costUnknown ? "모름" : undefined, oldCostUnknown);
  total("gross", "남은 돈", pl.gross, old?.gross, "판 돈에서 물건 값을 뺀 돈");
  block(b.pay, o?.pay, true, opts.noPay && !b.pay.lines.length ? "아직 없음" : undefined);
  block(b.cost, o?.cost, true);
  if (b.other_in.lines.length) block(b.other_in, o?.other_in, false);
  if (b.other_out.lines.length) block(b.other_out, o?.other_out, true);
  total("net", "번 돈", pl.net, old?.net, "세금 내기 전");
  return out;
}

/** 날짜 둘이 부가세 기간(1기·2기·예정·확정·한 해) 가운데 하나와 꼭 맞으면 그것. 반기·한 해를 분기보다 먼저 본다 */
export function vatPeriodOf(from: string, to: string): { year: number; key: VatPeriodKey } | null {
  const year = Number(from.slice(0, 4));
  for (const key of VAT_PERIODS) { const [f, t] = vatPeriodRange(year, key); if (f === from && t === to) return { year, key }; }
  return null;
}

/** 부가세 집계의 「구분별」 표 한 줄. 묶음 머리는 숫자가 없다(null) */
export type VatRow = { id: string; label: string; kind?: "group" | "sub"; n: number | null; supply: number | null; vat: number | null; total: number | null; memo: string };
export function vatSplitRows(s: VatSummary): VatRow[] {
  const head = (id: string, label: string): VatRow => ({ id, label, kind: "group", n: null, supply: null, vat: null, total: null, memo: "" });
  const row = (id: string, label: string, a: Amt, o: { sub?: boolean; sign?: number; memo?: string } = {}): VatRow => { const g = o.sign ?? 1; return { id, label, kind: o.sub ? "sub" : undefined, n: a.n, supply: g * a.supply, vat: g * a.vat, total: g * a.total, memo: o.memo ?? "" }; };
  const p = s.purchases, e = s.expenses;
  return [
    head("sales", "매출"),
    ...TAX_TYPES.map((t) => row(`sales:${t}`, TAX_TYPE_LABEL[t], s.sales[t])),
    row("sales:all", "매출 합계", s.salesAll, { sub: true }),
    head("buy", "매입"),
    row("buy:deduct", "계산서 받음·카드", p.deduct),
    row("buy:pending", "아직 계산서가 없는 것", p.pending, { memo: "매입세액에 안 넣음" }),
    ...(p.returns.n > 0 ? [row("buy:returns", "반품 (빼기)", p.returns, { sign: -1 })] : []),
    row("buy:net", "매입 합계", p.net, { sub: true }),
    head("exp", "지출 (매입 전표 밖)"),
    row("exp:all", "지출", { n: e.n, supply: e.amount - e.vat, vat: e.vat, total: e.amount }, { memo: e.nNoVat ? `부가세 안 적힌 지출 ${e.nNoVat}건` : "" }),
  ];
}
/** 달별 표의 합계줄 */
export function vatMonthTotals(rows: VatMonth[]): Omit<VatMonth, "ym"> {
  const t = { salesSupply: 0, salesVat: 0, zeroSales: 0, exemptSales: 0, purchaseSupply: 0, purchaseVat: 0, pendingVat: 0, expenseVat: 0, payable: 0 };
  for (const m of rows) for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += m[k];
  return t;
}

/** 줄(이름 → 값) 목록을 엑셀 시트 한 장으로: 머리글은 첫 줄의 열쇠, 숫자 칸은 숫자 그대로 */
export type CellSheet = { name: string; cells: (string | number | null)[][]; headRow: number; numCols: number[]; widths: number[] };
export function rowsSheet(name: string, rows: Record<string, string | number | null | undefined>[], widths: number[] = []): CellSheet {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cells = [keys, ...rows.map((r) => keys.map((k) => r[k] ?? null))];
  return { name, cells, headRow: 0, numCols: keys.flatMap((k, j) => (rows.some((r) => typeof r[k] === "number") ? [j] : [])), widths: keys.map((k, j) => widths[j] ?? Math.min(40, Math.max(10, k.length * 2 + 2))) };
}
