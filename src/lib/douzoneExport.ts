/**
 * 세무·마감 「세무사 자료」: accounting_export 원자료를 더존(Smart A·WEHAGO T)에 맞춘 전표로 바꾼다.
 *
 * - 매입매출: 매출(과세 11·영세 12·면세 13), 매입(51 과세·52 영세·53 면세·57 카과·58 카면), 부가세 있는 지출(51·57·61)
 * - 일반전표: 입금·할인·대물·환불·거래처 출금·부가세 없는 지출 (월·일·번호·구분 3 차변/4 대변·계정·거래처·적요·금액)
 * - 분개장(전체): 위 둘을 합친 모든 전표 — 차변 합 = 대변 합 확인용
 *
 * CSGM 장부는 모든 매출을 고객 외상(외상매출금)에 올리고 받은 돈은 입금으로 따로 적으니, 분개도 그 모양을 따른다.
 * 계정과목은 더존 기본 계정이 기본값이고 세무사 계정이 다르면 관리자가 바꾼다(accounting_account_map).
 */
import { EXPENSE_CATEGORIES } from "@/lib/expenses";

/* ── 계정과목 ─────────────────────────────────────────────────── */

export type AccountGroup = "돈" | "외상" | "부가세" | "재고" | "매출" | "지출";
export type AccountDef = { key: string; group: AccountGroup; label: string; code: string; name: string };
export type AccountMap = Record<string, { code: string; name: string; custom: boolean }>;
export type AccountOverride = { key: string; code: string; name: string };

const EXPENSE_DEFAULTS: Record<string, [string, string]> = {
  "부품 매입": ["146", "상품"], 유류비: ["822", "차량유지비"], "차량 유지": ["822", "차량유지비"],
  "공구·장비": ["830", "소모품비"], 소모품: ["830", "소모품비"], 식대: ["811", "복리후생비"],
  "운송·택배": ["824", "운반비"], 통신비: ["814", "통신비"], "전기·수도·가스": ["815", "수도광열비"],
  임대료: ["819", "지급임차료"], 보험료: ["821", "보험료"], "세금·수수료": ["831", "지급수수료"],
  "광고·인쇄": ["833", "광고선전비"], 기타: ["848", "잡비"],
  복리후생: ["811", "복리후생비"], 접대: ["813", "접대비"], "여비·교통": ["812", "여비교통비"], "세금·공과금": ["817", "세금과공과금"], 수수료: ["831", "지급수수료"],
  수선: ["820", "수선비"], 교육: ["825", "교육훈련비"], 이자: ["951", "이자비용"], 경조사: ["811", "복리후생비"],
};
/** 2026-12-28에 더한 분류의 계정. 더존 기본 코드로 짐작한 값이라 세무사에게 확인할 때까지 화면과 엑셀에 표시한다 */
const UNSURE_CATEGORIES = ["복리후생", "접대", "여비·교통", "세금·공과금", "수수료", "수선", "교육", "이자", "경조사"];
export const isUnsureAccount = (key: string, custom: boolean) => !custom && UNSURE_CATEGORIES.some((c) => key === `exp:${c}`);

export const expenseKey = (category: string | null | undefined) =>
  `exp:${category && (EXPENSE_CATEGORIES as readonly string[]).includes(category) ? category : "기타"}`;

