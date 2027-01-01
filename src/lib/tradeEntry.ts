/**
 * 매입매출전표입력의 규칙. 화면 없이 셈만 한다 (화면: components/ledger/TradeBoard.tsx).
 * 위 = 부가세 칸(일·거래처·유형·품명·수량·단가·공급가액·부가세·합계·전자·분개), 아래 = 그 전표의 분개. 저장은 gl_manual_save 에 vat 를 실어 보낸다.
 * 판매·매입·지출 화면이 만든 거래는 이미 장부에 있다. 여기에는 그 화면에 없는 것만 적고, 같은 거래처·같은 금액이 7일 안에 있으면 저장 전에 알린다.
 */
import type { Chart } from "./chart";
import { dateOf, linesOf, newRow, sheetTotals, type SheetRow } from "./entrySheet";
import type { ManualSave, ManualStatus, ManualVat, ManualVoucher, TradeRow, VatPay } from "./ledgerBooks";
import { defaultPay, splitGross, tradeType, vatOf, vatProblems, vatSide, vatType } from "./vatTypes";
import { actionsOf, draftProblems, type Can, type EntryCtx, type SaveMode } from "./voucherEntry";

export type TradeForm = {
  key: string; id: string | null; rev: number | null; no: number | null; status: ManualStatus | "new"; day: number; partner: string; bizno: string; type: string; item: string;
  qty: number | null; price: number | null; supply: number; vat: number; e: boolean; pay: VatPay; nd: string | null; branch: string; memo: string;
  /** 아래 분개 */ rows: SheetRow[]; /** 사람이 분개를 손댔다: 위를 고쳐도 다시 만들지 않는다 */ custom: boolean; lock: string | null;
};
let seq = 0;
export const newTrade = (day: number, over: Partial<TradeForm> = {}): TradeForm => ({ key: `t${++seq}`, id: null, rev: null, no: null, status: "new", day, partner: "", bizno: "", type: "", item: "", qty: null, price: null, supply: 0, vat: 0, e: false, pay: "credit", nd: null, branch: "", memo: "", rows: [], custom: false, lock: null, ...over });
export const tradeTotal = (f: Pick<TradeForm, "supply" | "vat">) => f.supply + f.vat;
export const isBlankTrade = (f: TradeForm) => !f.partner.trim() && !f.type && !f.item.trim() && !f.supply && !f.vat && f.qty === null && f.price === null;

/* ── 칸을 고칠 때 ─────────────────────────────────────────── */
/** 유형을 고르면 부가세를 다시 셈하고, 분개유형의 처음 값을 정한다 (카드 유형은 카드). 54 가 아니면 까닭을 지운다 */
export function withType(f: TradeForm, code: string): TradeForm {
  const was = vatType(f.type), t = vatType(code);
  if (!t) return { ...f, type: code };
  return { ...f, type: code, vat: vatOf(code, f.supply), pay: !was || defaultPay(f.type) === f.pay ? defaultPay(code) : f.pay, nd: code === "54" ? f.nd : null, custom: false };
}
/** 공급가액을 적으면 부가세가 따라온다. 건별(14)은 부가세가 든 금액을 적은 것으로 보고 나눈다 */
export function withSupply(f: TradeForm, n: number): TradeForm {
  if (vatType(f.type)?.gross) { const s = splitGross(f.type, n); return { ...f, supply: s.supply, vat: s.vat, custom: false }; }
  return { ...f, supply: n, vat: vatOf(f.type, n), custom: false };
}
/** 수량 × 단가 → 공급가액 (둘 다 있을 때만). 공급가액을 이미 손으로 적었어도 수량·단가를 고치면 다시 셈한다 */
export function withQtyPrice(f: TradeForm, over: { qty?: number | null; price?: number | null }): TradeForm {
  const next = { ...f, ...over };
  return next.qty !== null && next.price !== null ? withSupply(next, Math.round(next.qty * next.price)) : next;
}

