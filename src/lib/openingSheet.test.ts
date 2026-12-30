import { describe, expect, it } from "vitest";
import { buildChart } from "./chart";
import { glAccountMap } from "./glAccounts";
import { isTrialSheet, matchSummary, matchTrial, parseTrialSheet, parseTrialText, readTrialFile, reasonText, toOpeningLines, trialSheets, TRIAL_ISSUE_LABEL, TRIAL_SKIP_LABEL } from "./openingSheet";

const chart = buildChart(glAccountMap([]), []);
const pick = (r: ReturnType<typeof parseTrialSheet>) => r.rows.map((x) => [x.row, x.code, x.name, x.dr, x.cr]);

describe("시산표 읽기", () => {
  it("합계잔액시산표: 두 줄 머리글, 잔액 칸만 읽고 합계·묶음 줄은 뺀다", () => {
    const r = parseTrialSheet([
      ["합 계 잔 액 시 산 표"], ["법인가(주)", "", "2026.01.01 ~ 2026.11.30"], [],
      ["차 변", null, "계정과목", "대 변", null],
      ["잔 액", "합 계", null, "합 계", "잔 액"],
      ["1,500,000", "9,000,000", "<유동자산>", "7,500,000", ""],
      ["500,000", "3,000,000", "현금", "2,500,000", ""],
      ["1,000,000", "6,000,000", "보통예금", "5,000,000", null],
      ["", "200,000", "외상매입금", "900,000", "700,000"],
      ["-", "0", "미지급금", "0", "-"],
      [null, null, "【자 본】", null, "800,000"],
      ["", "", "자본금", "800,000", "800,000"],
      ["1,500,000", "9,200,000", "합 계", "9,200,000", "1,500,000"],
    ]);
    expect(pick(r)).toEqual([[7, null, "현금", 500000, 0], [8, null, "보통예금", 1000000, 0], [9, null, "외상매입금", 0, 700000], [12, null, "자본금", 0, 800000]]);
    expect(r).toMatchObject({ mode: "balance", bySide: false, dr: 1500000, cr: 1500000, sheetTotal: { dr: 1500000, cr: 1500000 }, asOf: "2026-11-30", issues: [] });
    expect(r.skipped).toEqual([{ row: 6, reason: "group" }, { row: 10, reason: "zero" }, { row: 11, reason: "group" }, { row: 13, reason: "summary" }]);
    expect(r.columns).toEqual([{ label: "차변 잔액", from: "A열" }, { label: "차변 합계", from: "B열" }, { label: "계정 이름", from: "C열" }, { label: "대변 합계", from: "D열" }, { label: "대변 잔액", from: "E열" }]);
  });
  it("번호가 있는 잔액 표: 번호 없는 묶음 이름과 소계는 빼고, 음수 잔액은 반대쪽으로 옮긴다", () => {
    const r = parseTrialSheet([
      ["코드", "계정과목", "차변잔액", "대변잔액"],
      ["", "유동자산", "1,300", ""], ["101", "현금", 1000, null], ["108", "외상매출금", "500", ""], ["109", "대손충당금", "(200)", ""],
      ["", "소 계", "1,300", ""], ["251", "외상매입금", "", "△300"], ["331", "자본금", "", "1,600"], ["", "총계", "1,600", "1,600"],
    ]);
    expect(pick(r)).toEqual([[3, "101", "현금", 1000, 0], [4, "108", "외상매출금", 500, 0], [5, "109", "대손충당금", 0, 200], [7, "251", "외상매입금", 300, 0], [8, "331", "자본금", 0, 1600]]);
    expect(r.rows.filter((x) => x.flipped).map((x) => x.row)).toEqual([5, 7]);
    expect([r.dr, r.cr, r.sheetTotal]).toEqual([1800, 1800, { dr: 1600, cr: 1600 }]);
    expect(r.skipped.map((s) => s.reason)).toEqual(["group", "summary", "summary"]);
  });
  it("합계 칸만 있으면 차변 − 대변으로 잔액을 내고, 「차변」「대변」뿐이면 plain 으로 알린다", () => {
    const sum = parseTrialSheet([["계정코드", "계정명", "차변 합계", "대변 합계"], ["103", "보통예금", "900", "400"], ["253", "미지급금", "100", "600"], ["401", "상품매출", "50", "50"]]);
    expect([sum.mode, pick(sum), sum.sheetTotal]).toEqual(["sum", [[2, "103", "보통예금", 500, 0], [3, "253", "미지급금", 0, 500]], null]);
    expect(sum.skipped).toEqual([{ row: 4, reason: "zero" }]);
    const plain = parseTrialSheet([["계정과목", "차변", "대변"], ["현금", "700", ""], ["자본금", "", "700"]]);
    expect([plain.mode, plain.dr, plain.cr]).toEqual(["plain", 700, 700]);
  });
  it("차변·대변 글이 없는 정해진 양식은 계정과목의 왼쪽을 차변, 오른쪽을 대변으로 읽고 그렇게 알린다", () => {
    const r = parseTrialSheet([["잔액", "합계", "계정과목", "합계", "잔액"], ["100", "300", "현금", "200", ""], ["", "", "자본금", "100", "100"]]);
    expect([r.bySide, r.mode, pick(r)]).toEqual([true, "balance", [[2, null, "현금", 100, 0], [3, null, "자본금", 0, 100]]]);
    expect(() => parseTrialSheet([["계정과목", "잔액"], ["현금", "100"]])).toThrow("머리글을 찾지 못했어요");
    expect(() => parseTrialSheet([["잔액", "잔액", "계정과목", "잔액"], ["1", "2", "현금", "3"]])).toThrow();
    expect(isTrialSheet([["메모"], ["아무 글"]])).toBe(false);
  });
  it("읽지 못한 줄은 짐작하지 않고 까닭과 함께 내놓는다", () => {
    const r = parseTrialSheet([
      ["코드", "계정과목", "차변잔액", "대변잔액"],
      ["101", "현금", "천원", ""], ["103", "보통예금", "100.5", ""], ["108", "외상매출금", "300", "200"], ["", "", "500", ""], ["1O1", "현금", "500", ""], ["12", "짧은 번호", "1", ""],
      ["146", "상품", "900", ""], ["코드", "계정과목", "차변잔액", "대변잔액"], ["331", "자본금", "", "900"],
    ]);
    expect(r.issues.map((i) => [i.row, i.reason])).toEqual([[2, "amount"], [3, "decimal"], [4, "both"], [5, "noname"], [6, "code"], [7, "code"]]);
    expect(pick(r)).toEqual([[8, "146", "상품", 900, 0], [10, "331", "자본금", 0, 900]]);
    expect(r.skipped).toEqual([{ row: 9, reason: "header" }]);
    expect(reasonText(r.issues, TRIAL_ISSUE_LABEL)).toBe("금액을 읽지 못함: 2행, 원 단위가 아닌 금액: 3행, 차변과 대변 잔액이 함께 있음: 4행, 계정 번호도 이름도 없음: 5행, 계정 번호를 읽지 못함: 6, 7행");
    expect(reasonText(r.skipped, TRIAL_SKIP_LABEL)).toBe("되풀이된 머리글: 9행");
  });
  it("계정 이름에 든 계좌번호는 가리고, 없는 날짜는 기준일로 읽지 않는다", () => {
    const r = parseTrialSheet([["2026년 2월 30일 현재"], ["계정과목", "차변잔액", "대변잔액"], ["보통예금 301-0123-4567-89", "100", ""], ["자본금", "", "100"]]);
    expect(r.asOf).toBeNull();
    expect(r.rows[0].name).toBe("보통예금 301-****-4567-89");
    expect(parseTrialSheet([["2026년 12월 31일 현재"], ["계정과목", "차변잔액", "대변잔액"], ["현금", "1", ""]]).asOf).toBe("2026-12-31");
  });
});