/** 더존 기본 계정 (K-GAAP) — 세무사 계정과 다르면 화면에서 바꾼다 */
export const ACCOUNT_DEFAULTS: AccountDef[] = [
  { key: "cash", group: "돈", label: "현금으로 받거나 낸 돈", code: "101", name: "현금" },
  { key: "bank", group: "돈", label: "통장으로 받거나 보낸 돈", code: "103", name: "보통예금" },
  { key: "card_receipt", group: "돈", label: "고객이 카드로 낸 돈 (카드사 입금 전)", code: "120", name: "미수금" },
  { key: "receipt_other", group: "돈", label: "받은 방법이 「기타」이거나 없는 입금", code: "103", name: "보통예금" },
  { key: "pay_other", group: "돈", label: "낸 방법이 「기타」이거나 없는 매입·지출·출금", code: "103", name: "보통예금" },
  { key: "receivable", group: "외상", label: "고객 외상 (미수)", code: "108", name: "외상매출금" },
  { key: "payable", group: "외상", label: "거래처 외상 매입 (미지급)", code: "251", name: "외상매입금" },
  { key: "note_payable", group: "외상", label: "어음으로 산 것·어음으로 갚은 것", code: "252", name: "지급어음" },
  { key: "accrued", group: "외상", label: "법인카드·외상으로 낸 지출", code: "253", name: "미지급금" },
  { key: "vat_received", group: "부가세", label: "매출 부가세", code: "255", name: "부가세예수금" },
  { key: "vat_paid", group: "부가세", label: "매입·지출 부가세", code: "135", name: "부가세대급금" },
  { key: "inventory", group: "재고", label: "부품·기계 매입, 대물로 받은 중고기계", code: "146", name: "상품" },
  { key: "cogs", group: "재고", label: "매출원가 (결산 참고)", code: "451", name: "상품매출원가" },
  { key: "sales_goods", group: "매출", label: "부품·기타 매출", code: "401", name: "상품매출" },
  { key: "sales_machine", group: "매출", label: "기계 매출", code: "401", name: "상품매출" },
  { key: "sales_labor", group: "매출", label: "공임·출장비", code: "401", name: "상품매출" },
  { key: "sales_discount", group: "매출", label: "입금할 때 깎아 준 돈 (끝전·할인)", code: "403", name: "매출할인" },
  ...EXPENSE_CATEGORIES.map((c): AccountDef => {
    const [code, name] = EXPENSE_DEFAULTS[c] ?? EXPENSE_DEFAULTS["기타"];
    return { key: `exp:${c}`, group: "지출", label: `지출 「${c}」`, code, name };
  }),
];

export const ACCOUNT_GROUPS: AccountGroup[] = ["돈", "외상", "부가세", "재고", "매출", "지출"];

export function resolveAccounts(overrides: AccountOverride[] | null | undefined): AccountMap {
  const map: AccountMap = {};
  for (const d of ACCOUNT_DEFAULTS) map[d.key] = { code: d.code, name: d.name, custom: false };
  for (const o of overrides ?? []) {
    if (map[o.key] && /^\d{3,6}$/.test(o.code) && o.name.trim()) map[o.key] = { code: o.code, name: o.name.trim(), custom: true };
  }
  return map;
}

export function accountProblem(code: string, name: string): string | null {
  if (!/^\d{3,6}$/.test(code.trim())) return "계정코드는 숫자 3~6자리예요";
  const n = name.trim();
  if (!n) return "계정과목 이름을 적어 주세요";
  if (n.length > 30) return "계정과목 이름은 30자까지예요";
  return null;
}

/* ── 원자료 ───────────────────────────────────────────────────── */

export type Book = "app" | "mj";
export type ExportSale = {
  d: string; src: Book; origin_type: string | null; origin_id: string | null; customer_id: string | null;
  customer: string; bizno: string | null; cls: "machine" | "labor" | "goods"; tax_type: string;
  refund: boolean; refund_method: string | null; n: number; supply: number; vat: number; total: number; items: string | null;
};
export type ExportReceipt = {
  d: string; src: Book; kind: "payment" | "discount"; origin_type: string | null; customer_id: string | null;
  customer: string; bizno: string | null; method: string | null; bank_account: string | null; amount: number; item: string;
};
export type ExportPurchase = {
  id: string; d: string; vendor: string; bizno: string | null; kind: string | null; supply: number; vat: number; total: number;
  no_vat: boolean; method: string | null; tax_invoice: boolean; is_return: boolean; card: string | null;
  /** 매입 등록 때 고른 부가세 구분 (포함/별도/면세/영세, 예전 매입은 null) */ vat_mode?: string | null;
  doc_number: string | null; branch: string | null; items: string | null;
};
export type ExportVendorPayment = { id: string; d: string; vendor: string; bizno: string | null; amount: number; method: string | null; bank_account: string | null; notes: string | null };
export type ExportExpense = {
  id: string; d: string; vendor: string; bizno: string | null; category: string | null; description: string | null;
  amount: number; vat: number; method: string | null; card: string | null; branch: string | null;
};
export type ExportStockMachine = { machine_type: string; kind: string | null; n: number; priced: number; amount: number };
export type ExportData = {
  switch_date: string;
  sales: ExportSale[]; receipts: ExportReceipt[]; purchases: ExportPurchase[];
  vendor_payments: ExportVendorPayment[]; expenses: ExportExpense[]; stock_machines: ExportStockMachine[];
};

