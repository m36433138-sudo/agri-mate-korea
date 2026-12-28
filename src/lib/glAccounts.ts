/**
 * 저장된 전표(gl_vouchers, 0157)가 쓰는 계정과 손익 묶음.
 * SQL 은 계정의 열쇠(sales_goods, exp:유류비 …)만 안다. 번호·이름과 어느 묶음에 드는지는 여기 한곳에서 정한다.
 * 번호의 출처가 없는 것은 sure = false 로 두고 화면과 엑셀에 「세무사 확인 전」으로 보인다.
 */
import { BANK_ACCOUNT_DEFAULTS } from "./bankVouchers";
import { ACCOUNT_DEFAULTS, expenseKey, isUnsureAccount, type AccountDef, type AccountMap, type AccountOverride, type Side, type Voucher } from "./douzoneExport";

/** 손익 묶음. null 이면 재산·빚·돈 (손익에 안 든다) */
export type PlGroup = "sales" | "cogs" | "pay" | "cost" | "other_in" | "other_out";
export type GlAccount = AccountDef & { pl: PlGroup | null; sure: boolean };

const def = (key: string, group: AccountDef["group"], label: string, code: string, name: string): AccountDef => ({ key, group, label, code, name });
/** 결산 전표에만 쓰는 계정. 번호는 더존 기본으로 짐작한 값이라 모두 세무사 확인 전 */
export const CLOSE_ACCOUNT_DEFAULTS: AccountDef[] = [
  def("cogs:machine", "재고", "판 기계의 산 값", "451", "상품매출원가"),
  def("cogs:repair", "재고", "재고 기계 고치는 데 쓴 부품", "451", "상품매출원가"),
  def("pay:wage", "지출", "급여 (직원 모두의 합계)", "802", "직원급여"),
  def("pay:insurance", "지출", "4대보험 회사 몫", "811", "복리후생비"),
  def("pay:other", "외상", "급여에서 뗀 그 밖의 돈", "254", "예수금"),
  def("asset:dep", "지출", "감가상각비", "818", "감가상각비"),
  def("asset:acc:건물", "재고", "건물 감가상각 누계", "203", "감가상각누계액"),
  def("asset:acc:기계장치", "재고", "기계장치 감가상각 누계", "207", "감가상각누계액"),
  def("asset:acc:차량", "재고", "차량 감가상각 누계", "209", "감가상각누계액"),
  def("asset:acc:비품", "재고", "비품 감가상각 누계", "213", "감가상각누계액"),
];
/** 상황마다 계정이 다르거나 번호끼리 어긋나는 통장 계정 */
const BANK_ASK = ["tax_other", "owner_out", "owner_in", "deposit", "misc_income", "unknown_out", "unknown_in", "loan_interest"].map((k) => `bank:${k}`);

export function plGroup(key: string): PlGroup | null {
  if (key.startsWith("sales_")) return "sales";
  if (key === "cogs" || key.startsWith("cogs:")) return "cogs";
  if (key === "pay:wage" || key === "pay:insurance") return "pay";
  if (key === "exp:부품 매입") return null; // 재고(146)로 들어간다. 쓴 만큼은 부품 원가로 센다
  if (key === "exp:이자" || key === "bank:loan_interest") return "other_out";
  if (key === "bank:interest_income" || key === "bank:misc_income") return "other_in";
  if (key.startsWith("exp:") || key === "asset:dep" || key === "bank:tax_other" || key === "bank:card_fee") return "cost";
  return null;
}
const isClose = (key: string) => CLOSE_ACCOUNT_DEFAULTS.some((d) => d.key === key);
export const isSure = (key: string, custom = false) => custom || !(isUnsureAccount(key, false) || BANK_ASK.includes(key) || (isClose(key) && !key.startsWith("cogs")));
export const ALL_ACCOUNTS: GlAccount[] = [...ACCOUNT_DEFAULTS, ...BANK_ACCOUNT_DEFAULTS, ...CLOSE_ACCOUNT_DEFAULTS].map((d) => ({ ...d, pl: plGroup(d.key), sure: isSure(d.key) }));
const BY_KEY = new Map(ALL_ACCOUNTS.map((a) => [a.key, a]));

/** 전표의 계정 열쇠 → 화면이 아는 열쇠 (없는 지출 분류는 「기타」) */
export const glKey = (k: string): string => (k.startsWith("exp:") ? expenseKey(k.slice(4)) : k);
export const accountOf = (k: string): GlAccount | undefined => BY_KEY.get(glKey(k));

/** 번호·이름 (관리자가 바꾼 것 반영). 세무사 자료 화면과 같은 표를 쓴다 */
export function glAccountMap(overrides: AccountOverride[] | null | undefined): AccountMap {
  const map: AccountMap = Object.fromEntries(ALL_ACCOUNTS.map((d) => [d.key, { code: d.code, name: d.name, custom: false }]));
  for (const o of overrides ?? []) if (map[o.key] && /^\d{3,6}$/.test(o.code) && o.name.trim()) map[o.key] = { code: o.code, name: o.name.trim(), custom: true };
  return map;
}

/* ── 저장된 전표 ─────────────────────────────────────────────── */
export type GlLine = { k: string; s: "D" | "C"; a: number };
export type GlVoucher = {
  id: string; key: string; kind: "auto" | "adjust"; grp: "trade" | "close" | "adjust"; source: string; origin_type: string | null; origin_id: string | null; d: string;
  company_id: string | null; branch: string | null; partner: string | null; bizno: string | null; memo: string | null; vat: { code: string; supply: number; vat: number; total: number } | null;
  flags: string[]; lines: GlLine[]; frozen: boolean; for_month: string | null; total: number; updated_at: string;
  detail: { source: string; d: string; partner: string | null; was: number; now: number; why: string }[] | null;
};
const VAT_NAME: Record<string, string> = { 11: "과세", 12: "영세", 13: "면세", 51: "과세", 52: "영세", 53: "면세", 57: "카과", 58: "카면", 61: "현과" };
const ORDER = ["매출", "매출 취소", "환불", "입금", "할인", "대물", "매입", "매입 반품", "출금", "지출"];
/** 더존 엑셀을 만드는 함수(vatSheetRows · generalSheetRows · journalSheetRows)가 읽는 모양으로. 금액을 몰라 비워 둔 것은 뺀다 */
export function toVouchers(rows: GlVoucher[], accounts: AccountMap): Voucher[] {
  const at = (s: string) => { const i = ORDER.indexOf(s); return i < 0 ? 99 : i; };
  const list = rows.filter((r) => r.lines.length).sort((a, b) => a.d.localeCompare(b.d) || at(a.source) - at(b.source) || a.key.localeCompare(b.key));
  const seq = new Map<string, number>();
  return list.map((r) => {
    const no = (seq.get(r.d) ?? 0) + 1; seq.set(r.d, no);
    return {
      date: r.d, no, source: r.source as Voucher["source"], partner: r.partner ?? "", bizno: r.bizno ?? "", memo: r.memo ?? "", flags: r.flags, book: null,
      vat: r.vat ? { ...r.vat, name: VAT_NAME[r.vat.code] ?? "" } : null,
      lines: r.lines.map((l) => { const key = glKey(l.k), acc = accounts[key]; return { side: (l.s === "D" ? "차변" : "대변") as Side, key, amount: l.a, code: acc?.code ?? "", account: acc?.name ?? key }; }),
    };
  });
}
