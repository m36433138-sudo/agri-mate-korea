import { describe, expect, it } from "vitest";
import type { Settlement } from "@/lib/yanmarSettlement";
import {
  billNoTail, billView, earlyOfSettlement, earlyPayload, excelDate, feeCheck, feeSum, financeGap, financeMonthly, guessStatementMonth, isYanmarDirect,
  methodOf, openBills, parseEarlySheet, parseEarlyWorkbook, parsedBillProblems, saleMonthOf, type Bill, type EarlyStatement,
} from "@/lib/yanmarEarlyPay";

// 모두 지어낸 숫자·어음번호. 엑셀 날짜 일련번호: 46000 = 2025-12-09
const HEAD1 = ["구 분", null, null, null, "대리점 조기결제 대상 ", null, null, null, null, null, null, null, null, null, null, "현금결제율", "조기결제 수수료 현황"];
const HEAD2 = ["지역", "대리점", "대리점", "거래유형", "매출월", "기종", "금액(A)", "어음번호", "만기일자\r\n(발행일)", "정상결제일\r\n(실결제일)", "조기결제\r\n제한일", "어음\r\n유형",
  "유형", "일자", "금액(B)", null, "개월", null, "율(%)", "금액", null, "발행\r\n일자", "금액", "어음번호", "만기\r\n일자", "실만기일", null];
const row = (o: Partial<Record<number, unknown>>) => { const r: unknown[] = Array(27).fill(null); for (const [k, v] of Object.entries(o)) r[Number(k)] = v; return r; };
const SHEET: unknown[][] = [
  ["조기결제 접수 양식"], [], HEAD1, HEAD2,
  row({ 0: "가도", 1: "장흥", 2: "장흥", 3: "어음", 4: "26년03월", 5: "트랙터, 부품", 6: 1_000_000, 7: "00120260410000000001", 8: 46100, 9: 46130, 11: "전자", 12: "판매금융", 13: "4월", 14: 400_000, 15: 0.03, 16: 2, 17: "개월", 18: 0.015, 19: 6_000 }),
  row({ 1: "장흥", 12: "현금", 13: 46040, 14: 600_000, 15: 0.03, 16: 2, 17: "개월", 18: 0.015, 19: 9_000 }),
  row({ 1: "장흥", 15: 0.03, 17: "개월", 18: "0.0%", 19: 0 }),
  row({ 1: "장흥", 4: "26년03월", 5: "콤바인", 6: 2_000_000, 7: "00120260410000000002", 8: 46100, 9: 46160, 10: 46130, 11: "전자", 12: "융자금", 13: "4월", 14: 500_000, 15: 0.03, 16: 1, 17: "개월", 18: 0.0075, 19: 3_750,
    21: 46050, 22: 1_500_000, 23: "00120260430000000009", 24: 46160, 25: 46160 }),
  row({ 0: "나도", 1: "다른대리점", 2: "다른대리점", 3: "어음", 4: "26년03월", 5: "트랙터", 6: 9_000_000, 7: "00120260410000000777", 12: "현금", 13: 46040, 14: 9_000_000, 16: 1, 18: 0.0075, 19: 67_500 }),
  row({ 1: "다른대리점", 12: "현금", 13: 46041, 14: 1, 19: 1 }),
  row({ 6: 12_000_000, 14: 10_500_001, 19: 86_251 }),
];

const bill = (o: Partial<Bill> = {}): Bill => ({
  id: "b1", branch: "장흥", sale_month: "2026-03-01", items: "트랙터", amount: 1_000_000, bill_no: "00120260410000000001", bill_type: "전자", issued_on: null,
  due_on: "2026-06-30", nominal_due_on: null, early_limit_on: null, parent_bill_id: null, statement_id: "s1", settled_on: null, settled_note: null, note: null, payments: [], ...o,
});
const pay = (method: "판매금융" | "융자금" | "현금", amount: number, o: object = {}) => ({ id: `p${amount}`, statement_id: "s1", method, paid_on: null, paid_label: "4월", amount, months: 2, rate: 0.015, fee: Math.round(amount * 0.015), ...o });
const settlement = (o: Partial<Settlement> = {}): Settlement => ({
  id: "st", settle_month: "2026-04-01", branch: "장흥", carry_over: 0, bill_cash_fee: 0, e_bill_issue_on: null, cash_due_on: null, adjustments: [], file_path: null, source: "manual", note: null, lines: [], ...o,
});

