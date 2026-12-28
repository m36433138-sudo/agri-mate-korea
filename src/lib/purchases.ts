/**
 * 매입관리: 매입 전표(purchases) 하나가 부품 입고 대기·기계(작업기) 재고·지출·거래처 미지급을 함께 맞춘다 (DB create_purchase).
 * 여기는 화면에서 쓰는 계산: 출금이 어느 외상을 갚았는지(오래된 것부터), 거래처 원장, 기간 합계, 등록 칸 계산.
 */
import { vatSplit } from "./printInsuranceEstimate";
import { codeFromDescription, generalPartCode } from "./partReceipts";
import type { ReceiptRead } from "./expenses";

export type PurchaseKind = "parts" | "machine" | "attachment" | "other";
export const PURCHASE_KINDS: PurchaseKind[] = ["parts", "machine", "attachment", "other"];
export const KIND_LABEL: Record<PurchaseKind, string> = { parts: "부품", machine: "기계", attachment: "작업기", other: "기타" };
export const PAY_METHODS = ["외상", "현금", "계좌이체", "카드", "어음", "기타"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
/** 나중에 갚을 돈 (미지급에 들어간다) */
export const isCredit = (m: string | null | undefined) => m === "외상" || m === "어음";
export const SOURCE_LABEL: Record<string, string> = { manual: "직접 등록", yanmar: "얀마 명세서", statement: "명세서 판독", legacy: "예전 명세서" };

export type PurchaseItemRow = {
  id: string; line_no: number; item_kind: "부품" | "기계" | "작업기" | "기타";
  part_code: string | null; name: string; spec?: string | null; quantity: number; unit_price: number; amount: number;
  machine_id?: string | null; catalog_id?: string | null; expense_category?: string | null;
  machines?: { id: string; model_name: string; serial_number: string | null; status: string | null } | null;
};

export type PurchaseRow = {
  id: string; purchase_date: string; vendor_id: string | null; vendor_name: string; business_number?: string | null;
  kind: PurchaseKind; source: string; doc_number: string | null; branch: string | null;
  supply_amount: number | null; vat_amount: number | null; total_amount: number;
  payment_method: string; card_id?: string | null; due_date: string | null; tax_invoice: boolean; statement_balance?: number | null;
  file_path?: string | null; photo_paths: string[]; part_receipt_id?: string | null; expense_group?: string | null;
  owns_expenses?: boolean; memo: string | null; created_at: string;
  /** 단가를 어떻게 적었는지 (비어 있으면 포함) */
  vat_mode?: string | null;
  /** 반품 전표 (금액은 양수로 두고 계산에서 뺀다), 어느 매입의 반품인지 */
  is_return?: boolean; return_of?: string | null;
  purchase_items?: PurchaseItemRow[];
  part_receipts?: {
    status: string; branch?: string | null;
    /** 입고 처리한 줄 (반품은 실제로 받은 수량까지만) */
    part_receipt_items?: { part_code: string | null; received_qty: number | null; status: string }[] | null;
  } | null;
};

export type VendorPaymentRow = {
  id: string; vendor_id: string; paid_date: string; amount: number; method: string | null; bank_account?: string | null;
  notes: string | null; photo_paths?: string[] | null; created_at?: string;
};

export type VendorInfo = { id: string; name: string; opening_balance?: number | null; opening_date?: string | null; business_number?: string | null; phone?: string | null };

const byDate = <T extends { created_at?: string | null }>(d: (x: T) => string) => (a: T, b: T) =>
  d(a).localeCompare(d(b)) || (a.created_at ?? "").localeCompare(b.created_at ?? "");

export type Allocation = { paid: number; remaining: number; state: "미지급" | "일부" | "완납" };

/**
 * 거래처마다 출금을 오래된 빚부터 채운다: 먼저 기초 잔액, 그다음 외상·어음 매입을 날짜순으로.
 * (기초 기준일 이전 매입·출금은 기초 잔액에 이미 들어 있어 뺀다)
 */
export function allocatePayments(vendors: VendorInfo[], purchases: PurchaseRow[], payments: VendorPaymentRow[]): Map<string, Allocation> {
  const out = new Map<string, Allocation>();
  const vById = new Map(vendors.map((v) => [v.id, v]));
  const after = (vid: string | null, date: string) => { const od = vid ? vById.get(vid)?.opening_date : null; return !od || date > od; };
  const credit = purchases.filter((p) => isCredit(p.payment_method) && p.vendor_id && after(p.vendor_id, p.purchase_date));
  const groups = new Map<string, PurchaseRow[]>();
  for (const p of credit) if (!p.is_return) groups.set(p.vendor_id!, [...(groups.get(p.vendor_id!) ?? []), p]);
  const paidBy = new Map<string, number>();
  for (const x of payments) if (after(x.vendor_id, x.paid_date)) paidBy.set(x.vendor_id, (paidBy.get(x.vendor_id) ?? 0) + Number(x.amount || 0));
  // 외상으로 정산한 반품은 그만큼 갚은 것과 같다
  for (const r of credit) if (r.is_return) paidBy.set(r.vendor_id!, (paidBy.get(r.vendor_id!) ?? 0) + Number(r.total_amount || 0));
  for (const [vid, list] of groups) {
    let left = (paidBy.get(vid) ?? 0) - Math.max(0, Number(vById.get(vid)?.opening_balance ?? 0));
    for (const p of [...list].sort(byDate((r) => r.purchase_date))) {
      const amt = Number(p.total_amount || 0);
      const paid = Math.max(0, Math.min(amt, left));
      left -= paid;
      out.set(p.id, { paid, remaining: amt - paid, state: paid >= amt ? "완납" : paid > 0 ? "일부" : "미지급" });
    }
  }
  return out;
}

/** 반품은 마이너스로 센다 */
export const signedTotal = (p: Pick<PurchaseRow, "total_amount" | "is_return">) => (p.is_return ? -1 : 1) * Number(p.total_amount || 0);

/** 거래처 미지급 = 기초 + 외상·어음 매입 − 외상 반품 − 출금 (기준일 뒤만) */
export function vendorBalance(v: VendorInfo, purchases: PurchaseRow[], payments: VendorPaymentRow[]) {
  const od = v.opening_date;
  const credit = purchases.filter((p) => p.vendor_id === v.id && isCredit(p.payment_method) && (!od || p.purchase_date > od));
  const pays = payments.filter((x) => x.vendor_id === v.id && (!od || x.paid_date > od));
  const purchased = credit.filter((p) => !p.is_return).reduce((s, p) => s + Number(p.total_amount || 0), 0);
  const returned = credit.filter((p) => p.is_return).reduce((s, p) => s + Number(p.total_amount || 0), 0);
  const paid = pays.reduce((s, x) => s + Number(x.amount || 0), 0);
  return { purchased, returned, paid, balance: Number(v.opening_balance ?? 0) + purchased - returned - paid, lastPaid: pays.map((x) => x.paid_date).sort().pop() ?? null };
}

/**
 * 외상·어음 매입을 「계좌이체·현금·카드」로 바꿔도 되는지. 이미 출금 기록으로 갚은 매입이면 안 된다:
 * 매입은 미지급에서 빠지는데 출금은 그대로 남아 같은 돈이 두 번 빠진다.
 */
export function payChangeProblem(p: Pick<PurchaseRow, "id" | "payment_method" | "is_return">, next: string, alloc: Map<string, Allocation>): string | null {
  if (p.is_return || !isCredit(p.payment_method) || isCredit(next)) return null;
  const paid = alloc.get(p.id)?.paid ?? 0;
  if (paid <= 0) return null;
  return `이미 출금 ${Math.round(paid).toLocaleString("ko-KR")}원으로 갚은 매입이에요. 「${next}」로 바꾸면 같은 돈이 두 번 빠져 미지급이 틀려져요. 「${p.payment_method}」 그대로 두면 목록에 「완납」으로 나와요.`;
}

/**
 * 업체 명세서에 찍힌 잔액과 「그날까지」 우리 계산을 견준다 (명세서 뒤에 보낸 돈 때문에 틀려 보이지 않게).
 * 같은 날 명세서가 여러 장이면 마지막 장 = 잔액이 가장 큰 것.
 */
export function printedBalance(v: VendorInfo, purchases: PurchaseRow[], payments: VendorPaymentRow[]): { date: string; printed: number; ours: number; diff: number } | null {
  const mine = purchases.filter((p) => p.vendor_id === v.id && !p.is_return && p.statement_balance != null && (!v.opening_date || p.purchase_date > v.opening_date));
  if (!mine.length) return null;
  const date = mine.map((p) => p.purchase_date).sort().pop()!;
  const printed = Math.max(...mine.filter((p) => p.purchase_date === date).map((p) => Number(p.statement_balance)));
  // 그날 「계좌이체」로 바로 낸 매입도 명세서를 뗄 때는 남은 돈에 들어 있다
  const paidNow = purchases.filter((p) => p.vendor_id === v.id && !p.is_return && p.purchase_date === date && !isCredit(p.payment_method)).reduce((s, p) => s + Number(p.total_amount || 0), 0);
  // 같은 날 보낸 돈은 명세서보다 먼저일 수도 나중일 수도 있어 더 잘 맞는 쪽으로 본다
  const until = (pays: VendorPaymentRow[]) => vendorBalance(v, purchases.filter((p) => p.purchase_date <= date), pays).balance;
  const [ours] = [until(payments.filter((x) => x.paid_date < date)) + paidNow, until(payments.filter((x) => x.paid_date <= date))]
    .sort((a, b) => Math.abs(printed - a) - Math.abs(printed - b));
  return { date, printed, ours, diff: printed - ours };
}

/** 같은 거래처·같은 날·같은 금액으로 이미 있는 매입 (같은 명세서를 두 번 올렸는지) */
export function samePurchases(all: PurchaseRow[], x: { vendorId: string | null; vendorName: string; date: string; total: number }): PurchaseRow[] {
  const name = x.vendorName.trim().toLowerCase();
  if (!x.total || !name) return [];
  return all.filter((p) => !p.is_return && p.purchase_date === x.date && Math.abs(Number(p.total_amount) - x.total) <= 10
    && (x.vendorId ? p.vendor_id === x.vendorId : p.vendor_name.trim().toLowerCase() === name));
}

export type PayBadge = { label: string; tone: "credit" | "partial" | "done" | "paid" | "late" | "return"; overdue: boolean; remaining: number };

/** 목록 배지: 즉시 결제 / 미지급 / 일부 남음 / 완납 / 결제일 지남 */
export function payBadge(p: Pick<PurchaseRow, "id" | "payment_method" | "due_date" | "total_amount" | "is_return">, alloc: Map<string, Allocation>, today: string): PayBadge {
  if (p.is_return) return { label: isCredit(p.payment_method) ? "반품 · 미지급에서 뺌" : "반품 · 돌려받음", tone: "return", overdue: false, remaining: 0 };
  if (!isCredit(p.payment_method)) return { label: p.payment_method === "기타" ? "결제 완료" : `${p.payment_method} 결제`, tone: "paid", overdue: false, remaining: 0 };
  const a = alloc.get(p.id) ?? { paid: 0, remaining: Number(p.total_amount || 0), state: "미지급" as const };
  const overdue = a.remaining > 0 && !!p.due_date && p.due_date < today;
  if (a.state === "완납") return { label: "완납", tone: "done", overdue: false, remaining: 0 };
  if (overdue) return { label: "결제일 지남", tone: "late", overdue, remaining: a.remaining };
  return { label: a.state === "일부" ? "일부 남음" : p.payment_method === "어음" ? "어음" : "외상", tone: a.state === "일부" ? "partial" : "credit", overdue, remaining: a.remaining };
}

export type LedgerLine = { date: string; kind: "기초" | "매입" | "출금" | "반품" | "환불"; text: string; purchase: number; payment: number; balance: number; ref?: string };

/**
 * 거래처 원장: 기초 → 매입(외상·어음은 잔액에 더하고, 현금·카드 등은 같은 날 출금으로 바로 뺀다) → 출금. 날짜순 누적 잔액.
 */
export function vendorLedger(v: VendorInfo, purchases: PurchaseRow[], payments: VendorPaymentRow[]): LedgerLine[] {
  const od = v.opening_date ?? null;
  type Ev = { date: string; at: string; order: number; line: Omit<LedgerLine, "balance"> };
  const ev: Ev[] = [];
  for (const p of purchases) {
    if (p.vendor_id !== v.id || (od && p.purchase_date <= od)) continue;
    const t = purchaseTitle(p.purchase_items ?? [], p.kind);
    const amt = Number(p.total_amount || 0);
    if (p.is_return) {
      // 반품: 매입을 빼고, 돈으로 돌려받았으면 같은 날 출금도 되돌린다
      ev.push({ date: p.purchase_date, at: p.created_at, order: 0, line: { date: p.purchase_date, kind: "반품", text: [KIND_LABEL[p.kind], t, p.doc_number].filter(Boolean).join(" · "), purchase: -amt, payment: 0, ref: p.id } });
      if (!isCredit(p.payment_method)) {
        ev.push({ date: p.purchase_date, at: p.created_at, order: 1, line: { date: p.purchase_date, kind: "환불", text: `${p.payment_method === "기타" ? "돌려받음" : p.payment_method}으로 돌려받음`, purchase: 0, payment: -amt, ref: p.id } });
      }
      continue;
    }
    ev.push({ date: p.purchase_date, at: p.created_at, order: 0, line: { date: p.purchase_date, kind: "매입", text: [KIND_LABEL[p.kind], t, p.doc_number].filter(Boolean).join(" · "), purchase: amt, payment: 0, ref: p.id } });
    if (!isCredit(p.payment_method)) {
      ev.push({ date: p.purchase_date, at: p.created_at, order: 1, line: { date: p.purchase_date, kind: "출금", text: `${p.payment_method === "기타" ? "결제 완료" : p.payment_method} (바로 결제)`, purchase: 0, payment: amt, ref: p.id } });
    }
  }
  for (const x of payments) {
    if (x.vendor_id !== v.id || (od && x.paid_date <= od)) continue;
    ev.push({ date: x.paid_date, at: x.created_at ?? "", order: 2, line: { date: x.paid_date, kind: "출금", text: [x.method || "출금", x.bank_account, x.notes].filter(Boolean).join(" · "), purchase: 0, payment: Number(x.amount || 0), ref: x.id } });
  }
  ev.sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at) || a.order - b.order);
  let bal = Number(v.opening_balance ?? 0);
  const lines: LedgerLine[] = [{ date: od ?? "", kind: "기초", text: od ? `${od} 기준 기초 잔액` : "기초 잔액", purchase: 0, payment: 0, balance: bal }];
  for (const e of ev) {
    bal += e.line.purchase - e.line.payment;
    lines.push({ ...e.line, balance: bal });
  }
  return lines;
}

