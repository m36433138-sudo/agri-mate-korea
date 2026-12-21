import { describe, expect, it } from "vitest";
import {
  branchOfTab, cashSourceKeys, matchesCash, parseCashSheet, pickCashSheet, readCashFile, reasonLines, CASH_ISSUE_LABEL, toImportRows, withRunning, type CashEntry,
} from "./cashBookSheet";

const today = "2026-12-22";
const parse = (v: unknown[][], startYear?: number) => parseCashSheet(v, { today, startYear });
const HEAD = ["날짜", "구분", "적요", "거래처", "입금", "출금", "잔액", "비고"];
const issues = (v: unknown[][]) => parse(v).issues.map((i) => [i.row, i.reason]);

describe("현금 출납부 시트 읽기", () => {
  it("제목·빈 줄을 건너뛰고, 이월은 기초 잔액으로, 합계는 뺀다", () => {
    const r = parse([
      ["현 금 출 납 부 (장흥)"], [], ["단위: 원"],
      ["일 자", "구 분", "내 용", "상 호", "수 입(원)", "지 출(원)", "시 재", "메 모", "확인"],
      ["2026. 12. 1", "", "전기 이월", "", "", "", "100,000"],
      ["2026. 12. 1", "판매", "부품 대금", "고객가", "50,000", "", "150,000", "현금"],
      ["", "식대", "점심", "업체A", "", "₩20,000", "130,000"],
      ["", "", "12월 소 계", "", "50,000", "20,000", "130,000"],
      ["2026-12-03", "", "", "업체A", "", "30,000원", "100,000"],
      ["합계", "", "", "", "50,000", "50,000", "100,000"],
      ["", "", "", "", "", "", "100,000"],
    ]);
    expect(r).toMatchObject({ openingBalance: 100000, openingDate: "2026-12-01", openingFrom: "row", totalIn: 50000, totalOut: 50000, closing: 100000, sheetClosing: 100000, mismatches: 0, issues: [], yearless: false });
    expect(r.rows.map((x) => [x.row, x.date, x.direction, x.amount, x.description, x.running])).toEqual([
      [6, "2026-12-01", "in", 50000, "부품 대금", 150000], [7, "2026-12-01", "out", 20000, "점심", 130000], [9, "2026-12-03", "out", 30000, "업체A", 100000],
    ]);
    expect(r.rows[0]).toMatchObject({ category: "판매", counterparty: "고객가", memo: "현금" });
    expect(r.skipped).toEqual([{ row: 8, reason: "summary" }, { row: 10, reason: "summary" }]);
    expect(r.columns.map((c) => c.label)).toEqual(["날짜", "구분", "적요", "거래처", "입금", "출금", "잔액", "비고"]);
    expect(r.ignoredColumns).toEqual(["확인"]);
  });

  it("「이월」「합계」가 들어간 진짜 거래는 빼지 않는다", () => {
    const r = parse([HEAD, ["2026-12-01", "", "이월 상품 판매", "", "1,000", "", ""], ["2026-12-02", "", "업체A 합계 금액 결제", "", "", "500", ""], ["2026-12-03", "", "회계 자문", "", "", "100", ""]]);
    expect(r.rows).toHaveLength(3);
    expect(r).toMatchObject({ openingFrom: "none", openingBalance: 0, skipped: [] });
  });

  it("이월 줄이 없으면 첫 줄 잔액에서 거꾸로 세고, 중간 이월과 되풀이된 머리글은 뺀다", () => {
    const r = parse([HEAD, ["2026-11-30", "", "판매", "고객가", "1,000", "", "6,000"], HEAD, ["2026-12-01", "", "전월이월", "", "6,000", "", "6,000"], ["2026-12-01", "", "문구", "업체A", "", "2,000", "4,000"]]);
    expect(r).toMatchObject({ openingFrom: "derived", openingBalance: 5000, openingDate: "2026-11-30", closing: 4000, mismatches: 0 });
    expect(r.skipped).toEqual([{ row: 3, reason: "header" }, { row: 4, reason: "carry" }]);
  });

  it("시트 잔액과 다른 줄을 표시하고, 처음 어긋난 줄을 짚는다", () => {
    const r = parse([HEAD, ["", "", "기초잔액", "", "", "", "10,000"], ["2026-12-01", "", "가", "", "1,000", "", "11,000"], ["2026-12-02", "", "나", "", "", "2,000", "9,500"], ["2026-12-03", "", "다", "", "", "1,000", "8,500"], ["2026-12-04", "", "라", "", "500", "", ""]]);
    expect(r.rows.map((x) => [x.diff, x.breaks])).toEqual([[0, false], [500, true], [500, false], [null, false]]);
    expect(r).toMatchObject({ mismatches: 2, closing: 8500, sheetClosing: 8500 });
  });

  it("없는 날짜·읽지 못한 금액은 오류로 두고, 그 아래 빈 날짜에 앞 날짜를 잇지 않는다", () => {
    const v = [HEAD, ["", "", "날짜 없음", "", "1", "", ""], ["2026-12-01", "", "가", "", "1,000", "", ""], ["2026-02-30", "", "나", "", "1", "", ""], ["어제쯤", "", "다", "", "1", "", ""], ["", "", "라", "", "1", "", ""],
      ["2026-12-02", "", "마", "", "천원", "", ""], ["2026-12-02", "", "바", "", "10.5", "", ""], ["", "", "", "", "900", "", ""], ["2026-12-05", "", "금액 없음", "", "-", "0", ""]];
    expect(issues(v)).toEqual([[2, "nodate"], [4, "date"], [5, "date"], [6, "nodate"], [7, "amount"], [8, "decimal"], [9, "nolabel"]]);
    const r = parse(v);
    expect(r.rows).toHaveLength(1);
    expect(r.skipped).toEqual([{ row: 10, reason: "empty" }]);
    expect(reasonLines(r.issues, CASH_ISSUE_LABEL)).toContain("날짜가 없음: 2, 6행");
  });

  it("빼기 금액은 반대쪽으로, 입금과 출금이 같이 적힌 줄은 둘로 나눈다", () => {
    const r = parse([HEAD, ["2026-12-01", "", "입금 취소", "", "-1,000", "", "9,000"], ["2026-12-02", "", "맞바꿈", "", "5,000", "3,000", "11,000"], ["2026-12-03", "", "△ 표시", "", "", "(500)", "11,500"]]);
    expect(r.rows.map((x) => [x.direction, x.amount, x.sheetBalance])).toEqual([["out", 1000, 9000], ["in", 5000, null], ["out", 3000, 11000], ["in", 500, 11500]]);
    expect(r).toMatchObject({ openingBalance: 10000, mismatches: 0 });
  });

  it("연도 없는 날짜: 해를 넘기면 다음 해로, 마지막 줄이 오늘을 넘지 않게 짐작한다", () => {
    const v = [["날짜", "내용", "입금", "출금"], ["11/30", "가", 1, null], ["12월 31일(수)", "나", 1, null], ["1.2", "다", 1, null], ["12/20", "라", 1, null]];
    const r = parse(v.slice(0, 4));
    expect(r.rows.map((x) => x.date)).toEqual(["2025-11-30", "2025-12-31", "2026-01-02"]);
    expect(r).toMatchObject({ yearless: true, yearGuessed: true, future: 0 });
    expect(parse(v.slice(0, 4), 2024).rows[2].date).toBe("2025-01-02");
    const titled = parse([["2024년 현금출납부"], ...v.slice(0, 4)]);
    expect(titled.rows[0].date).toBe("2024-11-30");
    expect(titled.yearGuessed).toBe(false);
    expect(parse([v[0], ["12/30", "가", 1, null], ["2026-01-03", "나", 1, null], ["2/1", "다", 1, null]]).rows.map((x) => x.date)).toEqual(["2025-12-30", "2026-01-03", "2026-02-01"]);
  });

  it("월·일 칸이 따로 있거나 엑셀 날짜 숫자·두 자리 연도여도 읽는다", () => {
    const r = parse([["2026년"], ["월", "일", "적요", "수입", "지출", "잔액"], ["", "", "전기이월", "", "", 1000], [12, 1, "가", 500, null, 1500], ["", 2, "나", null, 300, 1200], ["", "", "다", null, 200, 1000], [13, 1, "라", 1, null, 1001]]);
    expect(r.rows.map((x) => x.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-02"]);
    expect(r).toMatchObject({ openingBalance: 1000, mismatches: 0, issues: [{ row: 7, reason: "date" }] });
    expect(parse([["일자", "입금", "출금"], [46357, 1, null], ["26.12.03", 1, null], ["20261204", 1, null], ["12/5/2026", 1, null]]).rows.map((x) => x.date)).toEqual(["2026-12-01", "2026-12-03", "2026-12-04", "2026-12-05"]);
  });

  it("금액이 한 칸이면 구분의 입금·출금을 본다", () => {
    const v = [["날짜", "구분", "항목", "금액"], ["2026-12-01", "입금", "가", 100], ["2026-12-02", "지출", "나", 40], ["2026-12-03", "식대", "다", 1]];
    expect(parse(v).rows.map((r) => r.direction)).toEqual(["in", "out"]);
    expect(issues(v)).toEqual([[4, "direction"]]);
  });

  it("적요와 내용이 같이 있으면 나머지를 비고에 붙이고, 계좌번호는 가린다", () => {
    const r = parse([["날짜", "내용", "적요", "입금", "출금", "비고"], ["2026-12-01", "상세", "송금", "", "1,000", "301-0000-1111-22"]]);
    expect(r.rows[0]).toMatchObject({ description: "송금" });
    expect(r.rows[0].memo).toBe("상세 · 301-****-1111-22");
  });

  it("머리글이 없으면 알려 준다", () => { expect(() => parse([["이름", "전화"], ["고객가", "-"]])).toThrow(/머리글을 찾지 못했어요/); });
});

describe("가져오기 열쇠와 파일", () => {
  const rows = parse([HEAD, ["2026-12-01", "", "점심", "업체A", "", "100", ""], ["2026-12-01", "", "점심", "업체A", "", "100", ""], ["2026-12-02", "", "점심", "업체A", "", "100", ""]]).rows;
  it("똑같은 줄도 따로, 줄이 끼어들어도 그대로, 지점마다 다르다", () => {
    const keys = cashSourceKeys("장흥", rows);
    expect(new Set(keys).size).toBe(3);
    const shifted = parse([HEAD, ["2026-11-30", "", "새 줄", "", "1", "", ""], ["2026-12-01", "", " 점 심", "업체A", "", "100", "7"], ["2026-12-01", "", "점심", "업체A", "", "100", ""], ["2026-12-02", "", "점심", "업체A", "", "100", ""]]).rows;
    expect(cashSourceKeys("장흥", shifted).slice(1)).toEqual(keys);
    expect(cashSourceKeys("강진", rows)[0]).not.toBe(keys[0]);
    expect(toImportRows("장흥", rows, "sheet_import")[1]).toMatchObject({ entry_date: "2026-12-01", seq_no: 2, direction: "out", amount: 100, source: "sheet_import", source_key: keys[1] });
  });
  it("탭 이름의 지점", () => { expect([branchOfTab("현금출납부(장흥)"), branchOfTab("현금출납부 (강진)"), branchOfTab("현금출납부")]).toEqual(["장흥", "강진", null]); });
  it("CSV 파일도 같은 규칙으로 읽고, 엑셀은 탭 이름이 같은 시트를 먼저 고른다", async () => {
    const csv = new TextEncoder().encode("현금출납부\n날짜,적요,입금,출금,잔액\n2026-12-01,판매,\"1,000\",,\"1,000\"\n");
    const file = Object.assign(new File([csv], "a.csv"), { arrayBuffer: async () => csv.slice().buffer });
    const hit = pickCashSheet(await readCashFile(file), "현금출납부(장흥)")!;
    expect(parse(hit.values).rows).toMatchObject([{ date: "2026-12-01", amount: 1000, row: 3 }]);
    const sheet = (name: string) => ({ name, values: [HEAD] });
    expect(pickCashSheet([{ name: "메모", values: [["x"]] }, sheet("현금출납부(강진)"), sheet("현금출납부 (장흥)")], "현금출납부(장흥)")!.name).toBe("현금출납부 (장흥)");
  });
});

describe("화면 계산", () => {
  const e = (o: Partial<CashEntry>): CashEntry => ({ id: "1", branch: "장흥", entry_date: "2026-12-01", seq_no: 1, direction: "in", amount: 1000, category: null, description: "부품 대금", counterparty: "고객가", memo: null, sheet_balance: null, source: "app", created_by_name: null, created_at: "", ...o });
  it("지점마다 시재를 따로 더한다", () => {
    expect(withRunning([e({}), e({ branch: "강진", amount: 5 }), e({ direction: "out", amount: 300 })], { 장흥: 100, 강진: 10 }).map((x) => x.running)).toEqual([1100, 15, 800]);
  });
  it("이름·적요·금액으로 찾는다", () => {
    expect([matchesCash(e({}), "고객가 부품"), matchesCash(e({}), "1,000원"), matchesCash(e({}), "업체A"), matchesCash(e({}), "")]).toEqual([true, true, false, true]);
  });
});
