import { describe, expect, it } from "vitest";
import { maskMatches, parseBankSheet, planMerge, readBankFile, safeFileName, toUploadRows, txFingerprint, type ExistingTx } from "./bankExcel";

const ACC = "acc-1";
const HEAD = ["순번", "거래일시", "출금금액(원)", "입금금액(원)", "거래 후 잔액(원)", "거래내용", "거래기록사항", "거래점", "거래시간", "이체메모"];
// NH 엑셀은 최신 거래가 위에 있다
const SHEET: unknown[][] = [
  ["입출식 예금 거래내역조회"],
  ["계좌번호 : 301-0000-1111-22 (사업장A)"],
  ["조회기간", "2026/12/01 ~ 2026/12/11"],
  HEAD,
  ["1", "2026/12/11", "200,000", "0", "1,000,000", "인터넷당행", "사업장B", "농협 000000", "12:00:05", ""],
  ["2", "2026/12/10", "100,000", "0", "1,200,000", "타행이체", "(주)업체A", "농협 000000", "11:01:10", "12월분"],
  ["3", "2026/12/10", "0", "300,000", "1,300,000", "타행이체", "김고객", "", "10:00:42", ""],
  ["합계", "", "300,000", "300,000", "", "", "", "", "", ""],
];

const tx = (o: Partial<ExistingTx>): ExistingTx => ({
  id: "t", direction: "in", amount: 300000, occurred_at: "2026-12-10T01:00:00Z", tx_date: "2026-12-10", time_known: true, balance_after: 1300000, counterparty: "김고객", source: "sms", tx_fingerprint: "x", ...o,
});

describe("NH농협 거래내역 엑셀", () => {
  it("머리글 이름으로 칸을 찾고 시간 순서로 돌려 읽는다", () => {
    const r = parseBankSheet(SHEET);
    expect(r.rows.map((x) => [x.lineNo, x.direction, x.amount, x.occurredAt])).toEqual([
      [1, "in", 300000, "2026-12-10T10:00:42+09:00"], [2, "out", 100000, "2026-12-10T11:01:10+09:00"], [3, "out", 200000, "2026-12-11T12:00:05+09:00"],
    ]);
    expect(r).toMatchObject({ accountDigits: "3010000111122", breaks: [], skipped: [], openingBalance: 1000000, closingBalance: 1000000, fromDate: "2026-12-10", toDate: "2026-12-11" });
    expect(r.rows[1]).toMatchObject({ counterparty: "(주)업체A", description: "타행이체 · 농협 000000", memo: "12월분", balanceAfter: 1200000, timeKnown: true });
  });
  it("엑셀 날짜 숫자와 한 칸에 든 날짜·시각도 읽는다", () => {
    const serial = 25569 + Date.UTC(2026, 11, 10) / 86400_000;
    const r = parseBankSheet([["거래일시", "출금금액", "입금금액", "잔액", "거래내용"], [serial + 0.5, null, 1000, 1000, "가"], ["2026-12-10 13:05", 500, null, 500, "나"]]);
    expect(r.rows.map((x) => x.occurredAt)).toEqual(["2026-12-10T12:00:00+09:00", "2026-12-10T13:05:00+09:00"]);
  });
  it("시각이 없는 파일은 날짜만 알고, 순서는 잔액으로 맞춘다", () => {
    const r = parseBankSheet([["거래일자", "출금금액", "입금금액", "거래후잔액"], ["2026.12.10", 300, "", 700], ["2026.12.10", "", 1000, 1000]]);
    expect(r.rows.map((x) => x.direction)).toEqual(["in", "out"]);
    expect(r.rows[0].timeKnown).toBe(false);
    expect(r.breaks).toEqual([]);
  });
  it("잔액이 이어지지 않는 줄과 읽지 못한 줄을 알린다", () => {
    const s = SHEET.map((r) => [...r]);
    s.splice(5, 1); // 가운데 거래가 빠짐
    s.push(["9", "날짜없음", "500", "0", "1", "", "", "", "", ""]);
    const r = parseBankSheet(s);
    expect(r.breaks).toEqual([2]);
    expect(r.skipped).toEqual([s.length]);
  });
  it("표가 없으면 무엇을 받아야 하는지 말한다", () => {
    expect(() => parseBankSheet([["아무거나"]])).toThrow(/거래내역조회/);
  });
  it("실제 엑셀 파일로도 읽는다", async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["안내"]]), "안내");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(SHEET), "거래내역");
    const buf = XLSX.write(wb, { type: "array", bookType: "xls" }) as ArrayBuffer;
    const r = await readBankFile({ arrayBuffer: async () => buf } as File);
    expect(r.rows).toHaveLength(3);
  });
});