/** 「써레 안전핀 외 2」 */
export function purchaseTitle(items: Pick<PurchaseItemRow, "name" | "part_code" | "item_kind">[], kind: PurchaseKind): string {
  const main = items.filter((i) => i.item_kind !== "기타" || kind === "other");
  const list = main.length ? main : items;
  if (!list.length) return KIND_LABEL[kind];
  const first = list[0].name || list[0].part_code || KIND_LABEL[kind];
  return list.length > 1 ? `${first} 외 ${list.length - 1}` : first;
}

/** 기간 합계: 종류별·거래처별, 외상, 계산서 안 받은 것 */
export function summarize(rows: PurchaseRow[]) {
  const total = rows.reduce((s, r) => s + signedTotal(r), 0);
  const credit = rows.filter((r) => isCredit(r.payment_method)).reduce((s, r) => s + signedTotal(r), 0);
  const returns = rows.filter((r) => r.is_return).reduce((s, r) => s + Number(r.total_amount || 0), 0);
  const vat = rows.reduce((s, r) => s + (r.is_return ? -1 : 1) * Number(r.vat_amount ?? vatSplit(Number(r.total_amount || 0)).vat), 0);
  const byKind = new Map<PurchaseKind, { amount: number; count: number }>();
  const byVendor = new Map<string, { amount: number; count: number }>();
  for (const r of rows) {
    const k = byKind.get(r.kind) ?? { amount: 0, count: 0 };
    k.amount += signedTotal(r); k.count += 1; byKind.set(r.kind, k);
    const v = byVendor.get(r.vendor_name) ?? { amount: 0, count: 0 };
    v.amount += signedTotal(r); v.count += 1; byVendor.set(r.vendor_name, v);
  }
  return {
    total, credit, vat, supply: total - vat, count: rows.length, returns, returnCount: rows.filter((r) => r.is_return).length,
    taxMissing: rows.filter((r) => !r.is_return && !r.tax_invoice && Number(r.total_amount) > 0).length,
    byKind: PURCHASE_KINDS.filter((k) => byKind.has(k)).map((k) => ({ kind: k, ...byKind.get(k)! })),
    byVendor: [...byVendor.entries()].map(([vendor, v]) => ({ vendor, ...v })).sort((a, b) => b.amount - a.amount),
  };
}

