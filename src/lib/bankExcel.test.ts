import { describe, expect, it } from "vitest";
import {
  looksLikeHtml, maskMatches, openingAdvice, parseBankSheet, parseHtmlTables, pickBankFile, planMerge, readBankFile, safeFileName, toUploadRows, txFingerprint, type ExistingTx,
} from "./bankExcel";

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
    expect(r).toMatchObject({ accountDigits: "3010000111122", breaks: [], issues: [], openingBalance: 1000000, closingBalance: 1000000, fromDate: "2026-12-10", toDate: "2026-12-11" });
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
    expect(r.issues).toEqual([{ row: s.length, reason: "date" }]);
  });
  it("없는 날짜·시각, 소수점, 뜻이 모호한 빼기 금액은 고쳐 넣지 않고 까닭과 함께 뺀다", () => {
    const r = parseBankSheet([["거래일시", "출금금액", "입금금액", "잔액", "거래시간"],
      ["2026-02-30", 0, 1000, 1000, "10:00"], ["2026-12-10", 0, 1000, 1000, "10:00:75"], ["2026-12-10", 0, "1,000.50", 1000, "10:00"], ["2026-12-10", 0, 1000, 1000.5, "10:00"],
      ["2026-12-10", 500, "-1,000", 0, "10:00"], ["2026-12-10", "(1,000)", "-1,000", 0, "10:00"], ["2026-12-10", 500, 500, 0, "10:00"], ["2026-12-10", 0, 0, 0, "10:00"],
      ["2028-02-29", 0, 1000, 1000, "10:00:59"]]);
    expect(r.issues.map((i) => i.reason)).toEqual(["date", "time", "decimal", "decimal", "cancel", "cancel", "both", "empty"]);
    expect(r.issues[0].row).toBe(2);
    expect(r.rows.map((x) => x.occurredAt)).toEqual(["2028-02-29T10:00:59+09:00"]);
  });
  it("한쪽 칸에만 적힌 빼기 금액은 취소로 보고 반대 방향으로 넣는다", () => {
    const r = parseBankSheet([["거래일시", "출금금액", "입금금액", "잔액", "거래시간"],
      ["2026-12-10", 0, "1,000", 1000, "10:00"], ["2026-12-10", 0, "-1,000", 0, "10:01"], ["2026-12-10", "(1,000)", 0, 1000, "10:02"]]);
    expect(r.rows.map((x) => [x.direction, x.amount, x.description])).toEqual([["in", 1000, null], ["out", 1000, "입금 취소"], ["in", 1000, "출금 취소"]]);
    expect(r).toMatchObject({ issues: [], breaks: [] });
  });
  it("머리글에 단위·줄바꿈·괄호 설명이 붙어도 찾는다", () => {
    const r = parseBankSheet([["거래일시", "출금금액\n(단위: 원)", "입금금액 [KRW]", "거래 후 잔액（원）"], ["2026-12-10 10:00", 0, 1000, 1000]]);
    expect(r.rows[0]).toMatchObject({ direction: "in", amount: 1000, balanceAfter: 1000 });
  });
  it("거래 칸에 적힌 계좌번호는 읽을 때 가린다", () => {
    const s = SHEET.map((r) => [...r]);
    s[5][6] = "업체A 3010000111122"; s[5][9] = "301-0000-1111-22 로";
    const sent = JSON.stringify(toUploadRows(parseBankSheet(s).rows));
    expect(sent).toContain("업체A");
    expect(sent).not.toMatch(/3010000111122|301-0000-1111-22/);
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
    expect(r.otherSheets).toEqual([]);
  });
  it("뺀 줄만 있는 시트보다 거래가 든 시트를 읽고, 거래 시트가 더 있으면 알린다", async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([HEAD, ["1", "2026/02/30", "0", "5", "5", "", "", "", "", ""]]), "잘못");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(SHEET), "12월");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(SHEET), "1월");
    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const r = await readBankFile({ arrayBuffer: async () => buf } as File);
    expect(r.rows).toHaveLength(3);
    expect(r.otherSheets).toEqual(["1월"]);
  });
  it("이름만 .xls 인 HTML 표와 EUC-KR CSV 도 읽는다", async () => {
    const html = "<html><body><table><tr><td>거래일시</td><td>출금금액</td><td>입금금액</td><td>거래후잔액</td><td>거래기록사항</td></tr><tr><td>2026/12/10 10:00:42</td><td>0</td><td>300,000</td><td>1,300,000</td><td>고객가</td></tr></table></body></html>";
    const a = await readBankFile({ arrayBuffer: async () => new TextEncoder().encode(html).slice().buffer } as unknown as File);
    expect(a.rows).toMatchObject([{ occurredAt: "2026-12-10T10:00:42+09:00", amount: 300000, balanceAfter: 1300000, counterparty: "고객가" }]);
    // 「거래일시,출금액,입금액」 을 EUC-KR 로 적은 것
    const head = [0xb0, 0xc5, 0xb7, 0xa1, 0xc0, 0xcf, 0xbd, 0xc3, 0x2c, 0xc3, 0xe2, 0xb1, 0xdd, 0xbe, 0xd7, 0x2c, 0xc0, 0xd4, 0xb1, 0xdd, 0xbe, 0xd7];
    const csv = new Uint8Array([...head, ...new TextEncoder().encode("\n2026-12-10 10:00,0,1000\n")]);
    expect((await readBankFile({ arrayBuffer: async () => csv.slice().buffer } as unknown as File)).rows).toMatchObject([{ occurredAt: "2026-12-10T10:00:00+09:00", direction: "in", amount: 1000 }]);
  });
  it("파일이 아니거나 여러 개이거나 엑셀이 아니면 무엇을 넣어야 하는지 말한다", () => {
    const f = (name: string) => ({ name }) as File;
    expect(pickBankFile([]).error).toMatch(/파일이 아니에요/);
    expect(pickBankFile([f("a.xls"), f("b.xls")]).error).toMatch(/한 파일씩/);
    expect(pickBankFile([f("a.pdf")]).error).toMatch(/엑셀 파일/);
    expect(pickBankFile([f("A.XLSX")]).file?.name).toBe("A.XLSX");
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
  it("문자가 엑셀과 같은 열쇠여도 한 번만 쓴다", () => {
    const sms = tx({ tx_fingerprint: txFingerprint(ACC, rows[0]) });
    expect(planMerge(ACC, [rows[0], { ...rows[0], seq: 2 }], [sms], "2026-12-01", null).map((p) => p.state)).toEqual(["merge", "new"]);
  });
  it("후보가 둘 이상이면 고를 때까지 확인 필요, 고른 것만 합친다", () => {
    const two = [tx({ id: "a", balance_after: null }), tx({ id: "b", balance_after: null, occurred_at: "2026-12-10T01:02:00Z" })];
    const ask = planMerge(ACC, [rows[0]], two, "2026-12-01", null)[0];
    expect([ask.state, ask.candidates?.map((c) => c.id)]).toEqual(["check", ["a", "b"]]);
    const merged = planMerge(ACC, [rows[0]], two, "2026-12-01", null, new Map([[1, "b"]]));
    expect(merged[0]).toMatchObject({ state: "merge", choice: "b" });
    expect(toUploadRows([rows[0]], merged)[0]).toMatchObject({ merge_with: "b" });
    const apart = planMerge(ACC, [rows[0]], two, "2026-12-01", null, new Map([[1, "new"]]));
    expect(apart[0].state).toBe("new");
    expect(toUploadRows([rows[0]], apart)[0]).toMatchObject({ distinct: true });
  });
  it("앞줄이 고른 문자는 다음 줄 후보에서 빠진다", () => {
    const two = [tx({ id: "a", balance_after: null }), tx({ id: "b", balance_after: null })];
    const same = [{ ...rows[0], lineNo: 1 }, { ...rows[0], lineNo: 2, seq: 2 }];
    expect(planMerge(ACC, same, two, "2026-12-01", null).map((p) => p.state)).toEqual(["check", "check"]);
    expect(planMerge(ACC, same, two, "2026-12-01", null, new Map([[1, "a"]])).map((p) => p.state)).toEqual(["merge", "merge"]);
  });
  it("잔액까지 같은 문자가 하나면 그것으로 정한다", () => {
    expect(planMerge(ACC, [rows[0]], [tx({ id: "a", balance_after: null }), tx({ id: "b" })], "2026-12-01", null)[0].state).toBe("merge");
  });
  it("자정을 사이에 두면 5분 안이어도 저절로 합치지 않는다", () => {
    const row = { ...rows[0], occurredAt: "2026-12-11T00:01:00+09:00" };
    const sms = tx({ id: "s", occurred_at: "2026-12-10T14:59:00Z" });
    const p = planMerge(ACC, [row], [sms], "2026-12-01", null)[0];
    expect([p.state, p.candidates?.length]).toEqual(["new", 1]);
    expect(planMerge(ACC, [row], [sms], "2026-12-01", null, new Map([[1, "s"]]))[0].state).toBe("merge");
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

// NH 「myexcel.xls」 모양: 표가 여러 개이고, 거래 줄은 </tr> 만 있고 <tr> 이 없다 (최신 거래가 위)
const td = (cls: number, v: string) => `<td class="tdstyle${cls}">${v}</td>`;
const nhRow = (n: number, day: string, out: string, inn: string, bal: string, kind: string, who: string, time: string) =>
  [td(0, String(n)), td(1, day), td(2, out), td(3, inn), td(4, bal), td(5, kind), td(6, who), td(7, "농협 000000"), td(8, time), td(9, ""), td(10, "")].join("") + "</tr>";
const NH_HTML = `<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"><style>td {border:thin black solid;}</style></head><body>`
  + `<table><tr><td class="title" rowspan="3" colspan="11">입출금거래내역조회 결과</td></tr></table>`
  + `<table><tr><td class="datetime" colspan="11">현재시간 : 2026/12/11 20:00:00</td></tr></table><br/>`
  + `<table><tr><th class="theader" colspan="2">계좌번호</th><td align="center" colspan="3"> 301-0000-1111-22 </td><th class="theader" colspan="2">조회일</th><td align="center" colspan="4">2026/12/01 ~ 2026/12/11</td></tr>`
  + `<tr><th class="theader" colspan="2">예금주명</th><td align="center" colspan="3">사업장A</td></tr>`
  + `<tr><th class="theader" colspan="2">현재통장잔액</th><td align="center" colspan="3"> 1,000,000원 </td></tr></table><br/>`
  + `<table><tr>${["구분", "거래일자", "출금금액(원)", "입금금액(원)", "거래 후 잔액(원)", "거래내용", "거래기록사항", "거래점", "거래시간", "이체메모", "거래메모"].map((h) => `<th class="theader">${h}</th>`).join("")}</tr>`
  + nhRow(1, "2026/12/11", "200,000", "", "1,000,000", "인터넷당행", "사업장&amp;B", "12:00:05")
  + nhRow(2, "2026/12/10", "", "-50,000", "1,200,000", "타행이체", "고객나", "11:30:00")
  + nhRow(3, "2026/12/10", "", "50,000", "1,250,000", "타행이체", "고객나", "11:20:00")
  + nhRow(4, "2026/12/10", "", "300,000", "1,200,000", "타행이체", "김고객", "10:00:42")
  + `</table></body></html>`;

describe("NH 「myexcel.xls」 (HTML 표)", () => {
  it("<tr> 이 빠진 줄도 </tr> 마다 끊어 읽고, 합친 칸은 빈칸으로 채운다", () => {
    const rows = parseHtmlTables(NH_HTML);
    expect(rows[0]).toEqual(["입출금거래내역조회 결과", ...Array(10).fill(null)]);
    expect(rows.find((r) => r[0] === "계좌번호")?.slice(0, 3)).toEqual(["계좌번호", null, "301-0000-1111-22"]);
    expect(rows.filter((r) => /^\d+$/.test(String(r[0])))).toHaveLength(4);
    expect(rows.find((r) => r[0] === "1")?.[6]).toBe("사업장&B");
  });
  it("HTML 파일인지 머리로 안다 (엑셀 2003 XML은 아님)", () => {
    expect(looksLikeHtml("\uFEFF  <html><head>")).toBe(true);
    expect(looksLikeHtml("<table><tr>")).toBe(true);
    expect(looksLikeHtml('<?xml version="1.0"?><Workbook>')).toBe(false);
    expect(looksLikeHtml("\u00d0\u00cf\u0011\u00e0")).toBe(false);
  });
  it("파일로 읽으면 시간 순서·계좌번호·잔액이 맞고, 입금 취소(음수)는 나간 돈으로 넣는다", async () => {
    const bytes = new TextEncoder().encode(NH_HTML);
    const r = await readBankFile({ arrayBuffer: async () => bytes.buffer.slice(0) } as File);
    expect(r.rows.map((x) => [x.direction, x.amount, x.occurredAt.slice(11, 19)])).toEqual([
      ["in", 300000, "10:00:42"], ["in", 50000, "11:20:00"], ["out", 50000, "11:30:00"], ["out", 200000, "12:00:05"],
    ]);
    expect(r.rows[2].description).toBe("입금 취소 · 타행이체 · 농협 000000");
    expect(r).toMatchObject({ accountDigits: "3010000111122", issues: [], breaks: [], openingBalance: 900000, closingBalance: 1000000, fromDate: "2026-12-10", toDate: "2026-12-11" });
  });
  it("HTML 파일도 없는 날짜는 까닭과 함께 빼고, 거래 칸의 계좌번호는 가린다", async () => {
    const html = NH_HTML.replace("고객나", "고객나 3010000222233").replace("</table></body>", nhRow(5, "2026/02/30", "", "1,000", "1,000", "타행이체", "고객다", "10:00:00") + "</table></body>");
    const r = await readBankFile({ arrayBuffer: async () => new TextEncoder().encode(html).slice().buffer } as unknown as File);
    expect(r.rows).toHaveLength(4);
    expect(r.issues.map((i) => i.reason)).toEqual(["date"]);
    expect(JSON.stringify(toUploadRows(r.rows))).not.toContain("3010000222233");
  });
  it("일괄이체처럼 찍힌 시각과 잔액 순서가 다르면 잔액이 이어지는 파일 순서를 둔다", () => {
    const head = ["거래일자", "출금금액", "입금금액", "거래후잔액", "거래기록사항", "거래시간"];
    // 최신이 위. 15:03:01 묶음 가운데에 15:03:26 거래가 끼어 있다
    const r = parseBankSheet([head,
      ["2026/01/30", "", 4000, 5000, "다", "15:16:26"],
      ["2026/01/30", 300, "", 1000, "묶음2", "15:03:01"],
      ["2026/01/30", 200, "", 1300, "끼어듦", "15:03:26"],
      ["2026/01/30", 500, "", 1500, "묶음1", "15:03:01"],
    ]);
    expect(r.rows.map((x) => x.counterparty)).toEqual(["묶음1", "끼어듦", "묶음2", "다"]);
    expect(r.breaks).toEqual([]);
    expect(r.openingBalance).toBe(2000);
  });
});

describe("처음 넣을 때 기준일 맞추기", () => {
  const r = parseBankSheet(SHEET); // 12/10 첫 거래 전 1,000,000 → 12/11 첫 거래 전 1,200,000
  it("오늘 잔액을 오늘 날짜 기초 잔액으로 적었으면 틀렸다고 알리고 파일 첫날로 맞추게 한다", () => {
    expect(openingAdvice(r, "2026-12-11", 1000000, false)).toEqual({ kind: "mismatch", date: "2026-12-10", balance: 1000000, before: 2, expected: 1200000 });
  });
  it("기초 잔액이 맞으면 지난 거래를 넣을지만 묻고, 다 들어가면 말하지 않는다", () => {
    expect(openingAdvice(r, "2026-12-11", 1200000, false)).toMatchObject({ kind: "earlier", before: 2 });
    expect(openingAdvice(r, "2026-12-10", 1000000, false)).toBeNull();
    expect(openingAdvice(r, "2026-12-01", 1000000, false)).toBeNull();
  });
  it("이미 거래가 들어간 통장은 건드리지 않는다", () => {
    expect(openingAdvice(r, "2026-12-11", 1000000, true)).toBeNull();
  });
});
