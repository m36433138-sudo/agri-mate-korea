/**
 * 세무사 자료에 이어 붙이는 통장 전표: 카드대금·월급·세금·대출·어음·대표 돈·보증금·카드사 입금·이체·계약금 (bank_flow_export, 0146).
 * 거래처 출금·지출·고객 입금은 accounting_export 가 이미 내보내므로 여기서 또 만들지 않는다.
 * 계정은 더존 기본 계정이 기본값이고 accounting_account_map 의 `bank:` 줄로 바꾼다. 「세무사 확인」이 붙은 것은 계정이 상황마다 달라서다.
 */
import type { AccountDef, AccountMap, AccountOverride, ExportData, ExportReceipt, Side, Voucher } from "./douzoneExport";

export type FlowRow = {
  d: string; dir: "in" | "out"; kind: string; amount: number; fee: number; label: string | null; period: string | null; note: string | null; party: string;
  account: string; company: string | null; loan: string | null; lender: string | null; long_term: boolean | null; customer: string | null; vendor: string | null; card: string | null; posted: boolean; n: number;
};
export type BankFlow = {
  rows: FlowRow[];
  transfers: { d: string; amount: number; from: string; to: string; inter: boolean; from_company: string | null; to_company: string | null }[];
  /** 통장 줄이 없는 계약금 받음 · 돌려줌 */
  advances: { d: string; customer: string; amount: number; method: string; purpose: string }[];
  refunds: { d: string; customer: string; amount: number; method: string }[];
  pending: number; loans_by_hand: number; bills_by_hand: number;
  /** 한 사람 월급이라 급여를 못 보는 사람에게는 뺀 줄 수 */
  payroll_hidden: number;
};

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const n0 = (v: unknown) => Number(v ?? 0) || 0;
export function normalizeFlow(raw: unknown): BankFlow {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    rows: arr<FlowRow>(r.rows).map((x) => ({ ...x, amount: n0(x.amount), fee: n0(x.fee), n: n0(x.n) })),
    transfers: arr<BankFlow["transfers"][number]>(r.transfers).map((x) => ({ ...x, amount: n0(x.amount) })),
    advances: arr<BankFlow["advances"][number]>(r.advances).map((x) => ({ ...x, amount: n0(x.amount) })),
    refunds: arr<BankFlow["refunds"][number]>(r.refunds).map((x) => ({ ...x, amount: n0(x.amount) })),
    pending: n0(r.pending), loans_by_hand: n0(r.loans_by_hand), bills_by_hand: n0(r.bills_by_hand), payroll_hidden: n0(r.payroll_hidden),
  };
}

/* ── 계정과목 (더존 기본) ─────────────────────────────────────── */

const def = (key: string, label: string, code: string, name: string): AccountDef => ({ key: `bank:${key}`, group: "돈", label, code, name });
export const BANK_ACCOUNT_DEFAULTS: AccountDef[] = [
  def("advance", "맡아 둔 계약금 (받음·쓰기·돌려줌)", "259", "선수금"),
  def("payroll", "통장에서 나간 월급", "253", "미지급금"),
  def("insurance", "국민연금·건강보험·고용·산재보험 납부", "254", "예수금"),
  def("withholding", "원천세·지방소득세 납부", "254", "예수금"),
  def("vat", "부가세 납부·환급", "261", "미지급세금"),
  def("corp_tax", "법인세·종합소득세 납부", "261", "미지급세금"),
  def("tax_other", "지방세·그 밖 세금", "817", "세금과공과"),
  def("loan_short", "대출 원금 (1년 안)", "260", "단기차입금"),
  def("loan_long", "대출 원금 (1년 넘음)", "293", "장기차입금"),
  def("loan_interest", "대출 이자", "931", "이자비용"),
  def("owner_out", "대표가 가져간 돈", "134", "가지급금"),
  def("owner_in", "대표가 넣은 돈", "257", "가수금"),
  def("deposit", "보증금", "232", "임차보증금"),
  def("card_fee", "카드사가 뗀 수수료", "831", "지급수수료"),
  def("interest_income", "예금 이자", "901", "이자수익"),
  def("misc_income", "보조금·보험금", "930", "잡이익"),
  def("unknown_out", "무슨 돈인지 확인할 출금 (「그 밖」)", "134", "가지급금"),
  def("unknown_in", "무슨 돈인지 확인할 입금 (「그 밖」)", "257", "가수금"),
];

