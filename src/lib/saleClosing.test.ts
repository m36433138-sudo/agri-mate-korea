import { describe, expect, it } from "vitest";
import { savedView, type SavedFacts } from "./afterSave";
import { beforeNewFiling, closingLeft, filingSheet, flawDraft, handoverHtml, handoverProblems, itemsDraft, leftText, type Filing, type SaleClosing } from "./saleClosing";

const f = (o: Partial<Filing> = {}): Filing => ({ id: "f", machine_id: "m", history_id: "h", kind: "신품 판매", event_on: "2026-12-20", due_on: "2026-12-30", status: "할 일", filed_on: null, receipt_no: null, reason: null, done_by_name: null, done_at: null,
  who: "모름", law: "법", source_url: null, days: 10, gone: false, returned: false, price: 1000, person: { id: "c", name: "고객가", phone: null, address: "전남" }, machine: { model: "YR08", maker: "얀마", class: "이앙기", type: "새기계", serial: null, engine: null, built_on: null }, ...o });
const s = (o: Partial<SaleClosing> = {}): SaleClosing => ({ id: "h", machine_id: "m", sold_on: "2026-12-20", price: 1000, returned: false, machine: { model: "YR08", maker: "얀마", class: "이앙기", type: "새기계", key: "A1", serial: "S<1>", engine: null }, buyer: null,
  units: [{ model: "PS01", serial: null }], hints: { repairs: [{ on: "2026-12-01", text: "벨트 교환" }], returns: [{ on: "2026-11-01", text: "시동 안 걸림" }] }, filings: [f()], fuel: [], closing: null, run: null, ...o });
const v = { delivered_on: "2026-12-22", receiver_name: "고객가", receiver_rel: "본인", place: "", items: "키", paper_place: "" };

describe("기계 판매 마무리", () => {
  it("남은 날을 말로", () => {
    expect(leftText("2026-12-30", "2026-12-28")).toEqual({ text: "12월 30일까지 · 2일 남았어요", tone: "soon" });
    expect(leftText("2026-12-30", "2026-12-30").tone).toBe("late");
    expect(leftText("2026-12-30", "2027-01-02").text).toContain("3일 지남");
  });
  it("모르는 값은 비었다고 적는다", () => { const t = filingSheet(f()); expect(t).toContain("제조번호: (확인)"); expect(t).toContain("산 사람: 고객가"); expect(filingSheet(f({ kind: "중고 매입" }))).toContain("판 사람: 고객가"); });
  it("2022-06-15 전에 만든 새 기계만 대상이 아니라고 알린다 (중고는 확인 전)", () => {
    expect(beforeNewFiling(f(), "2022-06-14")).toBe(true); expect(beforeNewFiling(f(), "2022-06-15")).toBe(false); expect(beforeNewFiling(f(), null)).toBe(false); expect(beforeNewFiling(f({ kind: "중고 판매" }), "2010-01-01")).toBe(false);
  });
  it("알릴 것: 돌아온 이유가 먼저", () => { expect(flawDraft(s().hints).split("\n")).toEqual(["11월 1일에 돌아왔던 기계예요. 이유: 시동 안 걸림", "12월 1일 수리: 벨트 교환"]); expect(itemsDraft(s())).toBe("키 (A1), PS01"); });
  it("인수증은 초안 표시가 있고 글자를 안전하게 찍는다", () => { const h = handoverHtml(s(), v, null); expect(h).toContain("초안"); expect(h).toContain("S&lt;1&gt;"); expect(h).toContain("2026년 12월 22일"); });
  it("빠진 칸과 남은 일", () => {
    expect(handoverProblems(v, "2026-12-22")).toEqual([]); expect(handoverProblems({ ...v, delivered_on: "2026-12-23", receiver_name: " ", receiver_rel: "" }, "2026-12-22")).toHaveLength(3);
    expect(closingLeft(s())).toEqual(["알릴 흠", "인수증", "농기계 신고"]);
  });
  it("저장 뒤 결과 창에서 마무리로 간다 (작업기는 없다)", () => {
    const sale = { kind: "machine_sale", ledger: null, balance: 0, switchDate: null, machineId: "m1", model: "YT5113", buyerId: "c1", buyerName: "고객가", price: 1, date: "2026-12-23", firstService: false, units: [], tradeIn: null } as Extract<SavedFacts, { kind: "machine_sale" }>;
    const can = { money: true, machines: true } as Parameters<typeof savedView>[1];
    expect(savedView({ ...sale, closing: true }, can).next.map((n) => n.to)).toContain("/machines/m1?closing=1");
    expect(savedView(sale, can).next.map((n) => n.to)).not.toContain("/machines/m1?closing=1");
  });
});