/* ── 분개 만들기 ─────────────────────────────────────────── */
export type TradeAccounts = { cash: string; recv: string; payable: string; cardIn: string; cardOut: string; vatOut: string; vatIn: string; sale: string; buy: string };
/** 분개에 쓰는 계정 번호. 계정 대응(세무·마감)을 바꿨으면 그 번호를 따른다 */
export function tradeAccounts(chart: Chart, base: { sale?: string; buy?: string } = {}): TradeAccounts {
  const c = (key: string, std: string) => chart.codeOf(key) || std;
  return { cash: c("cash", "101"), recv: c("receivable", "108"), payable: c("payable", "251"), cardIn: c("card_receipt", "120"), cardOut: c("accrued", "253"), vatOut: c("vat_received", "255"), vatIn: c("vat_paid", "135"),
    sale: base.sale && chart.byCode.has(base.sale) ? base.sale : c("sales_goods", "401"), buy: base.buy && chart.byCode.has(base.buy) ? base.buy : c("inventory", "146") };
}
/**
 * 위에 적은 것으로 분개를 만든다. 첫 줄이 기본계정(매출·매입 계정: 사람이 바꿀 수 있다), 다음이 부가세, 마지막이 상대 계정.
 * 현금 101, 외상 108/251, 카드 120/253. 혼합은 상대 계정을 비워 둔다. 54 불공(또는 까닭이 있는 매입)은 부가세를 원가에 넣고 부가세대급금 줄을 만들지 않는다.
 * 금액이 음수(반품·취소)면 차변과 대변을 바꿔 적는다.
 */
export function tradeRows(f: TradeForm, a: TradeAccounts, keep?: SheetRow[]): SheetRow[] {
  const side = vatSide(f.type);
  if (!side || !f.supply) return [];
  const sale = side === "sale", neg = f.supply < 0, abs = Math.abs, noDeduct = !sale && (f.type === "54" || !!f.nd);
  const D = (neg ? 4 : 3) as 3 | 4, C = (neg ? 3 : 4) as 3 | 4, total = abs(tradeTotal(f)), memo = [f.item.trim(), f.qty !== null && f.price !== null ? `${f.qty}×${f.price.toLocaleString("ko-KR")}` : ""].filter(Boolean).join(" ");
  const baseCode = keep?.[0]?.code || (sale ? a.sale : a.buy), row = (g: 3 | 4, code: string, amount: number) => newRow(g, { code, partner: f.partner.trim(), memo, amount });
  const rows = [row(sale ? C : D, baseCode, noDeduct ? total : abs(f.supply))];
  if (f.vat && !noDeduct) rows.push(row(sale ? C : D, sale ? a.vatOut : a.vatIn, abs(f.vat)));
  const counter = f.pay === "cash" ? a.cash : f.pay === "credit" ? (sale ? a.recv : a.payable) : f.pay === "card" ? (sale ? a.cardIn : a.cardOut) : "";
  rows.push(row(sale ? D : C, counter, total));
  return rows;
}
/** 분개의 부가세 계정 금액이 부가세 칸과 같은지 (서버의 HINT gl_vat 와 같은 규칙) */
export function vatLineGap(f: TradeForm, a: TradeAccounts): number {
  const sale = vatSide(f.type) === "sale", acc = sale ? a.vatOut : a.vatIn;
  const inLines = f.rows.filter((r) => r.code === acc).reduce((n, r) => n + ((r.g === 3) === !sale ? r.amount : -r.amount), 0);
  return !sale && (f.type === "54" || f.nd) ? inLines : inLines - f.vat;
}

