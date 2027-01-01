import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dailyView, moveSummary, weekOut, type FundDaily } from "@/lib/funds";
import { dailyHtml } from "./fundPaper";

const d: FundDaily = {
  on: "2027-01-05",
  accounts: [{ id: "a", name: "장흥 통장", bank: "은행가", masked: "301-****-0001", company_id: "c1", company: "법인가(주)", prev: 1000000, in: 300000, out: 100000, bal: 1200000, last_on: "2027-01-05", gaps: 0 },
    { id: "b", name: "강진 통장", bank: "은행가", masked: "301-****-0002", company_id: "c2", company: "법인나(주)", prev: 500000, in: 0, out: 0, bal: 500000, last_on: "2026-12-20", gaps: 0 }],
  cash: [{ branch: "장흥", prev: 100000, in: 50000, out: 30000, bal: 120000 }, { branch: "강진", prev: 0, in: 0, out: 0, bal: 0 }],
  bills: [{ id: "x", branch: "장흥", due_on: "2027-02-10", left: 7000000, late: false }], loans: [{ id: "l", name: "운영자금", company_id: "c1", bal: 50000000, maturity: "2028-03-10" }],
  moves: [{ src: "bank", at: "2027-01-05T00:10:00+00:00", account: "장흥 통장", dir: "in", amount: 300000, party: "고객가 <b>", memo: "인터넷", sorted: false }, { src: "bank", at: null, account: "장흥 통장", dir: "out", amount: 100000, party: "업체가", memo: null, sorted: true }, { src: "cash", at: null, account: "현금 장흥", dir: "out", amount: 30000, party: null, memo: "택배", sorted: true }],
  hidden_payroll: 2, next7: [{ on: "2027-01-07", dir: "out", amount: 830000, title: "창고 임차료", src: "plan", id: "p", grp: "임차료", company_id: null, done: false, url: null, late: false }, { on: "2027-01-02", dir: "out", amount: 440000, title: "거래처 외상", src: "vendor", id: null, grp: null, company_id: null, done: false, url: "/purchases", late: true }], missing: [],
};
describe("경리일보 종이", () => {
  const v = dailyView(d), week = weekOut(d.next7, d.on);
  const html = dailyHtml({ view: v, company: "모든 사업자", week, printedAt: new Date("2027-01-05T00:00:00Z") });
  it("결재 칸과 다섯 구역, 화면과 같은 합계가 찍힌다", () => {
    for (const t of ["경리일보", "담당", "검토", "대표", "1. 현금과 예금", "2. 지급어음", "3. 차입금", "4. 오늘 들고 난 돈", "5. 앞으로 7일 안에 나갈 돈", "특기사항", "2027.01.05 (화)"]) expect(html).toContain(t);
    expect(html).toContain("1,820,000"); // 현금과 예금 합계 당일잔액
    expect(html).toContain("현금과 예금 합계");
    expect(html).toContain("09:10");
    expect(html).toContain("(정리 전)");
    expect(html).toContain("12.20 거래가 마지막");
    expect(html).toContain("급여라서 가린 통장 줄 2건");
    expect(html).toContain("830,000");
    expect(html).toContain("기한 지남");
    expect(html).toContain("1,270,000"); // 나갈 돈 합계 = 지난 것 + 7일 안
  });
  it("적힌 글은 그대로 글자로만 찍는다", () => {
    expect(html).toContain("고객가 &lt;b&gt;");
    expect(html).not.toContain("고객가 <b>");
  });
  it("요약용·권한 없는 묶음·지난 날짜", () => {
    const h = dailyHtml({ view: dailyView({ ...d, bills: null, loans: null, cash: null, missing: ["bill"] }), past: true, company: "법인가(주)", branch: "장흥", sums: moveSummary(d.moves), week });
    expect(h).toContain("같은 상대끼리 묶음");
    expect(h.match(/볼 권한이 없어 빠졌어요/g)?.length).toBe(3);
    expect(h).toContain("예금 합계");
    expect(h).toContain("지난 날짜의 일보예요");
    expect(h).toContain("법인가(주) · 장흥");
  });
  if (process.env.PAPER_OUT) it("눈으로 볼 파일", () => writeFileSync(process.env.PAPER_OUT!, html));
});