const num = (v: unknown) => (v == null || v === "" ? 0 : Number(v) || 0);
const str = (v: unknown) => (v == null ? null : String(v));
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

export function normalizeExport(raw: unknown): ExportData {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    switch_date: String(r.switch_date ?? ""),
    sales: arr(r.sales).map((s) => ({
      d: String(s.d), src: s.src === "mj" ? "mj" : "app", origin_type: str(s.origin_type), origin_id: str(s.origin_id),
      customer_id: str(s.customer_id), customer: String(s.customer ?? "(고객 없음)"), bizno: str(s.bizno),
      cls: s.cls === "machine" || s.cls === "labor" ? s.cls : "goods", tax_type: String(s.tax_type ?? "과세"),
      refund: !!s.refund, refund_method: str(s.refund_method), n: num(s.n),
      supply: num(s.supply), vat: num(s.vat), total: num(s.total), items: str(s.items),
    })),
    receipts: arr(r.receipts).map((x) => ({
      d: String(x.d), src: x.src === "mj" ? "mj" : "app", kind: x.kind === "discount" ? "discount" : "payment",
      origin_type: str(x.origin_type), customer_id: str(x.customer_id), customer: String(x.customer ?? "(고객 없음)"),
      bizno: str(x.bizno), method: str(x.method), bank_account: str(x.bank_account), amount: num(x.amount), item: String(x.item ?? ""),
    })),
    purchases: arr(r.purchases).map((p) => ({
      id: String(p.id), d: String(p.d), vendor: String(p.vendor ?? "(거래처 없음)"), bizno: str(p.bizno), kind: str(p.kind),
      supply: num(p.supply), vat: num(p.vat), total: num(p.total), no_vat: !!p.no_vat, method: str(p.method),
      tax_invoice: !!p.tax_invoice, is_return: !!p.is_return, card: str(p.card), doc_number: str(p.doc_number),
      branch: str(p.branch), items: str(p.items), vat_mode: str(p.vat_mode),
    })),
    vendor_payments: arr(r.vendor_payments).map((v) => ({
      id: String(v.id), d: String(v.d), vendor: String(v.vendor ?? "(거래처 없음)"), bizno: str(v.bizno),
      amount: num(v.amount), method: str(v.method), bank_account: str(v.bank_account), notes: str(v.notes),
    })),
    expenses: arr(r.expenses).map((e) => ({
      id: String(e.id), d: String(e.d), vendor: String(e.vendor ?? "(거래처 없음)"), bizno: str(e.bizno),
      category: str(e.category), description: str(e.description), amount: num(e.amount), vat: num(e.vat),
      method: str(e.method), card: str(e.card), branch: str(e.branch),
    })),
    stock_machines: arr(r.stock_machines).map((m) => ({
      machine_type: String(m.machine_type ?? ""), kind: str(m.kind), n: num(m.n), priced: num(m.priced), amount: num(m.amount),
    })),
  };
}

/** 장부 전환일 전(천년경영) 매출·입금 빼기 */
export function withoutMjBook(d: ExportData): ExportData {
  return { ...d, sales: d.sales.filter((s) => s.src !== "mj"), receipts: d.receipts.filter((r) => r.src !== "mj") };
}

/* ── 돈이 오간 계정 ───────────────────────────────────────────── */

const m_ = (method: string | null | undefined) => (method ?? "").trim();

/** 고객에게 받은 돈 (입금) / 돌려준 돈 (환불) */
export function receiptKey(method: string | null | undefined): string {
  const m = m_(method);
  if (m === "대물") return "inventory";
  // 융자금·판매금융: 고객 돈이 얀마로 바로 가서 우리 매입채무가 줄어든다 (외상매출금 ↔ 외상매입금)
  if (/융자|판매금융/.test(m)) return "payable";
  if (/현금/.test(m)) return "cash";
  if (/카드/.test(m)) return "card_receipt";
  if (/통장|이체|계좌|은행/.test(m)) return "bank";
  return "receipt_other";
}

/** 매입 대금이 어디서 나갔나 */
export function purchaseCreditKey(method: string | null | undefined): string {
  const m = m_(method);
  if (/외상/.test(m)) return "payable";
  if (/어음/.test(m)) return "note_payable";
  if (/체크/.test(m)) return "bank";
  if (/카드|신용/.test(m)) return "accrued";
  if (/현금/.test(m)) return "cash";
  if (/이체|계좌|통장|은행/.test(m)) return "bank";
  return "pay_other";
}