/** 결제 예정: 아직 남은 외상 중 결제일이 지났거나 days일 안에 오는 것 (지난 것 먼저) */
export function dueSoon(rows: PurchaseRow[], alloc: Map<string, Allocation>, today: string, days = 14) {
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  return rows
    .filter((r) => !r.is_return && isCredit(r.payment_method) && r.due_date && r.due_date <= until && (alloc.get(r.id)?.remaining ?? Number(r.total_amount)) > 0)
    .map((r) => ({ ...r, remaining: alloc.get(r.id)?.remaining ?? Number(r.total_amount), overdue: r.due_date! < today }))
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!));
}

/** 결제 예정일 빠른 선택: 이달 말 / 다음 달 10일 / 다음 달 말 */
export function dueChoices(today: string): { label: string; date: string }[] {
  const [y, m] = today.split("-").map(Number);
  const last = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10); // mm: 1~12
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return [
    { label: "이달 말", date: last(y, m) },
    { label: "다음 달 10일", date: `${ny}-${String(nm).padStart(2, "0")}-10` },
    { label: "다음 달 말", date: last(ny, nm) },
  ];
}

// ───────── 등록 칸 ─────────

export type DraftItem = {
  key: string;
  item_kind: "부품" | "기계" | "작업기" | "기타";
  part_code: string;
  name: string;
  spec: string;
  quantity: number;
  unit_price: number;
  serials: string[];
  manufacturer: string;
  classification: string;
  machine_type: string;
  catalog_id: string | null;
  expense_category: string;
};

