import { describe, expect, it } from "vitest";
import { deliveryCheck, prepChipLabel, prepDoneLine, prepItemsPayload, prepKindOf, prepLogLine, prepProgress, readPrepItems, type PrepItem } from "./boardPrep";

const item = (k: string, label: string, done = false, by: string | null = null): PrepItem =>
  ({ k, label, done_at: done ? "2026-12-16T05:05:00+00:00" : null, done_by: done ? by : null });

describe("readPrepItems", () => {
  it("배열이 아니면 null, 키 없는 항목은 버린다", () => {
    expect(readPrepItems(null)).toBeNull();
    expect(readPrepItems({})).toBeNull();
    expect(readPrepItems([{ k: "a", label: " 세차 ", done_at: null }, { label: "키 없음" }, null])).toEqual([
      { k: "a", label: "세차", done_at: null, done_by: null },
    ]);
  });
  it("빈 이름·빈 사람은 정리한다", () => {
    expect(readPrepItems([{ k: "a", label: "", done_at: "2026-12-16T00:00:00Z", done_by: " " }])).toEqual([
      { k: "a", label: "(이름 없음)", done_at: "2026-12-16T00:00:00Z", done_by: null },
    ]);
  });
});

describe("prepProgress / prepChipLabel", () => {
  it("몇 개 했는지 센다", () => {
    const items = [item("a", "세차", true), item("b", "시운전"), item("c", "배터리", true)];
    const p = prepProgress(items);
    expect([p.done, p.total, p.all]).toEqual([2, 3, false]);
    expect(p.left.map((i) => i.label)).toEqual(["시운전"]);
    expect(prepChipLabel(items)).toBe("출고 준비 2/3");
  });
  it("다 하면 「출고 준비 끝」, 목록이 없으면 꼬리표 없음", () => {
    expect(prepChipLabel([item("a", "세차", true)])).toBe("출고 준비 끝");
    expect(prepChipLabel([])).toBeNull();
    expect(prepChipLabel(null)).toBeNull();
    expect(prepProgress([]).all).toBe(false);
  });
});

describe("prepDoneLine", () => {
  it("한국 시각으로 누가·언제", () => {
    expect(prepDoneLine(item("a", "세차", true, "직원A"))).toBe("직원A · 12/16 14:05");
    expect(prepDoneLine(item("a", "세차", true, null))).toBe("12/16 14:05");
    expect(prepDoneLine(item("a", "세차"))).toBe("");
  });
});

describe("prepItemsPayload", () => {
  it("빈 이름·같은 이름을 빼고 키를 지킨다", () => {
    expect(prepItemsPayload([{ k: "a", label: " 세차  하기 " }, { label: "" }, { label: "세차 하기" }, { label: "시운전" }])).toEqual([
      { k: "a", label: "세차 하기" }, { label: "시운전" },
    ]);
  });
  it("60자·30개까지", () => {
    expect(prepItemsPayload([{ label: "가".repeat(70) }])[0].label).toHaveLength(60);
    expect(prepItemsPayload(Array.from({ length: 40 }, (_, i) => ({ label: `일${i}` })))).toHaveLength(30);
  });
});

describe("prepKindOf", () => {
  it("중고기계만 중고 목록", () => {
    expect(prepKindOf("중고기계")).toBe("used");
    expect(prepKindOf("새기계")).toBe("new");
    expect(prepKindOf(null)).toBe("new");
  });
});

describe("deliveryCheck", () => {
  const items = [item("a", "세차", true), item("b", "시운전")];
  it("재고중이면 출고 손님이 있어야 하고, 권한이 있으면 판매 처리까지", () => {
    const c = deliveryCheck({ items, buyerId: null, machine: { status: "재고중" }, canSell: true });
    expect(c.needBuyer).toBe(true);
    expect(c.canSellNow).toBe(false);
    expect(c.left.map((i) => i.label)).toEqual(["시운전"]);
    const d = deliveryCheck({ items, buyerId: "c1", machine: { status: "재고중" }, canSell: true });
    expect([d.needBuyer, d.canSellNow, d.inStock]).toEqual([false, true, true]);
    expect(deliveryCheck({ items, buyerId: "c1", machine: { status: "재고중" }, canSell: false }).canSellNow).toBe(false);
  });
  it("이미 팔린 기계는 손님 안 골라도 되고 산 사람을 알려 준다", () => {
    const c = deliveryCheck({ items: [], buyerId: null, machine: { status: "판매완료", customer_name: "고객가" }, canSell: true });
    expect([c.needBuyer, c.sold, c.soldTo, c.canSellNow]).toEqual([false, true, "고객가", false]);
  });
});

describe("prepLogLine", () => {
  it("체크한 일과 숫자", () => {
    const a = [item("a", "세차"), item("b", "시운전")];
    const b = [item("a", "세차", true), item("b", "시운전")];
    expect(prepLogLine(a, b)).toBe("출고 준비: 0/2 → 1/2 (세차 함)");
    expect(prepLogLine(b, a)).toBe("출고 준비: 1/2 → 0/2 (세차 안 한 걸로)");
  });
  it("더하고 빼기, 시작과 비움", () => {
    expect(prepLogLine([item("a", "세차")], [item("b", "배터리")])).toBe("출고 준비: 0/1 → 0/1 (배터리 더함 · 세차 뺌)");
    expect(prepLogLine(null, [item("a", "세차"), item("b", "시운전")])).toBe("출고 준비 시작 (2개)");
    expect(prepLogLine([item("a", "세차")], [])).toBe("출고 준비 목록 비움");
  });
});