/* ── 문제 · 저장 ─────────────────────────────────────────── */
export type TradeCol = "day" | "partner" | "type" | "item" | "qty" | "price" | "supply" | "vat" | "e" | "pay";
export const TCOLS: TradeCol[] = ["day", "partner", "type", "item", "qty", "price", "supply", "vat", "e", "pay"];
export type TradeProblem = { text: string; col?: TradeCol; line?: number };
const vatOfForm = (f: TradeForm): ManualVat => ({ type: f.type, item: f.item.trim() || null, qty: f.qty, price: f.price, supply: f.supply, vat: f.vat, total: tradeTotal(f), pay: f.pay, bizno: f.bizno.replace(/\D/g, "") || null, e: f.e, no_deduct: f.type === "54" ? f.nd : null });
/** 저장을 막는 문제. submit = 승인을 올릴 때(분개까지 본다). 쓰는 중은 날짜·유형·금액만 본다 */
export function tradeProblems(f: TradeForm, ym: string, company: string, ctx: EntryCtx, a: TradeAccounts, submit: boolean): TradeProblem[] {
  const out: TradeProblem[] = [], form = { id: f.id, rev: f.rev, d: f.day ? dateOf(ym, f.day) : "", company_id: company, branch: f.branch, memo: "", lines: [{ id: "x", s: "D" as const, code: "", partner: "", memo: "x", amount: 0 }] };
  for (const p of draftProblems(form, ctx)) out.push({ text: p.text, col: p.col === "d" ? "day" : undefined });
  for (const t of vatProblems(vatOfForm(f))) out.push({ text: t, col: /유형|까닭/.test(t) ? "type" : /공급가액/.test(t) ? "supply" : "vat" });
  const biz = f.bizno.replace(/\D/g, "");
  if (biz && biz.length !== 10) out.push({ text: biz.length === 13 ? "주민등록번호는 적을 수 없어요. 사업자등록번호 10자리만 적어요" : "사업자등록번호는 숫자 10자리예요", col: "partner" });
  if (!submit) return out;
  if (!f.partner.trim()) out.push({ text: "거래처를 적어 주세요. 거래처가 없으면 세금계산서합계표에 들어가지 않아요", col: "partner" });
  const t = sheetTotals(f.rows);
  f.rows.forEach((r, i) => { if (!r.code) out.push({ text: `분개 ${i + 1}번째 줄: 계정을 골라 주세요`, line: i }); else if (!ctx.chart.byCode.has(r.code)) out.push({ text: `분개 ${i + 1}번째 줄: ${r.code}번은 계정과목표에 없어요`, line: i }); if (!r.amount) out.push({ text: `분개 ${i + 1}번째 줄: 금액을 적어 주세요`, line: i }); });
  if (!f.rows.length) out.push({ text: "분개가 없어요. 분개 칸에서 1 현금, 2 외상, 3 혼합, 4 카드를 골라 주세요", col: "pay" });
  else if (t.diff) out.push({ text: `분개의 ${t.diff > 0 ? "대변" : "차변"}이 ${Math.abs(t.diff).toLocaleString("ko-KR")}원 모자라요` });
  const gap = vatLineGap(f, a);
  if (f.rows.length && gap) out.push({ text: f.type === "54" || f.nd ? "공제받지 못하는 매입은 부가세가 원가에 들어가요. 분개에서 부가세대급금 줄을 빼 주세요" : "분개의 부가세 계정 금액이 위의 부가세와 달라요" });
  return out;
}
export function tradePayload(f: TradeForm, ym: string, company: string, mode: SaveMode, clientKey?: string): ManualSave {
  return { ...(f.id ? { id: f.id, rev: f.rev ?? undefined } : clientKey ? { client_key: clientKey } : {}), d: dateOf(ym, f.day), company_id: company, branch: f.branch || null, memo: f.memo.trim() || f.item.trim() || null,
    lines: linesOf(f.rows), submit: mode !== "draft", ...(mode === "approve" ? { approve: true } : {}), partner: f.partner.trim() || null, vat: vatOfForm(f) };
}
export const tradeSnap = (f: TradeForm) => JSON.stringify([f.day, f.partner.trim(), f.bizno, f.type, f.item.trim(), f.qty, f.price, f.supply, f.vat, f.e, f.pay, f.nd, f.rows.map((r) => [r.g, r.code, r.partner.trim(), r.memo.trim(), r.amount])]);
/** 저장된 손 전표 → 고치는 모양 */
export function tradeOf(m: ManualVoucher, chart: Chart, can: Can): TradeForm {
  const v = m.vat!, a = actionsOf(m, can);
  return { key: m.id, id: m.id, rev: m.rev, no: m.no, status: m.status, day: Number(m.d.slice(8, 10)), partner: m.partner ?? "", bizno: v.bizno ?? "", type: v.type, item: v.item ?? "", qty: v.qty ?? null, price: v.price ?? null, supply: v.supply, vat: v.vat,
    e: !!v.e, pay: v.pay, nd: v.no_deduct ?? null, branch: m.branch ?? "", memo: m.memo ?? "", rows: m.lines.map((l) => newRow(l.s === "D" ? 3 : 4, { code: l.k ? chart.codeOf(l.k) : "", partner: l.p ?? "", memo: l.m ?? "", amount: Math.round(Number(l.a) || 0) })), custom: true, lock: a.edit ? null : a.why ?? "고칠 수 없는 전표예요" };
}