export const newDraftItem = (kind: PurchaseKind, patch: Partial<DraftItem> = {}): DraftItem => ({
  key: Math.random().toString(36).slice(2, 10),
  item_kind: kind === "parts" ? "부품" : kind === "machine" ? "기계" : kind === "attachment" ? "작업기" : "기타",
  part_code: "", name: "", spec: "", quantity: 1, unit_price: 0, serials: [], manufacturer: kind === "machine" ? "얀마" : "", classification: kind === "machine" ? "농업용트랙터" : "기타",
  machine_type: "새기계", catalog_id: null, expense_category: "기타", ...patch,
});

export const lineAmount = (i: Pick<DraftItem, "quantity" | "unit_price">) => Math.round((Number(i.quantity) || 0) * (Number(i.unit_price) || 0));

/** 매입 단가를 어떻게 적었는지. 비어 있는 예전 매입은 「포함」으로 본다 (SQL purchases.vat_mode 와 같은 값) */
export type VatMode = "포함" | "별도" | "면세" | "영세";
export const VAT_MODES: { value: VatMode; label: string; hint: string }[] = [
  { value: "포함", label: "부가세 포함", hint: "적은 단가에 부가세가 들어 있어요" },
  { value: "별도", label: "부가세 별도", hint: "적은 단가에 10%를 더해요" },
  { value: "면세", label: "면세", hint: "부가세 없는 계산서예요" },
  { value: "영세", label: "영세율", hint: "부가세 0% 세금계산서예요" },
];
export const vatModeOf = (m: string | null | undefined): VatMode => (m === "별도" || m === "면세" || m === "영세" ? m : "포함");
export const vatModeLabel = (m: string | null | undefined) => VAT_MODES.find((x) => x.value === vatModeOf(m))!.label;