describe("얀마 조기결제 엑셀", () => {
  it("날짜·매출월·유형을 읽는다", () => {
    expect(excelDate(46000)).toBe("2025-12-09");
    expect(excelDate("2026-07-27")).toBe("2026-07-27");
    expect(excelDate("26.7.5")).toBe("2026-07-05");
    expect(excelDate("7월")).toBeNull();
    expect(saleMonthOf("26년06월")).toBe("2026-06-01");
    expect(saleMonthOf("2026-11")).toBe("2026-11-01");
    expect(methodOf("판매금융")).toBe("판매금융");
    expect(methodOf("융자금")).toBe("융자금");
    expect(methodOf(" 현금 ")).toBe("현금");
    expect(methodOf(null)).toBeNull();
  });

  it("우리 대리점 어음만 읽고, 어음마다 조기결제 줄과 수정어음을 묶는다", () => {
    const r = parseEarlySheet(SHEET)!;
    expect(r.bills).toHaveLength(2);
    expect(r.otherDealerRows).toBe(2);
    const [a, b] = r.bills;
    expect(a).toMatchObject({ branch: "장흥", sale_month: "2026-03-01", items: "트랙터, 부품", amount: 1_000_000, bill_no: "00120260410000000001", bill_type: "전자", early_limit_on: null, revised: null });
    expect(a.due_on).toBe(excelDate(46130));
    expect(a.payments.map((p) => [p.method, p.amount, p.fee, p.paid_on, p.paid_label])).toEqual([
      ["판매금융", 400_000, 6_000, null, "4월"], ["현금", 600_000, 9_000, excelDate(46040), null],
    ]);
    expect(b.payments).toHaveLength(1);
    expect(b.early_limit_on).toBe(excelDate(46130));
    expect(b.revised).toEqual({ issued_on: excelDate(46050), amount: 1_500_000, bill_no: "00120260430000000009", due_on: excelDate(46160) });
    expect(feeSum(r.bills)).toBe(18_750);
    expect(parsedBillProblems(a)).toEqual([]);
    expect(parsedBillProblems(b)).toEqual([]);
  });

  it("양식이 아니면 null, 통합 문서에서는 우리 어음이 있는 첫 시트", () => {
    expect(parseEarlySheet([["요율표"], ["가", 0.03]])).toBeNull();
    const w = parseEarlyWorkbook([{ name: "요율", rows: [["가", 0.03]] }, { name: "상세", rows: SHEET }]);
    expect(w?.sheet).toBe("상세");
    expect(parseEarlyWorkbook([{ name: "요율", rows: [["가", 0.03]] }])).toBeNull();
  });

  it("검산: 남은 금액과 수정어음, 수수료 = 금액 × 율", () => {
    const r = parseEarlySheet(SHEET)!;
    const wrong = { ...r.bills[1], revised: { ...r.bills[1].revised!, amount: 1_400_000 } };
    expect(parsedBillProblems(wrong)).toEqual(["남은 금액과 수정어음 금액이 달라요"]);
    const fee = { ...r.bills[0], payments: [{ ...r.bills[0].payments[0], fee: 7_000 }, r.bills[0].payments[1]] };
    expect(parsedBillProblems(fee)).toEqual(["판매금융 수수료가 금액×율과 달라요"]);
    expect(parsedBillProblems({ ...r.bills[0], payments: [r.bills[0].payments[0]] })).toEqual(["남은 금액이 있는데 수정어음이 안 적혀 있어요"]);
  });

  it("몇 월 내역인지: 갚은 날짜·「4월」 글자 → 파일 이름", () => {
    const r = parseEarlySheet(SHEET)!;
    expect(guessStatementMonth(r.bills, "x.xlsx", "2026-05-02")).toBe(`${excelDate(46040)!.slice(0, 4)}-04-01`);
    expect(guessStatementMonth([], "26년_08월_조기결제.xlsx", "2026-09-01")).toBe("2026-08-01");
    expect(guessStatementMonth([], "26.07.31._조기결제내역.xlsx", "2026-09-01")).toBe("2026-07-01");
  });

  it("저장 꾸러미는 고른 지점 어음만", () => {
    const r = parseEarlySheet(SHEET)!;
    const p = earlyPayload({ branch: "강진", statement_month: "2026-04-01", source_file: "a.xlsx", bills: r.bills, replace: false });
    expect(p.bills).toHaveLength(0);
    expect(earlyPayload({ branch: "장흥", statement_month: "2026-04-01", source_file: null, bills: r.bills, replace: true }).bills).toHaveLength(2);
  });
});