describe("계정과 잇기", () => {
  const rows = (v: unknown[][]) => parseTrialSheet([["코드", "계정과목", "차변잔액", "대변잔액"], ...v]).rows;
  it("번호로 잇고, 이름이 다르면 확인을, 표에 없는 번호는 막는다", () => {
    const m = matchTrial(rows([["101", "현금", "100", ""], ["103", "보통 예금", "50", ""], ["146", "부품", "30", ""], ["777", "우리만 쓰는 계정", "20", ""], ["331", "자본금", "", "200"]]), chart);
    expect(m.map((x) => [x.code, x.state, x.account?.name ?? null])).toEqual([["101", "ok", "현금"], ["103", "ok", "보통예금"], ["146", "name", "상품"], ["777", "none", null], ["331", "ok", "자본금"]]);
    expect(matchSummary(m)).toEqual({ ok: 3, name: 1, pick: 0, none: 1, dup: 0, blocked: true });
    expect(toOpeningLines(m, false).map((l) => l.k)).toEqual(["acc:101", "acc:103", "acc:331"]);
    expect(toOpeningLines(m, true).map((l) => [l.k, l.dr, l.cr])).toEqual([["acc:101", 100, 0], ["acc:103", 50, 0], ["acc:146", 30, 0], ["acc:331", 0, 200]]);
  });
  it("번호가 없으면 이름이 같은 계정이 하나일 때만 잇고, 여럿이면 고르게 한다 (앞줄을 보고 권하기만)", () => {
    const r = parseTrialSheet([["계정과목", "차변잔액", "대변잔액"], ["차량운반구", "500", ""], ["감가상각누계액", "", "100"], ["모르는 계정", "10", ""], ["매출환입 및 에누리", "5", ""], ["현금", "1", ""], ["현금", "2", ""]]).rows;
    const m = matchTrial(r, chart);
    expect(m.map((x) => [x.name, x.state, x.account?.code ?? null, x.suggest])).toEqual([
      ["차량운반구", "ok", "208", null], ["감가상각누계액", "pick", null, "209"], ["모르는 계정", "none", null, null], ["매출환입 및 에누리", "ok", "402", null], ["현금", "ok", "101", null], ["현금", "dup", "101", null],
    ]);
    expect(m[1].choices.map((a) => a.code)).toEqual(["203", "205", "207", "209", "211", "213"]);
    const picked = matchTrial(r, chart, { [m[1].row]: "209", [m[2].row]: "848" });
    expect(picked.slice(0, 3).map((x) => [x.state, x.account?.code])).toEqual([["ok", "208"], ["ok", "209"], ["ok", "848"]]);
    expect(matchSummary(picked)).toMatchObject({ pick: 0, none: 0, dup: 1, blocked: true });
  });
});