/** 세무사 자료의 계정 표에 통장 계정을 더한다 (관리자가 바꾼 것 반영) */
export function withBankAccounts(map: AccountMap, overrides: AccountOverride[] | null | undefined): AccountMap {
  const out: AccountMap = { ...map };
  for (const d of BANK_ACCOUNT_DEFAULTS) out[d.key] = { code: d.code, name: d.name, custom: false };
  for (const o of overrides ?? []) if (out[o.key] && o.key.startsWith("bank:") && /^\d{3,6}$/.test(o.code) && o.name.trim()) out[o.key] = { code: o.code, name: o.name.trim(), custom: true };
  return out;
}

/* ── 전표 ─────────────────────────────────────────────────────── */

export const BANK_SOURCES = ["카드대금", "월급", "세금·보험", "대출", "어음", "이체", "계약금", "대표 돈", "보증금", "그 밖 입금", "그 밖 출금"] as const;
export type BankVoucherSource = (typeof BANK_SOURCES)[number];
export const isBankVoucher = (v: Voucher) => (BANK_SOURCES as readonly string[]).includes(v.source);
const ASK = "세무사 확인", INSURANCE = ["국민연금", "건강보험", "고용·산재보험", "4대보험"];
export const BANK_FLAG_HINT: Record<string, string> = {
  [ASK]: "대표가 넣거나 가져간 돈, 보조금·보험금, 「그 밖」처럼 계정이 상황마다 다른 돈이에요. 적요를 보고 세무사와 정해 주세요.",
  "회사 부담분 나누기": "4대보험은 직원 몫(예수금)과 회사 몫(복리후생비·세금과공과)이 섞여 있어요. 세무사가 급여 자료로 나눠요.",
  "급여 자료와 맞추기": "통장에서 나간 월급이에요. 급여 전표(급여 / 예수금·미지급금)는 급여 자료로 따로 만들어요.",
  "어느 대출인지 확인": "통장에서 어느 대출인지 안 고른 돈이에요.",
  "사업자가 다른 통장": "사업자가 다른 통장끼리 옮긴 돈이에요. 사업자별로 장부를 따로 쓰면 가지급금·가수금으로 나눠야 해요.",
  "거래처 외상에 안 넣음": "거래처가 돌려준 돈인데 외상값에는 반영하지 않았어요.",
};

type Draft = { date: string; source: BankVoucherSource; partner: string; memo: string; lines: [Side, string, number][]; flags?: string[] };
const period = (p: string | null) => (p ? `${p.slice(0, 4)}년 ${Number(p.slice(5, 7))}월분` : "");
const join = (...x: (string | null | undefined)[]) => x.map((s) => (s ?? "").replace(/\s+/g, " ").trim()).filter(Boolean).join(" · ").slice(0, 60);
const cashKey = (method: string) => (/현금/.test(method) ? "cash" : /카드/.test(method) ? "card_receipt" : "bank");