/* ── 위 표의 줄 ──────────────────────────────────────────── */
export type TradeLine = {
  key: string; d: string; day: number; side: "sale" | "buy"; /** 유형 번호. 전산이 만든 전표는 증빙으로 정한 것 (null = 신고에 들어갈 증빙 없음) */ code: string | null; sure: boolean; why?: string;
  partner: string; bizno: string | null; item: string; qty: number | null; price: number | null; supply: number; vat: number; total: number; e: boolean | null; pay: VatPay | null;
  /** auto = 전산이 만든 것(고치지 못함), manual = 손으로 적은 것 */ kind: "auto" | "manual"; source: string; status: ManualStatus | null; /** 장부에 든 전표 id (아래 분개 칸) */ voucher: string | null; /** 손 전표의 id */ manual: string | null;
  origin_type: string | null; origin_id: string | null;
};
/** 장부에 든 거래(gl_trades)와 아직 승인 안 된 손 전표를 한 표로. 날짜 순, 같은 날은 전산 것이 먼저 */
export function tradeLines(trades: TradeRow[], manuals: ManualVoucher[]): TradeLine[] {
  const out: TradeLine[] = trades.map((r) => {
    const t = tradeType(r), manual = r.kind === "manual";
    return { key: manual && r.origin_id ? r.origin_id : `v:${r.id}`, d: r.d, day: Number(r.d.slice(8, 10)), side: r.side, code: t.code, sure: t.sure, why: t.why, partner: r.partner ?? "", bizno: r.bizno, item: r.item ?? r.memo ?? "", qty: r.qty, price: r.price,
      supply: r.supply, vat: r.vat, total: r.total, e: r.e, pay: r.pay, kind: manual ? "manual" : "auto", source: r.source, status: manual ? "approved" : null, voucher: r.id, manual: manual ? r.origin_id : null, origin_type: r.origin_type, origin_id: r.origin_id };
  });
  const seen = new Set(out.map((l) => l.manual).filter(Boolean));
  for (const m of manuals) {
    if (!m.vat || seen.has(m.id)) continue;
    const v = m.vat;
    out.push({ key: m.id, d: m.d, day: Number(m.d.slice(8, 10)), side: vatSide(v.type) ?? "sale", code: v.type, sure: true, partner: m.partner ?? "", bizno: v.bizno ?? null, item: v.item ?? m.memo ?? "", qty: v.qty ?? null, price: v.price ?? null, supply: v.supply, vat: v.vat, total: v.total,
      e: !!v.e, pay: v.pay, kind: "manual", source: "직접 입력", status: m.status, voucher: null, manual: m.id, origin_type: "gl_manual", origin_id: m.id });
  }
  return out.sort((x, y) => x.d.localeCompare(y.d) || (x.kind === y.kind ? 0 : x.kind === "auto" ? -1 : 1));
}
const flat = (s: string) => s.replace(/주식회사|\(주\)|㈜/g, "").replace(/[\s().,·-]/g, "").toLowerCase();
const dayGap = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
/**
 * 겹침 경고: 같은 거래처(띄어쓰기·(주) 무시), 같은 합계(부호 무시), 7일 안의 거래. 자기 자신은 뺀다.
 * 판매·매입·지출 화면에서 이미 저장한 거래를 여기에 또 적으면 매출·매입이 두 번 잡히기 때문에 저장 전에 보여 준다. 막지는 않는다.
 */
export function tradeOverlaps(f: TradeForm, ym: string, lines: TradeLine[], days = 7): TradeLine[] {
  const who = flat(f.partner), total = Math.abs(tradeTotal(f));
  if (!who || !total || !f.day) return [];
  const d = dateOf(ym, f.day);
  return lines.filter((l) => l.key !== f.key && (!f.id || l.manual !== f.id) && Math.abs(l.total) === total && flat(l.partner) === who && dayGap(l.d, d) <= days);
}