/** 지출이 어디서 나갔나 (외상 지출은 미지급금) */
export function expenseCreditKey(method: string | null | undefined): string {
  const m = m_(method);
  if (/외상|카드|신용/.test(m) && !/체크/.test(m)) return "accrued";
  if (/어음/.test(m)) return "note_payable";
  if (/현금/.test(m)) return "cash";
  if (/체크|이체|계좌|통장|은행/.test(m)) return "bank";
  return "pay_other";
}

/** 거래처 출금 (외상매입금을 갚은 돈) */
export function vendorPaymentCreditKey(method: string | null | undefined): string {
  const m = m_(method);
  if (/어음/.test(m)) return "note_payable";
  if (/카드|신용/.test(m) && !/체크/.test(m)) return "accrued";
  if (/현금/.test(m)) return "cash";
  if (/체크|이체|계좌|통장|은행/.test(m)) return "bank";
  return "pay_other";
}

const isCard = (method: string | null | undefined) => /카드|신용/.test(m_(method));

/* ── 매입매출 유형 (더존) ─────────────────────────────────────── */

export type VatKind = { code: string; name: string };
export function salesVatKind(taxType: string): VatKind {
  if (taxType === "영세") return { code: "12", name: "영세" };
  if (taxType === "면세") return { code: "13", name: "면세" };
  return { code: "11", name: "과세" };
}
export function purchaseVatKind(p: Pick<ExportPurchase, "vat" | "method" | "tax_invoice"> & { vat_mode?: string | null }): VatKind {
  if (isCard(p.method)) return p.vat > 0 ? { code: "57", name: "카과" } : { code: "58", name: "카면" };
  if (p.vat > 0) return { code: "51", name: "과세" };
  return p.vat_mode === "영세" ? { code: "52", name: "영세" } : { code: "53", name: "면세" };
}
export function expenseVatKind(e: Pick<ExportExpense, "method">): VatKind {
  if (isCard(e.method)) return { code: "57", name: "카과" };
  if (/현금/.test(m_(e.method))) return { code: "61", name: "현과" };
  return { code: "51", name: "과세" };
}

/* ── 전표 ─────────────────────────────────────────────────────── */

export type VoucherSource = "매출" | "매출 취소" | "환불" | "입금" | "할인" | "대물" | "매입" | "매입 반품" | "출금" | "지출";
export const SOURCE_ORDER: VoucherSource[] = ["매출", "매출 취소", "환불", "입금", "할인", "대물", "매입", "매입 반품", "출금", "지출"];
export type Side = "차변" | "대변";
export type VoucherLine = { side: Side; key: string; code: string; account: string; amount: number };
export type Voucher = {
  date: string; no: number; source: VoucherSource; partner: string; bizno: string; memo: string;
  lines: VoucherLine[];
  /** 매입매출 대상이면 유형·공급가·세액 (반품·취소는 음수) */
  vat: (VatKind & { supply: number; vat: number; total: number }) | null;
  flags: string[];
  book: Book | null;
};

type Draft = Omit<Voucher, "no" | "lines"> & { lines: [Side, string, number][] };

const clip = (s: string | null | undefined, n = 60) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const flip = (s: Side): Side => (s === "차변" ? "대변" : "차변");

function draftSale(s: ExportSale): Draft {
  const base = { date: s.d, partner: s.customer, bizno: s.bizno ?? "", book: s.src, flags: s.customer_id ? [] : ["고객 없음"] };
  if (s.refund) {
    const key = receiptKey(s.refund_method);
    const a = Math.abs(s.total);
    const lines: [Side, string, number][] = [["차변", "receivable", a], ["대변", key, a]];
    return {
      ...base, source: "환불", memo: clip(s.items) || "환불 지급", vat: null,
      lines: s.total < 0 ? lines.map(([sd, k, v]) => [flip(sd), k, v]) : lines,
      flags: [...base.flags, ...(key === "receipt_other" ? ["돌려준 방법 확인"] : [])],
    };
  }
  const neg = s.total < 0;
  const sign = neg ? -1 : 1;
  const T = Math.abs(s.total);
  const V = s.vat * sign;
  const S = T - V;
  const salesKey = s.cls === "machine" ? "sales_machine" : s.cls === "labor" ? "sales_labor" : "sales_goods";
  let lines: [Side, string, number][] = [["차변", "receivable", T], ["대변", salesKey, S]];
  if (V !== 0) lines.push(["대변", "vat_received", V]);
  if (neg) lines = lines.map(([sd, k, v]) => [flip(sd), k, v]);
  return {
    ...base, source: neg ? "매출 취소" : "매출", memo: clip(s.items),
    vat: { ...salesVatKind(s.tax_type), supply: S * sign, vat: V * sign, total: s.total },
    lines,
  };
}