function draftRow(r: FlowRow): Draft | null {
  const a = r.amount, out = r.dir === "out";
  const pay = (source: BankVoucherSource, key: string, partner: string, memo: string, flags: string[] = []): Draft =>
    ({ date: r.d, source, partner, memo, flags, lines: out ? [["차변", key, a], ["대변", "bank", a]] : [["차변", "bank", a], ["대변", key, a]] });
  const loanKey = r.long_term ? "bank:loan_long" : "bank:loan_short", loanFlag = r.lender ? [] : ["어느 대출인지 확인"];
  switch (r.kind) {
    case "card_settlement": return pay("카드대금", "accrued", r.card ?? r.party, join("카드대금", r.account));
    case "payroll": return pay("월급", "bank:payroll", "직원", join("월급", period(r.period), r.n > 1 ? `${r.n}건` : "", r.account), ["급여 자료와 맞추기"]);
    case "tax": {
      const l = r.label ?? "";
      const key = INSURANCE.includes(l) ? "insurance" : l === "원천세" || l === "지방소득세" ? "withholding" : l === "부가세" ? "vat" : l === "법인세·종합소득세" ? "corp_tax" : "tax_other";
      return pay("세금·보험", `bank:${key}`, r.party || l, join(l, period(r.period), r.account), key === "insurance" ? ["회사 부담분 나누기"] : key === "tax_other" ? [ASK] : []);
    }
    case "loan_principal": return pay("대출", loanKey, r.lender ?? r.party, join("원금 갚음", r.loan, r.account), loanFlag);
    case "loan_interest": return pay("대출", "bank:loan_interest", r.lender ?? r.party, join("대출 이자", r.loan, r.account), loanFlag);
    case "loan_in": return pay("대출", loanKey, r.lender ?? r.party, join("대출금 받음", r.loan, r.account), loanFlag);
    case "bill": return pay("어음", "note_payable", r.party, join("어음 갚음", r.note, r.account));
    case "advance": return pay("계약금", "bank:advance", r.customer ?? r.party, join(out ? "계약금 돌려줌" : "계약금 받음", r.note, r.account));
    case "owner": return pay("대표 돈", out ? "bank:owner_out" : "bank:owner_in", "대표", join(r.note, r.account), [ASK]);
    case "deposit": return pay("보증금", "bank:deposit", r.party, join(r.note, r.account), [ASK]);
    case "card_payout": return {
      date: r.d, source: "그 밖 입금", partner: r.party || "카드사", memo: join("카드사 입금", r.fee ? `수수료 ${r.fee.toLocaleString("ko-KR")}원` : "", r.account),
      lines: [["차변", "bank", a], ...(r.fee ? [["차변", "bank:card_fee", r.fee] as [Side, string, number]] : []), ["대변", "card_receipt", a + r.fee]],
    };
    case "interest_income": return pay("그 밖 입금", "bank:interest_income", r.party, join("예금 이자", r.account));
    case "insurance": case "subsidy": return pay("그 밖 입금", "bank:misc_income", r.party, join(r.kind === "subsidy" ? "보조금" : "보험금", r.note, r.account), [ASK]);
    case "tax_refund": return pay("그 밖 입금", "bank:vat", r.party, join("세금 환급", r.note, r.account), [ASK]);
    // 외상값에 넣은 환불은 거래처 출금(마이너스)으로 이미 나갔다
    case "vendor_refund": return r.posted ? null : pay("그 밖 입금", "payable", r.vendor ?? r.party, join("거래처 환불", r.note, r.account), ["거래처 외상에 안 넣음"]);
    default: return pay(out ? "그 밖 출금" : "그 밖 입금", out ? "bank:unknown_out" : "bank:unknown_in", r.party, join(r.note, r.account), [ASK]);
  }
}

/** 받은 방법이 「계약금」인 입금은 새로 들어온 돈이 아니라 맡아 둔 돈을 쓴 것이다. 원래 입금 전표에서 빼서 따로 만든다 */
export function splitAdvanceReceipts(d: ExportData): { data: ExportData; used: ExportReceipt[] } {
  const isUse = (r: ExportReceipt) => r.kind === "payment" && (r.method ?? "").trim() === "계약금";
  return { data: { ...d, receipts: d.receipts.filter((r) => !isUse(r)) }, used: d.receipts.filter(isUse) };
}