describe("같은 거래 찾기", () => {
  const rows = parseBankSheet(SHEET).rows;
  it("열쇠는 분까지만 보고, 잔액이 없으면 이름을 쓴다 (DB와 같은 모양)", () => {
    expect(txFingerprint(ACC, rows[0])).toBe("acc-1|in|202612101000|300000|1300000|1");
    expect(txFingerprint(ACC, { ...rows[0], balanceAfter: null, counterparty: "(주) 고객 나", timeKnown: false })).toBe("acc-1|in|20261210|300000|n:고객나|1");
  });
  it("모든 값이 같은 줄이 두 개면 순번으로 나눈다", () => {
    const r = parseBankSheet([["거래일시", "출금금액", "입금금액"], ["2026-12-10 10:00", 500, 0], ["2026-12-10 10:00", 500, 0]]);
    expect(r.rows.map((x) => x.seq)).toEqual([1, 2]);
  });
  it("문자로 온 줄은 합치고, 이미 올린 줄은 넘기고, 나머지는 새로", () => {
    const plan = planMerge(ACC, rows, [
      tx({ id: "s", occurred_at: "2026-12-10T00:58:00Z" }),
      tx({ id: "e", source: "excel", direction: "out", amount: 100000, tx_fingerprint: txFingerprint(ACC, rows[1]) }),
    ], "2026-12-01", "2026-12-01");
    expect(plan.map((p) => p.state)).toEqual(["merge", "duplicate", "new"]);
  });
  it("5분 넘게 차이 나거나 잔액이 다르면 다른 거래", () => {
    expect(planMerge(ACC, [rows[0]], [tx({ occurred_at: "2026-12-10T00:50:00Z" })], "2026-12-01", null)[0].state).toBe("new");
    expect(planMerge(ACC, [rows[0]], [tx({ balance_after: 5 })], "2026-12-01", null)[0].state).toBe("new");
    expect(planMerge(ACC, [rows[0]], [tx({ balance_after: null })], "2026-12-01", null)[0].state).toBe("merge");
  });
  it("문자 한 통은 한 줄하고만 합친다", () => {
    const two = [rows[0], { ...rows[0], seq: 2 }];
    expect(planMerge(ACC, two, [tx({})], "2026-12-01", null).map((p) => p.state)).toEqual(["merge", "new"]);
  });
  it("기준일 전은 넣지 않고, 장부 전환일 전은 따로 표시", () => {
    const plan = planMerge(ACC, rows, [], "2026-12-11", "2027-01-01");
    expect(plan.map((p) => [p.state, p.preSwitch])).toEqual([["before_opening", false], ["before_opening", false], ["new", true]]);
  });
});

describe("계좌번호", () => {
  it("가린 번호와 파일 번호가 같은 통장인지", () => {
    expect(maskMatches("301-****-1111-22", "3010000111122")).toBe(true);
    expect(maskMatches("301-****-1111-22", "3010000111133")).toBe(false);
    expect(maskMatches("301-****-1111-22", "30100001111")).toBe(false);
  });
  it("보내는 줄과 파일 이름에 계좌번호를 남기지 않는다", () => {
    expect(JSON.stringify(toUploadRows(parseBankSheet(SHEET).rows))).not.toContain("0000-1111");
    expect(safeFileName("거래내역_301-0000-1111-22_20261211.xls")).toBe("거래내역_계좌_20261211.xls");
  });
});