function draftReceipt(r: ExportReceipt): Draft {
  const base = { date: r.d, partner: r.customer, bizno: r.bizno ?? "", book: r.src, vat: null, flags: r.customer_id ? [] : ["고객 없음"] };
  const a = Math.abs(r.amount);
  let source: VoucherSource; let debit: string; let memo: string;
  if (r.kind === "discount") { source = "할인"; debit = "sales_discount"; memo = clip(r.item) || "입금 할인"; }
  else if (r.method === "대물") { source = "대물"; debit = "inventory"; memo = clip(r.item) || "보상 중고 (대물)"; }
  else {
    source = "입금"; debit = receiptKey(r.method);
    memo = clip([`입금${r.method ? `(${r.method})` : ""}`, debit === "payable" ? "얀마로 바로 들어감" : null, r.bank_account?.replace(/;/g, " ")].filter(Boolean).join(" "));
    if (debit === "receipt_other") base.flags.push("받은 방법 확인");
  }
  const lines: [Side, string, number][] = [["차변", debit, a], ["대변", "receivable", a]];
  return { ...base, source, memo, lines: r.amount < 0 ? lines.map(([sd, k, v]) => [flip(sd), k, v]) : lines };
}

function draftPurchase(p: ExportPurchase): Draft {
  const T = Math.abs(p.total);
  const V = Math.max(0, Math.abs(p.vat));
  const S = T - V;
  const credit = purchaseCreditKey(p.method);
  let lines: [Side, string, number][] = [["차변", "inventory", S]];
  if (V > 0) lines.push(["차변", "vat_paid", V]);
  lines.push(["대변", credit, T]);
  if (p.is_return) lines = lines.map(([sd, k, v]) => [flip(sd), k, v]);
  const sign = p.is_return ? -1 : 1;
  const flags: string[] = [];
  if (!p.tax_invoice && !isCard(p.method)) flags.push("계산서 표시 안 됨");
  if (p.no_vat) flags.push("부가세 안 적힘");
  if (credit === "pay_other") flags.push("결제 방법 확인");
  return {
    date: p.d, source: p.is_return ? "매입 반품" : "매입", partner: p.vendor, bizno: p.bizno ?? "",
    memo: clip([p.items, p.card ? `카드 ${p.card}` : null].filter(Boolean).join(" · ")) || clip(p.doc_number) || "매입",
    vat: { ...purchaseVatKind(p), supply: S * sign, vat: V * sign, total: T * sign },
    lines, flags, book: null,
  };
}

function draftVendorPayment(v: ExportVendorPayment): Draft {
  const a = Math.abs(v.amount);
  const credit = vendorPaymentCreditKey(v.method);
  const lines: [Side, string, number][] = [["차변", "payable", a], ["대변", credit, a]];
  return {
    date: v.d, source: "출금", partner: v.vendor, bizno: v.bizno ?? "",
    memo: clip([`출금${v.method ? `(${v.method})` : ""}`, v.bank_account?.replace(/;/g, " "), v.notes].filter(Boolean).join(" ")),
    vat: null, lines: v.amount < 0 ? lines.map(([sd, k, x]) => [flip(sd), k, x]) : lines,
    flags: credit === "pay_other" ? ["낸 방법 확인"] : [], book: null,
  };
}

function draftExpense(e: ExportExpense): Draft {
  const neg = e.amount < 0;
  const T = Math.abs(e.amount);
  const V = Math.min(Math.max(0, Math.abs(e.vat)), T);
  const S = T - V;
  const credit = expenseCreditKey(e.method);
  let lines: [Side, string, number][] = [["차변", expenseKey(e.category), S]];
  if (V > 0) lines.push(["차변", "vat_paid", V]);
  lines.push(["대변", credit, T]);
  if (neg) lines = lines.map(([sd, k, x]) => [flip(sd), k, x]);
  const sign = neg ? -1 : 1;
  const flags: string[] = [];
  if (credit === "pay_other") flags.push(e.method ? "낸 방법 확인" : "결제 방법 없음");
  return {
    date: e.d, source: "지출", partner: e.vendor, bizno: e.bizno ?? "",
    memo: clip([e.category, e.description, e.card ? `카드 ${e.card}` : null].filter(Boolean).join(" · ")),
    vat: V > 0 ? { ...expenseVatKind(e), supply: S * sign, vat: V * sign, total: T * sign } : null,
    lines, flags, book: null,
  };
}

