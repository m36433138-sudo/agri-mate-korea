import { describe, expect, it } from "vitest";
import {
  branchCheck, branchOfTab, carryHasNote, cashSourceKeys, matchesCash, parseCashSheet, parseCashText, pickCashSheet, readCashFile, reasonLines, CASH_ISSUE_LABEL, toImportRows, withRunning, type CashEntry,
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

  it("뒤에 설명이 붙은 기초 잔액 줄도 이월로 읽고 그 글을 돌려준다", () => {
    const head = ["날짜", "내용", "거래처", "입금", "출금", "잔액"];
    const r = parse([head, ["2026-06-10", "기초 잔액(지역 상품권 10만원) , 동전 제외", "", "636,000", "0", "636,000"], ["2026-06-11", "부품 대금", "고객가", "50,000", "", "686,000"]]);
    expect(r).toMatchObject({ openingFrom: "row", openingBalance: 636000, openingDate: "2026-06-10", openingNote: "기초 잔액(지역 상품권 10만원) , 동전 제외", mismatches: 0, issues: [], skipped: [] });
    expect(r.rows.map((x) => [x.description, x.running])).toEqual([["부품 대금", 686000]]);
    expect(carryHasNote(r.openingNote)).toBe(true);
    const plain = parse([head, ["", "전월에서 이월", "", "", "", "1,000"], ["2026-06-11", "가", "", "1", "", "1,001"]]);
    expect(plain).toMatchObject({ openingFrom: "row", openingBalance: 1000, openingNote: "전월에서 이월" });
    expect([carryHasNote(plain.openingNote), carryHasNote(null)]).toEqual([false, false]);
    expect(parse([head, ["2026-06-10", "전기이월 (금고 현금)", "", "", "", "500"], ["2026-06-11", "가", "", "1", "", "501"]])).toMatchObject({ openingFrom: "row", openingBalance: 500 });
    const normal = parse([head, ["2026-06-10", "이월 상품 판매", "", "1,000", "", ""], ["2026-06-11", "기초 공사비", "업체A", "", "500", ""]]);
    expect(normal.rows.map((x) => x.description)).toEqual(["이월 상품 판매", "기초 공사비"]);
    expect(normal).toMatchObject({ openingFrom: "none", openingNote: null, skipped: [] });
  });

  it("머리글이 빈 뒤쪽 메모 열은 비고로 붙이고, 이름 있는 모르는 열은 그대로 안 쓴다", () => {
    const r = parse([
      ["날짜", "내용", "거래처", "입금", "출금", "잔액", ""],
      ["2026-06-11", "부품 대금", "고객가", "50,000", "", "50,000", "(잔고 맞음)"],
      ["2026-06-12", "점심", "업체A", "", "20,000", "30,000", ""],
      ["", "", "", "", "", "", "잔고맞음"],
      ["2026-06-13", "송금", "", "", "10,000", "20,000", "301-0000-1111-22"],
    ]);
    expect(r.rows.map((x) => x.memo)).toEqual(["(잔고 맞음)", null, "301-****-1111-22"]);
    expect(r).toMatchObject({ mismatches: 0, issues: [], skipped: [], ignoredColumns: [] });
    expect(r.columns[r.columns.length - 1]).toEqual({ label: "비고(이름 없는 열)", header: "G열" });
    const named = parse([["날짜", "내용", "입금", "출금", "잔액", "확인", ""], ["2026-06-11", "가", "1,000", "", "1,000", "맞음", 5]]);
    expect(named.ignoredColumns).toEqual(["확인"]);
    expect(named.rows[0].memo).toBeNull();
    expect(named.columns.map((c) => c.label)).not.toContain("비고(이름 없는 열)");
  });

  it("한 줄에 입금·출금이 같이 있으면 둘로 나누고 뒤쪽에만 시트 잔액을 붙인다", () => {
    const r = parse([["날짜", "내용", "입금", "출금", "잔액"], ["2026-06-11", "가", "10,000", "", "10,000"], ["2026-06-12", "맞바꿈", "5,000", "3,000", "12,000"]]);
    expect(r.rows.map((x) => [x.row, x.direction, x.amount, x.sheetBalance, x.running])).toEqual([[2, "in", 10000, 10000, 10000], [3, "in", 5000, null, 15000], [3, "out", 3000, 12000, 12000]]);
    expect(r).toMatchObject({ mismatches: 0, closing: 12000 });
  });

  it("연도 없는 6/16·10-14 날짜, 쉼표 없는 숫자, 빈 줄이 섞여도 읽는다", () => {
    const r = parse([["날짜", "내용", "입금", "출금", "잔액"], ["6/16", "가", 10000, "", 10000], [], ["", "", "", "", ""], ["10-14", "나", "", "3000", "7000"], ["", "", "", "", "7000"], ["10-14", "다", "1500", "", 8500]]);
    expect(r.rows.map((x) => [x.row, x.date, x.direction, x.amount])).toEqual([[2, "2026-06-16", "in", 10000], [5, "2026-10-14", "out", 3000], [7, "2026-10-14", "in", 1500]]);
    expect(r).toMatchObject({ yearless: true, mismatches: 0, issues: [], skipped: [], closing: 8500 });
  });

  it("날짜를 잘못 적은 줄은 오류로 두고, 날짜를 골라 주면 그 줄부터 다시 이어진다", () => {
    const v = [["날짜", "내용", "입금", "출금", "잔액"], ["7/1", "가", "10,000", "", "10,000"], ["76", "나", "", "3,000", "7,000"], ["", "다", "", "1,000", "6,000"], ["7/6", "라", "2,000", "", "8,000"]];
    const bad = parseCashSheet(v, { today });
    expect(bad.issues).toEqual([{ row: 3, reason: "date", raw: "76", preview: "나 · 출금 3,000" }, { row: 4, reason: "nodate", raw: "", preview: "다 · 출금 1,000" }]);
    expect(bad.rows).toHaveLength(2);
    expect(bad.mismatches).toBe(1);
    const fixed = parseCashSheet(v, { today, dateOverrides: { 3: "2026-07-06" } });
    expect(fixed.rows.map((x) => [x.row, x.date, x.running])).toEqual([[2, "2026-07-01", 10000], [3, "2026-07-06", 7000], [4, "2026-07-06", 6000], [5, "2026-07-06", 8000]]);
    expect(fixed).toMatchObject({ issues: [], mismatches: 0, closing: 8000 });
    expect(parseCashSheet(v, { today, dateOverrides: { 3: "2026-02-30" } }).issues.map((i) => i.row)).toEqual([3, 4]);
    expect(parseCashSheet(v, { today, dateOverrides: { 4: "2026-07-06" } }).issues.map((i) => i.row)).toEqual([3]);
  });

  it("기초 잔액 줄의 금액을 읽지 못하면 0원으로 치지 않고 오류로 남긴다", () => {
    const head = ["날짜", "내용", "입금", "출금", "잔액"];
    const bad = parse([head, ["2026-06-10", "기초 잔액", "", "", "확인 필요"], ["2026-06-11", "가", "1,000", "", ""]]);
    expect(bad.issues).toEqual([{ row: 2, reason: "amount", preview: "기초 잔액 · 잔액 「확인 필요」" }]);
    expect(bad).toMatchObject({ openingFrom: "none", openingUnread: { row: 2 }, openingNote: null, skipped: [] });
    expect(bad.rows).toHaveLength(1);
    // 첫 거래 줄에 잔액이 있으면 거기서 거꾸로 세지만, 오류는 그대로 남아 확인을 받는다
    const derived = parse([head, ["", "전기이월", "", "", "1,000.5"], ["2026-06-11", "가", "1,000", "", "6,000"], ["2026-06-12", "전월이월", "", "", "6,000"]]);
    expect(derived).toMatchObject({ openingFrom: "derived", openingBalance: 5000, openingUnread: { row: 2 }, issues: [{ row: 2, reason: "decimal" }], skipped: [{ row: 4, reason: "carry" }] });
    // 입금 칸은 읽혀도 잔액 칸을 못 읽으면 확정하지 않는다. 금액 칸이 모두 빈 이월 줄도 0원으로 치지 않는다
    expect(parse([head, ["", "기초잔액", "5,000", "", "301-0000-1111-22 확인"], ["2026-06-11", "가", "1", "", ""]]).issues).toEqual([{ row: 2, reason: "amount", preview: "기초잔액 · 입금 「5,000」 · 잔액 「301-****-1111-22 확인」" }]);
    expect(parse([head, ["", "전기이월", "", "", ""], ["2026-06-11", "가", "1", "", ""]])).toMatchObject({ openingFrom: "none", issues: [{ row: 2, reason: "amount" }] });
    // 읽지 못한 이월 줄 바로 아래 이월 줄을 기초 잔액으로 삼지 않는다
    expect(parse([head, ["", "전기이월", "", "", "모름"], ["", "전기이월", "", "", "9,000"], ["2026-06-11", "가", "1", "", ""]])).toMatchObject({ openingFrom: "none", openingBalance: 0, openingUnread: { row: 2 }, skipped: [{ row: 3, reason: "carry" }] });
    expect(parse([head, ["", "기초잔액", "", "", "0"], ["2026-06-11", "가", "1", "", "1"]])).toMatchObject({ openingFrom: "row", openingBalance: 0, openingUnread: null, issues: [] });
  });

  it("이월 낱말 뒤에 글이 곧바로 이어지면 거래로, 괄호·쉼표가 오면 이월로 본다", () => {
    const head = ["날짜", "내용", "입금", "출금", "잔액"];
    const normal = parse([head, ["2026-06-10", "이월금 반환", "", "1,000", ""], ["2026-06-11", "전월이월분 지급", "", "500", ""], ["2026-06-12", "기초잔액 정정 입금", "300", "", ""], ["2026-06-13", "이월 상품 판매", "100", "", ""], ["2026-06-14", "기초 공사비", "", "50", ""], ["2026-06-15", "전기이월금 정산", "", "10", ""]]);
    expect(normal.rows.map((x) => x.description)).toEqual(["이월금 반환", "전월이월분 지급", "기초잔액 정정 입금", "이월 상품 판매", "기초 공사비", "전기이월금 정산"]);
    expect(normal).toMatchObject({ openingFrom: "none", openingNote: null, openingUnread: null, skipped: [], issues: [] });
    for (const label of ["기초 잔액(지역 상품권 10만원) , 동전 제외", "※ 전기 이월 ※", "[전기이월]", "전기이월", "기초잔액", "【기초 잔액】 금고", "전기이월, 금고 현금", "전월 이월금: 금고", "이월 잔액 - 금고", "기초 시재/상품권 포함", "2026년 전기이월"]) {
      expect(parse([head, ["2026-06-10", label, "", "", "7,000"], ["2026-06-11", "가", "1", "", "7,001"]]), label).toMatchObject({ openingFrom: "row", openingBalance: 7000, mismatches: 0, issues: [] });
    }
  });

  it("구분·날짜 칸·머리글에 든 계좌번호도 가린다", () => {
    const r = parse([["날짜", "구분", "적요", "입금", "출금", "확인 301-0000-1111-22", "내용(301-0000-1111-22)"], ["2026-12-01", "이체 301-0000-1111-22", "송금", "", "1,000", "", ""], ["301-0000-1111-22", "", "날짜 칸에 번호", "", "1", "", ""]]);
    expect(r.rows[0].category).toBe("이체 301-****-1111-22");
    expect(r.issues).toEqual([{ row: 3, reason: "date", raw: "301-****-1111-22", preview: "날짜 칸에 번호 · 출금 1" }]);
    expect(JSON.stringify([r.columns, r.ignoredColumns, r.issues, r.rows])).not.toContain("0000");
    expect(r.ignoredColumns).toEqual(["확인 301-****-1111-22"]);
    expect(r.columns[r.columns.length - 1]).toEqual({ label: "비고에 붙임", header: "내용(301-****-1111-22)" });
    const keyed = parse([HEAD, ["2026-12-01", "", "송금301 0000 1111 22", "", "", "100", ""]]).rows;
    expect(cashSourceKeys("장흥", keyed)[0]).not.toContain("0000");
  });

  it("월·일 칸 시트에서 연말 날짜를 골라 고쳐도 다음 1월은 새해로 읽는다", () => {
    const v = [["월", "일", "적요", "수입", "지출"], [12, 30, "가", 1, null], [12, "3x", "나", 1, null], [1, 2, "다", 1, null], ["", 3, "라", 1, null]];
    expect(parseCashSheet(v, { today }).issues.map((i) => [i.row, i.reason])).toEqual([[3, "date"]]);
    const fixed = parseCashSheet(v, { today, dateOverrides: { 3: "2025-12-31" } });
    expect(fixed.rows.map((x) => x.date)).toEqual(["2025-12-30", "2025-12-31", "2026-01-02", "2026-01-03"]);
    expect(fixed.issues).toEqual([]);
  });

  it("기초 잔액 줄의 비고와 덧붙인 내용 열도 설명에 넣는다", () => {
    const r = parse([["날짜", "적요", "내용", "입금", "출금", "잔액", "비고"], ["2026-06-10", "기초 잔액", "금고 현금", "", "", "5,000", "동전 제외 301-0000-1111-22"], ["2026-06-11", "가", "", "1", "", "5,001", ""]]);
    expect(r).toMatchObject({ openingFrom: "row", openingBalance: 5000, openingNote: "기초 잔액 · 금고 현금 · 동전 제외 301-****-1111-22" });
    expect(carryHasNote(r.openingNote)).toBe(true);
  });

  it("이름 없는 비고 열은 글이 적힌 칸만 붙인다", () => {
    const r = parse([["날짜", "내용", "입금", "출금", "잔액", ""], ["2026-06-11", "가", "1,000", "", "1,000", "맞음"], ["2026-06-12", "나", "", "100", "900", 900], ["2026-06-13", "다", "", "100", "800", "1,000"]]);
    expect(r.rows.map((x) => x.memo)).toEqual(["맞음", null, null]);
  });

  it("머리글이 없으면 알려 준다",() => { expect(() => parse([["이름", "전화"], ["고객가", "-"]])).toThrow(/머리글을 찾지 못했어요/); });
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
  it("붙여 넣은 표: 탭·줄바꿈·큰따옴표 칸을 읽고 빈 끝 줄은 뺀다", () => {
    expect(parseCashText("날짜\t내용\t입금\r\n6/16\t\"두 줄\n메모\t\"\"따옴표\"\"\"\t10,000\n6/17\t5\"자\t\r\n\r\n")).toEqual([["날짜", "내용", "입금"], ["6/16", "두 줄\n메모\t\"따옴표\"", "10,000"], ["6/17", "5\"자", ""]]);
    expect(parseCashText("가\t나")).toEqual([["가", "나"]]);
    expect(parseCashText("가\n\n나\n")).toEqual([["가"], [""], ["나"]]);
    expect(parseCashText("  \n")).toEqual([]);
    const r = parse(parseCashText("날짜\t내용\t입금\t출금\t잔액\n2026-06-16\t가\t10,000\t\t10,000\n2026-06-17\t나\t\t3,000\t7,000\n"));
    expect(r).toMatchObject({ totalIn: 10000, totalOut: 3000, closing: 7000, mismatches: 0, issues: [] });
  });
  it("붙여 넣은 표: 맨 앞 BOM 을 떼고, 닫히지 않은 큰따옴표는 알려 준다", () => {
    expect(parseCashText("\uFEFF\"날짜\"\t내용\n\"6/16\"\t가\n")).toEqual([["날짜", "내용"], ["6/16", "가"]]);
    expect(parse(parseCashText("\uFEFF날짜\t내용\t입금\t출금\n2026-06-16\t가\t1\t\n")).rows).toHaveLength(1);
    expect(() => parseCashText("날짜\t내용\n6/16\t\"닫지 않음\n6/17\t나\n")).toThrow(/2번째 줄에서 큰따옴표.*닫히지 않았어요/);
  });
  it("탭 이름의 지점",() => { expect([branchOfTab("현금출납부(장흥)"), branchOfTab("현금출납부 (강진)"), branchOfTab("현금출납부")]).toEqual(["장흥", "강진", null]); });
  it("시트 이름과 파일 이름에 다른 지점이 섞여 있어도 알아챈다", () => {
    expect(branchCheck(["현금출납부(장흥)"], "장흥")).toEqual({ named: "장흥", wrong: false, mixed: false });
    expect(branchCheck(["현금출납부(강진)"], "장흥")).toMatchObject({ named: "강진", wrong: true });
    // 시트 이름이 먼저: 파일은 강진인데 시트는 장흥
    expect(branchCheck(["장흥", "현금출납부_강진.xlsx"], "강진")).toMatchObject({ named: "장흥", wrong: true });
    expect(branchCheck(["장흥", "현금출납부_강진.xlsx"], "장흥")).toEqual({ named: "장흥", wrong: false, mixed: true });
    expect(branchCheck(["Sheet1", "장흥·강진 현금.xlsx"], "장흥")).toEqual({ named: null, wrong: false, mixed: true });
    expect(branchCheck(["Sheet1", "강진 현금.xlsx"], "장흥")).toMatchObject({ named: "강진", wrong: true });
    expect(branchCheck([], "장흥")).toEqual({ named: null, wrong: false, mixed: false });
  });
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
