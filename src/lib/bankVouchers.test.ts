import { describe, expect, it } from "vitest";
import { buildVouchers, isBalanced, normalizeExport, resolveAccounts, summarizeVouchers } from "./douzoneExport";
import { BANK_ACCOUNT_DEFAULTS, bankGuideRows, bankVouchers, isBankVoucher, joinVouchers, normalizeFlow, splitAdvanceReceipts, withBankAccounts } from "./bankVouchers";

const acc = withBankAccounts(resolveAccounts([]), []);
const row = (kind: string, dir: "in" | "out", amount: number, x: Record<string, unknown> = {}) => ({ d: "2026-12-10", dir, kind, amount, fee: 0, party: "상대", account: "장흥 통장", n: 1, ...x });
const make = (...rows: Record<string, unknown>[]) => bankVouchers(normalizeFlow({ rows }), [], acc);
const text = (v: { lines: { side: string; code: string; amount: number }[] }) => v.lines.map((l) => `${l.side[0]}${l.code}:${l.amount}`).join(" ");

describe("통장 전표", () => {
  it("종류마다 차변·대변 계정", () => {
    const t = (r: Record<string, unknown>) => text(make(r)[0]);
    expect(t(row("card_settlement", "out", 100))).toBe("차253:100 대103:100");
    expect(t(row("payroll", "out", 100))).toBe("차253:100 대103:100");
    expect(t(row("tax", "out", 100, { label: "국민연금" }))).toBe("차254:100 대103:100");
    expect(t(row("tax", "out", 100, { label: "부가세" }))).toBe("차261:100 대103:100");
    expect(t(row("tax", "out", 100, { label: "지방세" }))).toBe("차817:100 대103:100");
    expect(t(row("loan_principal", "out", 100, { lender: "은행가", long_term: true }))).toBe("차293:100 대103:100");
    expect(t(row("loan_interest", "out", 100, { lender: "은행가" }))).toBe("차931:100 대103:100");
    expect(t(row("loan_in", "in", 100, { lender: "은행가" }))).toBe("차103:100 대260:100");
    expect(t(row("bill", "out", 100))).toBe("차252:100 대103:100");
    expect(t(row("owner", "in", 100))).toBe("차103:100 대257:100");
    expect(t(row("card_payout", "in", 98, { fee: 2 }))).toBe("차103:98 차831:2 대120:100");
    expect(t(row("advance", "in", 100))).toBe("차103:100 대259:100");
    expect(t(row("advance", "out", 100))).toBe("차259:100 대103:100");
  });
  it("모든 종류가 차변 = 대변이고, 외상에 넣은 환불은 또 만들지 않는다", () => {
    const kinds = ["card_settlement", "payroll", "tax", "loan_principal", "loan_interest", "loan_in", "bill", "advance", "owner", "deposit", "card_payout", "interest_income", "insurance", "subsidy", "tax_refund", "vendor_refund", "other"];
    const vs = make(...kinds.flatMap((k) => [row(k, "in", 1234, { fee: 7 }), row(k, "out", 1234)]));
    expect(vs).toHaveLength(kinds.length * 2);
    expect(vs.every(isBalanced)).toBe(true);
    expect(vs.every((v) => v.lines.every((l) => l.code))).toBe(true);
    expect(make(row("vendor_refund", "in", 100, { posted: true }))).toEqual([]);
  });
  it("계약금으로 낸 입금은 통장 입금 전표가 아니라 선수금 전표가 된다", () => {
    const d = normalizeExport({ receipts: [{ d: "2026-12-11", kind: "payment", method: "계약금", customer: "고객가", customer_id: "c", amount: 600 }, { d: "2026-12-11", kind: "payment", method: "현금", customer: "고객가", customer_id: "c", amount: 100 }] });
    const { data, used } = splitAdvanceReceipts(d);
    const base = buildVouchers(data, acc), all = joinVouchers(base, bankVouchers(null, used, acc));
    expect(all.map((v) => [v.no, v.source, text(v)])).toEqual([[1, "입금", "차101:100 대108:100"], [2, "계약금", "차259:600 대108:600"]]);
    expect(all.filter(isBankVoucher)).toHaveLength(1);
    expect(summarizeVouchers(all)).toMatchObject({ received: 100, unbalanced: 0, vouchers: 2 });
  });
  it("관리자가 바꾼 계정을 쓰고, 모르는 자료는 안내한다", () => {
    const a = withBankAccounts(resolveAccounts([]), [{ key: "bank:advance", code: "2590", name: "선수금(고객)" }, { key: "cash", code: "999", name: "무시" }]);
    expect(a["bank:advance"]).toEqual({ code: "2590", name: "선수금(고객)", custom: true });
    expect(a.cash.code).toBe("101");
    expect(new Set(BANK_ACCOUNT_DEFAULTS.map((d) => d.key)).size).toBe(BANK_ACCOUNT_DEFAULTS.length);
    expect(JSON.stringify(bankGuideRows(null, []))).toContain("불러오지 못해");
    expect(JSON.stringify(bankGuideRows(normalizeFlow({ pending: 3 }), []))).toContain("3건은 전표가 없어요");
    expect(JSON.stringify(bankGuideRows(normalizeFlow({ payroll_hidden: 2 }), []))).toContain("한 사람 금액이 드러나서");
  });
});