/** 적은 금액 합계 → 공급가액·부가세·합계 (set_purchase_vat_mode 와 같은 계산) */
export function vatTotals(sum: number, mode: VatMode) {
  if (mode === "별도") { const vat = Math.round(sum * 0.1); return { supply: sum, vat, total: sum + vat }; }
  if (mode === "면세" || mode === "영세") return { supply: sum, vat: 0, total: sum };
  const { supply, vat } = vatSplit(sum);
  return { supply, vat, total: sum };
}

/** 부가세 별도면 합계에 10%를 얹고, 면세·영세면 부가세가 없다. 합계는 원 단위 (예전 호출: true = 별도, false = 포함) */
export function draftTotals(items: DraftItem[], mode: VatMode | boolean) {
  const m: VatMode = mode === true ? "별도" : mode === false ? "포함" : mode;
  return vatTotals(items.reduce((s, i) => s + lineAmount(i), 0), m);
}

/** 저장한 매입의 부가세 구분을 바꾸면 합계가 어떻게 되는지 (SQL set_purchase_vat_mode 와 같은 규칙: 적은 금액은 그대로) */
export function revatPurchase(p: { total_amount: number; supply_amount: number | null; vat_mode?: string | null }, to: VatMode) {
  const from = vatModeOf(p.vat_mode);
  const base = from === "별도" ? (p.supply_amount ?? Math.round(Number(p.total_amount) / 1.1)) : Number(p.total_amount);
  return { from, ...vatTotals(base, to) };
}
/** 저장한 줄 단가 → 새 구분의 줄 단가 (별도면 저장 단가가 적은 단가 × 1.1) */
export function revatUnit(unit: number, from: VatMode, to: VatMode) {
  const entered = from === "별도" ? Math.round(unit / 1.1) : unit;
  return to === "별도" ? Math.round(entered * 1.1) : entered;
}

/**
 * 영수증에서 읽은 지출 줄에 부가세 구분을 입힌다 (지출 관리 → 부품 매입). 지출은 실제로 낸 금액이라 별도면 줄마다 10%를 얹고,
 * 반올림으로 남는 몇 원은 가장 큰 줄에 맞춰 줄 합계 = vatTotals 합계가 되게 한다. 포함은 그대로 둔다.
 */
export function applyVatMode<T extends { amount: number; unit_price: number | null; vat: number | null }>(rows: T[], mode: VatMode): T[] {
  if (mode === "포함") return rows;
  if (mode !== "별도") return rows.map((r) => ({ ...r, vat: 0 }));
  const base = rows.map((r) => Math.round(Number(r.amount) || 0));
  const vats = base.map((a) => Math.round(a * 0.1));
  const left = vatTotals(base.reduce((s, a) => s + a, 0), "별도").vat - vats.reduce((s, v) => s + v, 0);
  const big = base.reduce((b, a, i) => (Math.abs(a) > Math.abs(base[b]) ? i : b), 0);
  return rows.map((r, i) => {
    const vat = vats[i] + (i === big ? left : 0);
    return { ...r, amount: base[i] + vat, vat, unit_price: r.unit_price == null ? null : Math.round(Number(r.unit_price) * 1.1) };
  });
}

/** 저장 전에 막을 것 (없으면 null) */
export function draftProblem(d: { kind: PurchaseKind; vendorName: string; date: string; items: DraftItem[]; payment: string; cardId: string | null }): string | null {
  if (!d.vendorName.trim()) return "거래처를 골라 주세요";
  if (!d.date) return "매입일을 적어 주세요";
  const items = d.items.filter((i) => i.name.trim() || i.part_code.trim() || i.unit_price);
  if (!items.length) return "품목을 한 줄 이상 넣어 주세요";
  for (const [n, i] of items.entries()) {
    const no = `${n + 1}번째 줄`;
    if (!(Number(i.quantity) > 0)) return `${no} 수량을 적어 주세요`;
    if (i.item_kind === "부품" && !i.part_code.trim() && !i.name.trim()) return `${no} 부품번호나 품명을 적어 주세요`;
    if ((i.item_kind === "기계" || i.item_kind === "작업기")) {
      if (!i.name.trim()) return `${no} 모델명을 적어 주세요`;
      if (!Number.isInteger(Number(i.quantity)) || i.quantity > 50) return `${no} 대수는 1~50 사이 정수로 적어 주세요`;
      if (i.item_kind === "기계" && i.manufacturer === "얀마" && i.serials.slice(0, i.quantity).some((s) => !s.trim())) return `${no} 얀마 기계는 제조번호를 다 적어야 해요`;
      const typed = i.serials.slice(0, i.quantity).map((s) => s.trim()).filter(Boolean);
      if (new Set(typed).size !== typed.length) return `${no} 같은 제조번호를 두 번 적었어요`;
    }
  }
  if (d.payment === "카드" && !d.cardId) return "어느 카드로 냈는지 골라 주세요";
  return null;
}