describe("어음 상태", () => {
  it("미리 다 갚음 · 수정어음으로 바뀜 · 남은 어음 · 만기 지남 · 만기에 결제함", () => {
    const paid = bill({ payments: [pay("판매금융", 400_000), pay("현금", 600_000)] });
    const orig = bill({ id: "b2", amount: 2_000_000, payments: [pay("융자금", 500_000)] });
    const child = bill({ id: "b3", amount: 1_500_000, parent_bill_id: "b2", due_on: "2026-07-31", bill_no: "00120260430000000009" });
    const all = [paid, orig, child];
    expect(billView(paid, all, "2026-05-01")).toMatchObject({ paid: 1_000_000, remaining: 0, state: "paid" });
    expect(billView(orig, all, "2026-05-01")).toMatchObject({ paid: 500_000, replaced: 1_500_000, remaining: 0, state: "replaced" });
    expect(billView(child, all, "2026-05-01")).toMatchObject({ remaining: 1_500_000, state: "open", daysLeft: 91 });
    expect(billView(child, all, "2026-08-02").state).toBe("overdue");
    expect(billView({ ...child, settled_on: "2026-07-31" }, all, "2026-08-02").state).toBe("settled");
    expect(openBills(all, "2026-05-01").map((x) => x.bill.id)).toEqual(["b3"]);
    expect(billNoTail("00120260430000000009")).toBe("…000009");
    expect(billNoTail(null)).toBe("번호 없음");
  });
});

describe("정산서와 견주기", () => {
  const st: EarlyStatement = { id: "s1", branch: "장흥", statement_month: "2026-04-01", fee_total: 18_750, source_file: null, note: null };

  it("수수료 합계 ↔ 정산서 조기결제수수료", () => {
    const ok = settlement({ adjustments: [{ label: "조기결제수수료", amount: -18_750, side: "pay" }, { label: "과입금", amount: -5, side: "pay" }] });
    expect(feeCheck(st, [ok])).toEqual({ hasSettlement: true, settlementFee: 18_750, statementFee: 18_750, diff: 0 });
    expect(feeCheck(st, [settlement({ adjustments: [{ label: "조기결제수수료", amount: -20_000, side: "pay" }] })]).diff).toBe(1_250);
    expect(feeCheck(st, [settlement()])).toMatchObject({ hasSettlement: true, settlementFee: null, diff: null });
    expect(feeCheck(st, [settlement({ branch: "강진" })]).hasSettlement).toBe(false);
    const e = earlyOfSettlement(ok, [st], [bill({ payments: [pay("현금", 600_000)] })]);
    expect(e.statement?.id).toBe("s1");
    expect(e.payments).toHaveLength(1);
    expect(e.diff).toBe(0);
    expect(earlyOfSettlement(ok, [], []).statement).toBeNull();
  });

  it("판매금융·융자금: 얀마 쪽(조기결제에 쓴 것 + 정산서 잔액)과 고객 입금, 전환일 전 달은 비교 안 함", () => {
    const bills = [bill({ payments: [pay("판매금융", 400_000), pay("현금", 600_000)] }), bill({ id: "b2", payments: [pay("융자금", 500_000, { statement_id: null, paid_on: "2026-05-11", paid_label: null })] })];
    const settlements = [
      settlement({ adjustments: [{ label: "판매금융잔액", amount: -100_000, side: "pay" }, { label: "융자금잔액", amount: -30_000, side: "pay" }, { label: "조기결제수수료", amount: -1, side: "pay" }] }),
      settlement({ id: "st2", settle_month: "2026-05-01", adjustments: [{ label: "융자금잔액", amount: -70_000, side: "pay" }] }),
    ];
    const payments = [
      { paid_date: "2026-05-03", method: "융자금", amount: 560_000, customer_id: "c1", customer_name: "고객가" },
      { paid_date: "2026-05-20", method: "판매금융", amount: 40_000, customer_id: "c2", customer_name: "고객나" },
      { paid_date: "2026-05-21", method: "계좌이체", amount: 999, customer_id: "c2", customer_name: "고객나" },
    ];
    payments.push({ paid_date: "2026-06-02", method: "융자금", amount: 77_000, customer_id: "c1", customer_name: "고객가" });
    const rows = financeMonthly({ bills, statements: [st], settlements, payments, switchDate: "2026-05-01" }).slice(1);
    // 6월은 정산서도 조기결제 내역도 아직 없어 견주지 않는다
    expect(financeMonthly({ bills, statements: [st], settlements, payments, switchDate: "2026-05-01" })[0]).toMatchObject({ month: "2026-06-01", waiting: true, diff: null, oursTotal: 77_000 });
    expect(rows.map((r) => r.month)).toEqual(["2026-05-01", "2026-04-01"]);
    expect(rows[1]).toMatchObject({ used: { sales: 400_000, loan: 0 }, left: { sales: 100_000, loan: 30_000 }, yanmar: 530_000, oursTotal: 0, diff: null });
    expect(rows[0]).toMatchObject({ used: { sales: 0, loan: 500_000 }, left: { sales: 0, loan: 70_000 }, yanmar: 570_000, ours: { sales: 40_000, loan: 560_000 }, oursTotal: 600_000, diff: 30_000 });
    expect(financeGap(rows)).toBe(30_000);
    expect(isYanmarDirect("융자금")).toBe(true);
    expect(isYanmarDirect("계좌이체")).toBe(false);
  });
});