describe("붙여넣기와 파일", () => {
  it("탭으로 나뉜 표와 쉼표로 나뉜 표를 읽는다", () => {
    expect(parseTrialSheet(parseTrialText("\uFEFF코드\t계정과목\t차변잔액\t대변잔액\r\n101\t현금\t\"1,000\"\t\r\n331\t자본금\t\t1,000\r\n\r\n")).rows.map((x) => [x.code, x.dr, x.cr])).toEqual([["101", 1000, 0], ["331", 0, 1000]]);
    expect(parseTrialText('계정과목,차변잔액,대변잔액\n현금,"1,000",\n')).toEqual([["계정과목", "차변잔액", "대변잔액"], ["현금", "1,000", ""]]);
    expect(() => parseTrialText('가\t"나\n다')).toThrow("닫히지 않았어요");
  });
  it("CSV 파일과 이름만 xls 인 HTML 표를 읽고, 시산표로 읽히는 시트만 고른다", async () => {
    const file = (s: string, name: string) => { const b = new TextEncoder().encode(s); return Object.assign(new File([b], name), { arrayBuffer: async () => b.slice().buffer }); };
    const csv = trialSheets(await readTrialFile(file("잔액시산표\n코드,계정과목,차변잔액,대변잔액\n101,현금,\"1,000\",\n331,자본금,,\"1,000\"\n", "a.csv")));
    expect(csv).toHaveLength(1);
    expect(parseTrialSheet(csv[0].values).rows.map((x) => [x.row, x.code, x.dr, x.cr])).toEqual([[3, "101", 1000, 0], [4, "331", 0, 1000]]);
    const html = await readTrialFile(file("<html><table><tr><th colspan=2>차변</th><th>계정과목</th><th colspan=2>대변</th></tr><tr><td>잔액</td><td>합계</td><td></td><td>합계</td><td>잔액</td></tr><tr><td>700</td><td>900</td><td>현금</td><td>200</td><td></td></tr></table></html>", "b.xls"));
    expect(parseTrialSheet(html[0].values).rows).toMatchObject([{ name: "현금", dr: 700, cr: 0 }]);
    expect(trialSheets([{ name: "메모", values: [["x"]] }, { name: "시산표", values: [["계정과목", "차변", "대변"]] }]).map((s) => s.name)).toEqual(["시산표"]);
  });
});