/** create_purchase 에 보낼 줄 (부품번호 없는 일반 부품은 거래처+품명으로 번호를 만든다) */
export function draftItemsPayload(items: DraftItem[], vendorName: string, mode: VatMode | boolean) {
  const mul = mode === true || mode === "별도" ? 1.1 : 1;
  return items
    .filter((i) => i.name.trim() || i.part_code.trim() || i.unit_price)
    .map((i) => {
      const unit = Math.round((Number(i.unit_price) || 0) * mul);
      const qty = Number(i.quantity) || 1;
      const base = { item_kind: i.item_kind, name: i.name.trim(), spec: i.spec.trim() || null, quantity: qty, unit_price: unit, amount: Math.round(qty * unit) };
      if (i.item_kind === "부품") {
        const code = i.part_code.trim().toUpperCase() || codeFromDescription(i.name) || generalPartCode(vendorName, i.name);
        return { ...base, part_code: code, name: i.name.trim() || code };
      }
      if (i.item_kind === "기계" || i.item_kind === "작업기") {
        return { ...base, model: i.name.trim().toUpperCase(), serials: i.serials.slice(0, qty).map((s) => s.trim()),
          manufacturer: i.manufacturer.trim() || null, classification: i.item_kind === "작업기" ? "기타" : i.classification || "기타",
          machine_type: i.machine_type || "새기계", catalog_id: i.catalog_id };
      }
      return { ...base, expense_category: i.expense_category || "기타" };
    });
}

/** 명세서에 찍힌 합계·세액으로 단가가 부가세 별도인지 본다: 줄 합계 + 세액 = 합계면 별도, 줄 합계 = 합계면 포함 (모르면 포함) */
export function guessVatMode(r: Pick<ReceiptRead, "items" | "total" | "vat">): VatMode {
  const sum = r.items.reduce((s, i) => s + (Number.isFinite(i.amount) ? Number(i.amount) : 0), 0);
  const total = Number(r.total) || 0, vat = Number(r.vat) || 0;
  if (!sum || !total) return "포함";
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(10, Math.abs(b) * 0.002);
  if (vat > 0 && near(sum + vat, total) && !near(sum, total)) return "별도";
  return "포함";
}

/** AI가 읽은 명세서·영수증 → 매입 등록 칸 (부품 매입 줄이 많으면 부품 매입으로) */
export function draftFromReceipt(r: ReceiptRead, today: string) {
  const items = r.items.filter((i) => Number.isFinite(i.amount) && i.amount !== 0);
  const partLines = items.filter((i) => i.category === "부품 매입").length;
  const kind: PurchaseKind = items.length && partLines * 2 >= items.length ? "parts" : "other";
  const date = r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : today;
  const rows = (items.length ? items : r.total ? [{ description: r.vendor ? `${r.vendor} 매입` : "매입", quantity: 1, unit_price: r.total, amount: r.total, category: "기타" }] : [])
    .map((i) => {
      const qty = Math.max(1, Number(i.quantity) || 1);
      const isPart = kind === "parts" && i.category === "부품 매입";
      return newDraftItem(kind, {
        item_kind: isPart ? "부품" : "기타",
        part_code: isPart ? codeFromDescription(i.description) ?? "" : "",
        name: i.description.trim(), quantity: qty,
        unit_price: Math.round(Number(i.unit_price) || Number(i.amount) / qty),
        expense_category: i.category || "기타",
      });
    });
  return {
    kind, date, vendorName: r.vendor ?? "", businessNumber: r.business_number ?? "", items: rows, vatMode: guessVatMode(r),
    statementBalance: typeof r.statement_balance === "number" ? r.statement_balance : null,
    payment: (/카드/.test(r.payment_method ?? "") || r.card_last4 ? "카드" : /현금/.test(r.payment_method ?? "") ? "현금" : "외상") as PayMethod,
    cardLast4: r.card_last4 ?? null,
    total: r.total ?? null,
  };
}

// ───────── 반품 ─────────

export type ReturnableLine =
  | { kind: "부품"; part_code: string; name: string; unit_price: number; bought: number; received: number; returned: number; left: number }
  | { kind: "기계" | "작업기"; machine_id: string; name: string; serial: string | null; unit_price: number }
  | { kind: "기타"; name: string; unit_price: number; amount: number };

/**
 * 이 매입에서 아직 반품할 수 있는 것: 부품은 실제로 받은 수량(입고 처리한 줄) − 반품한 수량, 기계·작업기는 아직 재고인 것.
 * 입고를 취소한 매입은 부품이 없다. 입고 기록이 없으면 산 수량 기준 (DB create_purchase_return과 같은 규칙)
 */
/**
 * 반품 합계: 원래 매입의 부가세 구분을 이어받는다 (create_purchase_return과 같은 계산).
 * 얀마 명세서처럼 줄이 공급가로 적힌 매입은 부가세 10%를 더해야 줄 돈에서 제대로 빠진다.
 */