/** 원자료 → 전표 (날짜 → 원본 순서 → 거래처 순, 날짜마다 번호 1부터) */
export function buildVouchers(d: ExportData, accounts: AccountMap): Voucher[] {
  const drafts: Draft[] = [
    ...d.sales.filter((s) => s.total !== 0).map(draftSale),
    ...d.receipts.filter((r) => r.amount !== 0).map(draftReceipt),
    ...d.purchases.filter((p) => p.total !== 0).map(draftPurchase),
    ...d.vendor_payments.filter((v) => v.amount !== 0).map(draftVendorPayment),
    ...d.expenses.filter((e) => e.amount !== 0).map(draftExpense),
  ];
  drafts.sort((a, b) => a.date.localeCompare(b.date) || SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source) || a.partner.localeCompare(b.partner, "ko"));
  const seq = new Map<string, number>();
  return drafts.map((v) => {
    const no = (seq.get(v.date) ?? 0) + 1;
    seq.set(v.date, no);
    const lines = v.lines.filter(([, , a]) => a !== 0).map(([side, key, amount]) => {
      const acc = accounts[key] ?? { code: "", name: key };
      return { side, key, code: acc.code, account: acc.name, amount };
    });
    return { ...v, no, lines };
  });
}

export const sideSum = (v: Voucher, side: Side) => v.lines.reduce((s, l) => s + (l.side === side ? l.amount : 0), 0);
export const isBalanced = (v: Voucher) => sideSum(v, "차변") === sideSum(v, "대변");

/* ── 요약 ─────────────────────────────────────────────────────── */

export type ExportSummary = {
  vouchers: number; vatVouchers: number; generalVouchers: number;
  sales: number; salesVat: number; received: number; discounts: number; tradeIns: number; refunds: number;
  purchases: number; purchaseVat: number; vendorPaid: number; expenses: number; expenseVat: number;
  debit: number; credit: number; unbalanced: number; flagged: number;
  flags: { label: string; n: number }[];
  mjSales: number;
};

export function summarizeVouchers(vs: Voucher[]): ExportSummary {
  const s: ExportSummary = {
    vouchers: vs.length, vatVouchers: 0, generalVouchers: 0, sales: 0, salesVat: 0, received: 0, discounts: 0, tradeIns: 0, refunds: 0,
    purchases: 0, purchaseVat: 0, vendorPaid: 0, expenses: 0, expenseVat: 0, debit: 0, credit: 0, unbalanced: 0, flagged: 0, flags: [], mjSales: 0,
  };
  const flags = new Map<string, number>();
  for (const v of vs) {
    if (v.vat) s.vatVouchers++; else s.generalVouchers++;
    const total = sideSum(v, "차변");
    s.debit += total; s.credit += sideSum(v, "대변");
    if (!isBalanced(v)) s.unbalanced++;
    if (v.flags.length) s.flagged++;
    for (const f of v.flags) flags.set(f, (flags.get(f) ?? 0) + 1);
    switch (v.source) {
      case "매출": case "매출 취소":
        s.sales += v.vat?.total ?? 0; s.salesVat += v.vat?.vat ?? 0;
        if (v.book === "mj") s.mjSales += v.vat?.total ?? 0;
        break;
      case "입금": s.received += total; break;
      case "할인": s.discounts += total; break;
      case "대물": s.tradeIns += total; break;
      case "환불": s.refunds += total; break;
      case "매입": case "매입 반품": s.purchases += v.vat?.total ?? 0; s.purchaseVat += v.vat?.vat ?? 0; break;
      case "출금": s.vendorPaid += total; break;
      case "지출": s.expenses += v.lines[0]?.side === "대변" ? -total : total; s.expenseVat += v.vat?.vat ?? 0; break;
    }
  }
  s.flags = [...flags].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
  return s;
}

/* ── 엑셀 ─────────────────────────────────────────────────────── */

