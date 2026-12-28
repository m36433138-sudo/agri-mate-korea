import { describe, expect, it } from "vitest";
import { savedView, type SavedFacts } from "./afterSave";
import { josa } from "./josa";

const all = { money: true, purchases: true, parts: true, machines: true };
const none = { money: false, purchases: false, parts: false, machines: false };
const text = (f: SavedFacts, can = all) => savedView(f, can).lines.map((l) => l.text).join("\n");
const ledger = { accountId: "c1", accountName: "고객가", sale: 30_000_000 };
const sale: Extract<SavedFacts, { kind: "machine_sale" }> = {
  kind: "machine_sale", ledger, balance: 30_000_000, switchDate: "2026-12-01", machineId: "m1", model: "YT5113", buyerId: "c1", buyerName: "고객가", price: 30_000_000, date: "2026-12-23",
  firstService: true, units: [], tradeIn: null,
};
const repair: Extract<SavedFacts, { kind: "repair" }> = {
  kind: "repair", ledger: { ...ledger, sale: 120_000 }, balance: 120_000, switchDate: "2026-12-01", id: "r1", machineId: "m1", model: "YH6135", ownerId: "c1", ownerName: "고객가",
  date: "2026-12-23", total: 120_000, free: false, stock: false, parts: [{ branch: "장흥", kinds: 2 }], paid: 0,
};

describe("조사", () => {
  it("받침에 맞춘다 (숫자·영문은 읽는 소리로)", () => {
    expect(["트랙터", "기계팜", "YT5113", "YR8D", "YT512", "HIT600L", "콤바인(신형)"].map((w) => josa(w, "이", "가")))
      .toEqual(["트랙터가", "기계팜이", "YT5113이", "YR8D가", "YT512가", "HIT600L이", "콤바인(신형)이"]);
  });
});