export function returnTotals(orig: Pick<PurchaseRow, "vat_mode" | "vat_amount" | "supply_amount" | "total_amount"> & { purchase_items?: { amount: number | string }[] | null }, lineSum: number): { supply: number; vat: number; total: number } {
  const mode = orig.vat_mode ?? null, vat = Number(orig.vat_amount ?? 0), whole = Number(orig.total_amount) || 0;
  // 원래 매입에 부가세가 안 적혀 있으면(null) 반품도 부가세 없이 둔다
  if (mode === "면세" || mode === "영세" || orig.vat_amount == null || (!mode && vat === 0)) return { supply: lineSum, vat: 0, total: lineSum };
  const items = (orig.purchase_items ?? []).reduce((s, i) => s + Number(i.amount), 0);
  const supplyAll = orig.supply_amount != null ? Number(orig.supply_amount) : whole - vat;
  if (!mode && vat > 0 && items > 0 && Math.abs(items - supplyAll) < Math.abs(items - whole)) {
    const v = Math.round(lineSum * 0.1);
    return { supply: lineSum, vat: v, total: lineSum + v };
  }
  const supply = Math.round(lineSum / 1.1);
  return { supply, vat: lineSum - supply, total: lineSum };
}

export function returnableLines(orig: PurchaseRow, all: PurchaseRow[]): ReturnableLine[] {
  const receipt = orig.part_receipts ?? null;
  const receivedQty = receipt?.part_receipt_items ? new Map<string, number>() : null;
  for (const r of receipt?.part_receipt_items ?? []) {
    if (r.status === "received" && r.part_code) receivedQty!.set(r.part_code.toUpperCase(), (receivedQty!.get(r.part_code.toUpperCase()) ?? 0) + Number(r.received_qty ?? 0));
  }
  const returns = all.filter((p) => p.is_return && p.return_of === orig.id);
  const returnedQty = new Map<string, number>();
  for (const r of returns) for (const i of r.purchase_items ?? []) {
    if (i.item_kind === "부품" && i.part_code) returnedQty.set(i.part_code.toUpperCase(), (returnedQty.get(i.part_code.toUpperCase()) ?? 0) + Number(i.quantity));
  }
  const parts = new Map<string, { name: string; bought: number; amount: number }>();
  const out: ReturnableLine[] = [];
  for (const i of orig.purchase_items ?? []) {
    if (i.item_kind === "부품" && i.part_code) {
      const k = i.part_code.toUpperCase();
      const x = parts.get(k) ?? { name: i.name, bought: 0, amount: 0 };
      x.bought += Number(i.quantity); x.amount += Number(i.amount); parts.set(k, x);
    } else if ((i.item_kind === "기계" || i.item_kind === "작업기") && i.machine_id && (i.machines?.status ?? "재고중") === "재고중") {
      out.push({ kind: i.item_kind, machine_id: i.machine_id, name: i.name, serial: i.machines?.serial_number ?? null, unit_price: Number(i.amount) });
    } else if (i.item_kind === "기타") {
      out.push({ kind: "기타", name: i.name, unit_price: Number(i.unit_price), amount: Number(i.amount) });
    }
  }
  const partLines: ReturnableLine[] = receipt?.status === "cancelled" ? [] : [...parts.entries()].map(([code, x]) => {
    const returned = returnedQty.get(code) ?? 0;
    const received = receivedQty ? receivedQty.get(code) ?? 0 : x.bought;
    return { kind: "부품" as const, part_code: code, name: x.name, unit_price: x.bought ? Math.round(x.amount / x.bought) : 0, bought: x.bought, received, returned, left: Math.max(0, received - returned) };
  });
  return [...partLines.filter((l) => l.kind === "부품" && l.left > 0), ...out];
}

// ───────── 단가 이력 ─────────

export type PriceRow = { date: string; vendor: string; quantity: number; unit_price: number; purchase_id: string; is_return: boolean };
export type PriceKey = { key: string; code: string | null; name: string; kind: PurchaseItemRow["item_kind"]; count: number; last: PriceRow };

const keyOf = (i: Pick<PurchaseItemRow, "item_kind" | "part_code" | "name">) =>
  i.item_kind === "부품" && i.part_code ? `P:${i.part_code.toUpperCase()}` : i.item_kind === "기계" || i.item_kind === "작업기" ? `M:${i.name.toUpperCase()}` : null;