type SheetRow = Record<string, string | number>;
const accText = (v: Voucher, side: Side) => v.lines.filter((l) => l.side === side).map((l) => `${l.code} ${l.account}`).join(", ");
const sourceText = (v: Voucher) => (v.book === "mj" ? `${v.source} (천년경영)` : v.source);

/** 매입매출전표: 부가세 신고에 들어가는 것 */
export function vatSheetRows(vs: Voucher[]): SheetRow[] {
  return vs.filter((v) => v.vat).map((v) => ({
    일자: v.date, 유형: v.vat!.code, 유형명: v.vat!.name, 거래처코드: "", 거래처명: v.partner, 사업자번호: v.bizno,
    품목: v.memo, 공급가액: v.vat!.supply, 부가세: v.vat!.vat, 합계: v.vat!.total,
    차변계정: accText(v, "차변"), 대변계정: accText(v, "대변"), 원본: sourceText(v), 확인: v.flags.join(", "),
  }));
}

function lineRows(v: Voucher, withVat: boolean): SheetRow[] {
  return v.lines.map((l) => {
    const row: SheetRow = {
      월: Number(v.date.slice(5, 7)), 일: Number(v.date.slice(8, 10)), 번호: v.no, 구분: l.side === "차변" ? 3 : 4,
      계정코드: l.code, 계정과목: l.account, 거래처코드: "", 거래처명: v.partner, 적요: v.memo,
      차변: l.side === "차변" ? l.amount : 0, 대변: l.side === "대변" ? l.amount : 0,
    };
    if (withVat) row.유형 = v.vat ? `${v.vat.code} ${v.vat.name}` : "";
    row.원본 = sourceText(v);
    row.사업자번호 = v.bizno;
    row.확인 = v.flags.join(", ");
    return row;
  });
}

/** 일반전표: 매입매출에 안 들어가는 것 (입금·할인·대물·환불·출금·부가세 없는 지출) */
export const generalSheetRows = (vs: Voucher[]): SheetRow[] => vs.filter((v) => !v.vat).flatMap((v) => lineRows(v, false));
/** 분개장(전체): 모든 전표 */
export const journalSheetRows = (vs: Voucher[]): SheetRow[] => vs.flatMap((v) => lineRows(v, true));

/** 계정별 차변·대변 합계 */
export function accountTotals(vs: Voucher[]): { code: string; account: string; debit: number; credit: number }[] {
  const m = new Map<string, { code: string; account: string; debit: number; credit: number }>();
  for (const v of vs) for (const l of v.lines) {
    const k = `${l.code}|${l.account}`;
    const r = m.get(k) ?? { code: l.code, account: l.account, debit: 0, credit: 0 };
    if (l.side === "차변") r.debit += l.amount; else r.credit += l.amount;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => a.code.localeCompare(b.code) || a.account.localeCompare(b.account, "ko"));
}

export function totalsSheetRows(vs: Voucher[]): SheetRow[] {
  const rows = accountTotals(vs);
  const d = rows.reduce((s, r) => s + r.debit, 0), c = rows.reduce((s, r) => s + r.credit, 0);
  return [
    ...rows.map((r) => ({ 계정코드: r.code, 계정과목: r.account, 차변: r.debit, 대변: r.credit, "차변−대변": r.debit - r.credit })),
    { 계정코드: "", 계정과목: "합계", 차변: d, 대변: c, "차변−대변": d - c },
  ];
}

export function accountSheetRows(map: AccountMap): SheetRow[] {
  return ACCOUNT_DEFAULTS.map((d) => ({
    구분: d.group, 쓰는곳: d.label, 계정코드: map[d.key]?.code ?? d.code, 계정과목: map[d.key]?.name ?? d.name,
    더존기본: `${d.code} ${d.name}`, 바꿈: map[d.key]?.custom ? "바꿈" : isUnsureAccount(d.key, false) ? "세무사 확인 전" : "",
  }));
}

export type ClosingStock = { started_on: string | null; open_amt: number; in_amt: number; out_amt: number; close_amt: number; noCost: number } | null;