describe("저장 뒤 결과 창", () => {
  it("기계 판매: 재고·손님 기계·장부·50시간을 알려 주고 받을 돈과 다음 일을 준다", () => {
    const v = savedView(sale, all);
    expect(v.title).toBe("YT5113을 고객가님께 팔았어요");
    expect(v.lines.map((l) => l.text)).toEqual([
      "YT5113이 재고에서 빠졌어요", "고객가님 보유 기계로 등록됐어요", "고객가님 거래 원장에 판매가 30,000,000원이 적혔어요", "「50시간 A/S」 받을 기계 명단에 올라갔어요"]);
    expect(v.balance).toEqual({ name: "고객가", amount: 30_000_000, customerId: "c1" });
    expect(v.next[0]).toEqual({ label: "받은 돈 넣기", to: "/receivables?pay=c1" });
    expect(savedView(sale, none).next.map((a) => a.label)).toEqual(["거래 원장 보기"]);
  });
  it("재고에 없는 번호는 빠졌다고 하지 않고 따로 알린다", () => {
    const missing = [{ branch: "장흥", part_code: "ZZZ-9" }];
    expect(text({ ...repair, missing })).toContain("쓴 부품 2가지가 재고에서 빠졌어요 (장흥 2)\n재고에 없는 번호 1가지는 재고 숫자가 안 바뀌었어요: ZZZ-9(장흥)");
    const only = text({ ...repair, parts: [], missing });
    expect(only).not.toContain("쓴 부품을 안 적어서");
    expect(only).toContain("ZZZ-9(장흥)");
  });
  it("장부에 안 적혔으면 적혔다고 하지 않고 이유를 말한다", () => {
    const before = { ...sale, ledger: null, balance: null, date: "2026-11-20" };
    expect(text(before)).toContain("11월 20일 거래라 이 전산 장부에는 안 적혔어요. 12월 1일 전 거래는 천년경영에 적어야 해요");
    expect(savedView(before, all).balance).toBeNull();
    expect(text({ ...before, date: "2026-12-20" })).toContain("적힌 줄을 못 찾았어요");
    expect(text({ ...before, price: 0 })).toContain("금액이 0원이라");
    expect(text({ ...before, buyerId: null, buyerName: null })).toContain("산 손님을 아직 몰라요");
  });
  it("현장 손님 장부에 적힌 판매: 숨은 계정의 이름·잔액·링크를 보이지 않는다", () => {
    const w = savedView({ ...sale, buyerId: null, buyerName: null, balance: 0, ledger: { accountId: "w1", accountName: "현장 손님", sale: 30_000_000, walkin: true } }, all);
    expect(w.lines.map((l) => l.text).join("\n")).toContain("「현장 손님」 장부에 판매가 30,000,000원과 받은 돈이 같이 적혔어요");
    expect(w.balance).toBeNull();
    expect(JSON.stringify(w)).not.toContain("w1");
    expect(text({ ...sale, buyerId: null, buyerName: null, balance: null, ledger: null })).toContain("부가세 집계에 안 들어갔어요");
  });
  it("보상 중고와 가족 대표 장부", () => {
    const v = savedView({ ...sale, ledger: { ...ledger, accountId: "h1", accountName: "고객나" }, tradeIn: { id: "m2", model: "YT380", price: 5_000_000 } }, all);
    expect(v.lines.map((l) => l.text).join("\n")).toContain("고객나님 거래 원장에 판매가 30,000,000원이 적혔어요 (고객가님 거래는 고객나님 장부에 함께 적어요)");
    expect(v.lines.map((l) => l.text).join("\n")).toContain("받은 YT380이 중고 재고로 들어왔어요 (쳐 준 값 5,000,000원)");
    expect(v.next.map((a) => a.to)).toEqual(["/receivables?pay=c1", "/used-machines?machine=m2", "/customers/h1#customer-ledger"]);
  });
  it("수리: 외상·완납·무상·재고 수리", () => {
    expect(text(repair)).toContain("쓴 부품 2가지가 재고에서 빠졌어요 (장흥 2)");
    expect(savedView(repair, all).next[0].label).toBe("받은 돈 넣기");
    expect(savedView({ ...repair, paid: 120_000, balance: 0 }, all).next.map((a) => a.label)).toEqual(["수리 기록 보기", "거래 원장 보기"]);
    expect(text({ ...repair, free: true, ledger: null })).toContain("무상(서비스)이라 손님이 낼 돈은 0원이에요");
    const stock = savedView({ ...repair, stock: true, ledger: null, balance: null }, all);
    expect(stock.lines.map((l) => l.text).join()).toContain("손님 청구 없이 기계 원가에 더해졌어요");
    expect(stock.next.map((a) => a.label)).toEqual(["수리 기록 보기"]);
    expect(text({ ...repair, parts: [] })).toContain("재고는 그대로예요");
  });
  it("매입: 부품은 아직 입고 대기라고 말하고 확인하러 보낸다", () => {
    const f: SavedFacts = { kind: "purchase", id: "p1", vendor: "업체가", total: 550_000, credit: true, method: "외상", branch: "장흥", parts: 3, units: 0 };
    const v = savedView(f, all);
    expect(v.lines.at(-1)).toEqual({ tone: "todo", text: "부품 3가지는 아직 「입고 대기」예요. 온 개수를 확인해야 장흥 재고가 늘어요" });
    expect(v.next[0].to).toBe("/parts?tab=receiving");
    expect(text({ ...f, credit: false, method: "카드", parts: 0 })).toContain("카드로 냈으니 줄 돈은 안 늘어요");
    expect(text({ ...f, credit: false, method: "현금", parts: 0 })).toContain("현금으로 냈으니");
  });
  it("부품 판매: 이름 없는 손님 외상은 장부에 없다고 알린다", () => {
    const f: SavedFacts = { kind: "part_sale", ledger: null, balance: null, switchDate: "2026-12-01", id: "s1", customerId: null, buyerName: "손님", branch: "강진", date: "2026-12-23", qty: 4, total: 40_000, paid: 0 };
    expect(text(f)).toContain("등록한 손님이 아니라 거래 원장에는 안 적혔어요");
    expect(text({ ...f, paid: 40_000 })).toContain("지나가는 손님이라");
  });
  it("입금·판매 취소·입고", () => {
    const pay = savedView({ kind: "payment", customerId: "c1", customerName: "고객가", amount: 90_000, discount: 10_000, balance: 0 }, all);
    expect(pay.lines[0].text).toBe("받을 돈에서 100,000원이 빠졌어요 (받은 돈 90,000원 · 깎아 준 돈 10,000원)");
    expect(pay.balance?.amount).toBe(0);
    const back = text({ kind: "machine_return", ledger, balance: 0, switchDate: null, machineId: "m1", model: "YT5113", customerId: "c1", customerName: "고객가", refund: 0, date: "2026-12-23", used: false, tradeBack: ["YT380"] });
    expect(back).toContain("거래 원장에서 판매가가 빠졌어요");
    expect(back).toContain("보상으로 받았던 YT380은 손님께 돌아갔어요");
    expect(text({ kind: "parts_received", branch: "장흥", lines: 2, qty: 7, left: 1 })).toContain("아직 확인 안 한 부품이 1가지 남았어요");
  });
});