/** 같은 부품번호(또는 기계 모델)를 언제 어느 거래처에서 얼마에 샀는지 — 찾을 말이 없으면 많이 산 순 */
export function priceKeys(purchases: PurchaseRow[], query: string, limit = 30): PriceKey[] {
  const q = query.trim().toUpperCase().replace(/\s+/g, "");
  const map = new Map<string, PriceKey>();
  for (const p of purchases) {
    if (p.is_return) continue;
    for (const i of p.purchase_items ?? []) {
      const k = keyOf(i);
      if (!k) continue;
      const row: PriceRow = { date: p.purchase_date, vendor: p.vendor_name, quantity: Number(i.quantity), unit_price: Number(i.unit_price), purchase_id: p.id, is_return: false };
      const cur = map.get(k);
      if (!cur) map.set(k, { key: k, code: i.item_kind === "부품" ? i.part_code : null, name: i.name || i.part_code || "", kind: i.item_kind, count: 1, last: row });
      else { cur.count += 1; if (row.date > cur.last.date) cur.last = row; }
    }
  }
  const all = [...map.values()];
  const hit = q ? all.filter((k) => `${k.code ?? ""}${k.name}`.toUpperCase().replace(/\s+/g, "").includes(q)) : all;
  return hit.sort((a, b) => b.count - a.count || b.last.date.localeCompare(a.last.date)).slice(0, limit);
}

/** 한 부품(모델)의 매입 줄과 최저·최고·평균·최근, 거래처별 최근 단가 */
export function priceHistory(purchases: PurchaseRow[], key: string) {
  const rows: PriceRow[] = [];
  for (const p of purchases) {
    if (p.is_return) continue;
    for (const i of p.purchase_items ?? []) if (keyOf(i) === key) rows.push({ date: p.purchase_date, vendor: p.vendor_name, quantity: Number(i.quantity), unit_price: Number(i.unit_price), purchase_id: p.id, is_return: false });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date));
  const prices = rows.map((r) => r.unit_price).filter((n) => n > 0);
  const qty = rows.reduce((s, r) => s + r.quantity, 0);
  const avg = qty ? Math.round(rows.reduce((s, r) => s + r.unit_price * r.quantity, 0) / qty) : null;
  const byVendor = new Map<string, PriceRow>();
  for (const r of rows) if (!byVendor.has(r.vendor)) byVendor.set(r.vendor, r);
  return {
    rows, qty, avg,
    min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null,
    last: rows[0] ?? null,
    vendors: [...byVendor.values()].sort((a, b) => a.unit_price - b.unit_price),
  };
}

/** 등록 창에서 보여 줄 「지난번 매입가」 (같은 부품번호의 가장 최근 매입) */
export function lastPartPrice(purchases: PurchaseRow[], code: string): PriceRow | null {
  const k = code.trim() ? `P:${code.trim().toUpperCase()}` : "";
  if (!k) return null;
  let best: PriceRow | null = null;
  for (const p of purchases) {
    if (p.is_return) continue;
    for (const i of p.purchase_items ?? []) {
      if (keyOf(i) !== k) continue;
      if (!best || p.purchase_date > best.date) best = { date: p.purchase_date, vendor: p.vendor_name, quantity: Number(i.quantity), unit_price: Number(i.unit_price), purchase_id: p.id, is_return: false };
    }
  }
  return best;
}

// ───────── 월별·거래처별 현황 ─────────

export type MonthRow = { month: number; byKind: Record<PurchaseKind, number>; returns: number; total: number; prevTotal: number };

/** 한 해 월별: 종류별 매입, 반품(빼기), 합계, 작년 같은 달 */
export function monthlyReport(purchases: PurchaseRow[], year: number): { months: MonthRow[]; total: MonthRow } {
  const blank = (month: number): MonthRow => ({ month, byKind: { parts: 0, machine: 0, attachment: 0, other: 0 }, returns: 0, total: 0, prevTotal: 0 });
  const months = Array.from({ length: 12 }, (_, i) => blank(i + 1));
  for (const p of purchases) {
    const y = Number(p.purchase_date.slice(0, 4));
    const m = Number(p.purchase_date.slice(5, 7));
    if (!m) continue;
    const row = months[m - 1];
    if (y === year) {
      if (p.is_return) row.returns += Number(p.total_amount || 0);
      else row.byKind[p.kind] += Number(p.total_amount || 0);
      row.total += signedTotal(p);
    } else if (y === year - 1) row.prevTotal += signedTotal(p);
  }
  const total = blank(0);
  for (const r of months) {
    for (const k of PURCHASE_KINDS) total.byKind[k] += r.byKind[k];
    total.returns += r.returns; total.total += r.total; total.prevTotal += r.prevTotal;
  }
  return { months, total };
}

/** 한 해 거래처별 월 매입 (많이 산 거래처부터) */
export function vendorMonthly(purchases: PurchaseRow[], year: number) {
  const map = new Map<string, { vendor: string; months: number[]; total: number; count: number }>();
  for (const p of purchases) {
    if (Number(p.purchase_date.slice(0, 4)) !== year) continue;
    const m = Number(p.purchase_date.slice(5, 7));
    const v = map.get(p.vendor_name) ?? { vendor: p.vendor_name, months: Array(12).fill(0), total: 0, count: 0 };
    v.months[m - 1] += signedTotal(p); v.total += signedTotal(p); v.count += 1;
    map.set(p.vendor_name, v);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

/** 현황표에 고를 해 (매입이 있는 해 + 올해) */
export function reportYears(purchases: PurchaseRow[], thisYear: number): number[] {
  return [...new Set([thisYear, ...purchases.map((p) => Number(p.purchase_date.slice(0, 4))).filter(Boolean)])].sort((a, b) => b - a);
}