export function guideSheetRows(p: { from: string; to: string; switchDate: string; includeMj: boolean; closedThrough: string | null; summary: ExportSummary; stock: ClosingStock; machines: ExportStockMachine[]; madeAt: string }): SheetRow[] {
  const s = p.summary;
  const rows: [string, string | number][] = [
    ["기간", `${p.from} ~ ${p.to}`],
    ["만든 때", p.madeAt],
    ["월마감", p.closedThrough && p.closedThrough >= p.to ? `${p.closedThrough}까지 마감 — 이 기간 숫자는 잠겨 있어요` : `마감 전 (${p.closedThrough ? `${p.closedThrough}까지 마감` : "마감한 기간 없음"}) — 나중에 숫자가 바뀔 수 있어요`],
    ["장부", p.from < p.switchDate ? (p.includeMj ? `${p.switchDate} 전 매출·입금은 천년경영(신천년) 원장, 그 뒤는 CSGM 장부` : `${p.switchDate} 전 천년경영 매출·입금은 뺐어요`) : "CSGM 장부"],
    ["매출 합계 (부가세 포함)", s.sales],
    ["매출 부가세", s.salesVat],
    ["입금", s.received],
    ["입금 할인", s.discounts],
    ["대물 (보상 중고)", s.tradeIns],
    ["환불 지급", s.refunds],
    ["매입 합계 (반품 뺌)", s.purchases],
    ["매입 부가세", s.purchaseVat],
    ["거래처 출금", s.vendorPaid],
    ["지출 (매입 전표 밖)", s.expenses],
    ["지출 부가세", s.expenseVat],
    ["전표 수", `${s.vouchers}건 (매입매출 ${s.vatVouchers} · 일반 ${s.generalVouchers})`],
    ["차변 합 = 대변 합", s.debit === s.credit && s.unbalanced === 0 ? `맞음 (${s.debit.toLocaleString("ko-KR")}원)` : `안 맞음 — 차변 ${s.debit} / 대변 ${s.credit}`],
    ["확인할 전표", s.flagged ? `${s.flagged}건 (${s.flags.map((f) => `${f.label} ${f.n}`).join(", ")})` : "없음"],
  ];
  if (p.stock) {
    rows.push(["부품 기초 재고 (원가)", p.stock.open_amt], ["부품 매입 (수불부)", p.stock.in_amt], ["부품 출고 (매출원가)", p.stock.out_amt], ["부품 기말 재고 (원가)", p.stock.close_amt]);
    if (p.stock.started_on && p.stock.started_on > p.from) rows.push(["부품 수불부", `${p.stock.started_on}부터 기록 (그날 재고가 기초)`]);
    if (p.stock.noCost) rows.push(["부품 단가 모름", `${p.stock.noCost}품목은 0원으로 잡힘`]);
  }
  for (const m of p.machines) {
    rows.push([`재고 기계 ${m.machine_type}${m.kind ? ` ${m.kind}` : ""}`, `${m.n}대 · 매입가 아는 ${m.priced}대 ${m.amount.toLocaleString("ko-KR")}원${m.priced < m.n ? ` (${m.n - m.priced}대는 매입가 없음)` : ""}`]);
  }
  rows.push(
    ["올리는 법", "「매입매출」은 더존 매입매출전표, 「일반전표」는 일반전표 입력 양식에 맞춰 붙여요. 「분개장」은 둘을 합친 확인용이라 따로 올리지 않아요."],
    ["거래처코드", "비어 있어요. 더존에 등록된 거래처코드로 채우거나 거래처명으로 맞춰 주세요."],
    ["유형", "세금계산서·카드·현금영수증 발행 여부는 CSGM에 없어 과세 구분으로만 나눴어요. 매출 11·12·13, 매입 51·52(영세율로 적은 매입)·53·57·58, 지출 51·57·61 — 실제 증빙에 맞게 고쳐 주세요."],
    ["계정과목", "「계정 대응」 시트의 코드예요. 세무사 계정과 다르면 CSGM 세무·마감 「세무사 자료」에서 관리자가 바꿀 수 있어요."],
  );
  return rows.map(([항목, 내용]) => ({ 항목, 내용 }));
}

/* ── 기간 ─────────────────────────────────────────────────────── */

export type ExportPeriod = "year" | "h1" | "h2" | number;
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export function exportRange(year: number, p: ExportPeriod): [string, string] {
  const [a, b] = p === "year" ? [1, 12] : p === "h1" ? [1, 6] : p === "h2" ? [7, 12] : [p, p];
  return [`${year}-${pad(a)}-01`, `${year}-${pad(b)}-${pad(lastDay(year, b))}`];
}
export const periodLabel = (p: ExportPeriod) => (p === "year" ? "한 해" : p === "h1" ? "1기" : p === "h2" ? "2기" : `${p}월`);