export function bankVouchers(flow: BankFlow | null, used: ExportReceipt[], accounts: AccountMap): Voucher[] {
  const drafts: Draft[] = [
    ...(flow?.rows ?? []).filter((r) => r.amount).map(draftRow).filter((x): x is Draft => !!x),
    ...(flow?.transfers ?? []).map((t): Draft => ({ date: t.d, source: "이체", partner: t.to, memo: join(`${t.from} → ${t.to}`), lines: [["차변", "bank", t.amount], ["대변", "bank", t.amount]], flags: t.inter ? ["사업자가 다른 통장"] : [] })),
    ...(flow?.advances ?? []).map((a): Draft => ({ date: a.d, source: "계약금", partner: a.customer, memo: join("계약금 받음", a.purpose, a.method), lines: [["차변", cashKey(a.method), a.amount], ["대변", "bank:advance", a.amount]] })),
    ...(flow?.refunds ?? []).map((a): Draft => ({ date: a.d, source: "계약금", partner: a.customer, memo: join("계약금 돌려줌", a.method), lines: [["차변", "bank:advance", a.amount], ["대변", cashKey(a.method), a.amount]] })),
    ...used.filter((r) => r.amount).map((r): Draft => {
      const a = Math.abs(r.amount), lines: [Side, string, number][] = [["차변", "bank:advance", a], ["대변", "receivable", a]];
      return { date: r.d, source: "계약금", partner: r.customer, memo: "맡아 둔 계약금 쓰기", lines: r.amount < 0 ? lines.map(([s, k, v]) => [s === "차변" ? "대변" : "차변", k, v]) : lines };
    }),
  ];
  drafts.sort((a, b) => a.date.localeCompare(b.date) || BANK_SOURCES.indexOf(a.source) - BANK_SOURCES.indexOf(b.source) || a.partner.localeCompare(b.partner, "ko"));
  // 출처 이름만 더 있는 같은 모양이라 엑셀·합계 함수를 그대로 쓴다
  return drafts.map((v) => ({
    date: v.date, no: 0, source: v.source as unknown as Voucher["source"], partner: v.partner, bizno: "", memo: v.memo, vat: null, flags: v.flags ?? [], book: null,
    lines: v.lines.map(([side, key, amount]) => ({ side, key, amount, code: accounts[key]?.code ?? "", account: accounts[key]?.name ?? key })),
  }));
}

/** 원래 전표의 번호는 그대로 두고, 통장 전표는 그날의 뒤 번호를 준다 */
export function joinVouchers(base: Voucher[], extra: Voucher[]): Voucher[] {
  const last = new Map<string, number>();
  for (const v of base) last.set(v.date, Math.max(last.get(v.date) ?? 0, v.no));
  const more = extra.map((v) => { const no = (last.get(v.date) ?? 0) + 1; last.set(v.date, no); return { ...v, no }; });
  return [...base, ...more].sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no);
}

export const bankAccountSheetRows = (map: AccountMap): Record<string, string>[] => BANK_ACCOUNT_DEFAULTS.map((d) => ({
  구분: "통장", 쓰는곳: d.label, 계정코드: map[d.key]?.code ?? d.code, 계정과목: map[d.key]?.name ?? d.name, 더존기본: `${d.code} ${d.name}`, 바꿈: map[d.key]?.custom ? "바꿈" : "",
}));

/** 안내 시트에 덧붙일 줄 */
export function bankGuideRows(flow: BankFlow | null, vouchers: Voucher[]): Record<string, string | number>[] {
  if (!flow) return [{ 항목: "통장 전표", 내용: "통장 자료를 불러오지 못해 카드대금·월급·세금·대출·이체·계약금 전표가 빠져 있어요" }];
  const rows: [string, string | number][] = [["통장·계약금 전표", `${vouchers.filter(isBankVoucher).length}건 (카드대금·월급·세금·대출·어음·이체·계약금·대표 돈)`]];
  if (flow.payroll_hidden) rows.push(["빠진 월급 전표", `${flow.payroll_hidden}건은 한 사람 금액이 드러나서 뺐어요. 급여를 보는 사람이 내려받으면 들어가요`]);
  if (flow.pending) rows.push(["정리 안 한 통장 거래", `${flow.pending}건은 전표가 없어요. 통장·자금에서 먼저 정리해 주세요`]);
  if (flow.loans_by_hand) rows.push(["손으로 적은 대출 기록", `${flow.loans_by_hand}건은 통장과 안 이어져 전표가 없어요`]);
  if (flow.bills_by_hand) rows.push(["손으로 표시한 어음 결제", `${flow.bills_by_hand}건은 통장과 안 이어져 전표가 없어요`]);
  rows.push(["월급 전표", "이름과 개인 금액은 넣지 않고 날짜·통장별 합계만 있어요"]);
  return rows.map(([항목, 내용]) => ({ 항목, 내용 }));
}
