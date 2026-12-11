import { describe, expect, it } from "vitest";
import { deletedWhen, idsToLookup, matchGroup, namesFromGroups, openPath, othersText, rowTitle, serialText, type TrashGroup, type TrashNames } from "./trash";

const names: TrashNames = {
  customer: (id) => ({ c1: "홍길동", c2: "홍아들" } as Record<string, string>)[id],
  machine: (id) => (id === "m1" ? "YT5113 · AB123" : undefined),
  vendor: (id) => (id === "v1" ? "얀마" : undefined),
  financeCustomer: (id) => (id === "f1" ? "홍길동" : undefined),
};

const group = (kind: string, data: Record<string, unknown>, others?: Record<string, number>): TrashGroup => ({
  tx: 1, deleted_at: "2026-12-11T00:00:00Z", deleted_by: null, legacy: false, restored_at: null, restored_by: null,
  kind, root_count: 1, roots: [{ row_id: String(data.id ?? ""), data }], others: others ?? null, total: 1, blocked: null,
});

describe("rowTitle", () => {
  it("repairs show content, date, machine and amount", () => {
    const t = rowTitle("repairs", { repair_content: "엔진오일 교환", repair_date: "2026-12-10", machine_id: "m1", total_cost: 150000 }, names);
    expect(t.title).toBe("엔진오일 교환");
    expect(t.sub).toBe("2026-12-10 · YT5113 · AB123 · 150,000원");
  });

  it("machines hide temporary serials", () => {
    expect(serialText("미확인-1234abcd")).toBe("");
    const t = rowTitle("machines", { model_name: "YR6D", serial_number: "미확인-1234abcd", machine_type: "타사기계", status: "판매완료", customer_id: "c1" }, names);
    expect(t.title).toBe("YR6D");
    expect(t.sub).toBe("타사기계 · 판매완료 · 홍길동");
  });

  it("part sales fall back to the buyer name, then 손님", () => {
    expect(rowTitle("part_sales", { buyer_name: "지나가던 분", total_amount: 5000 }).title).toBe("지나가던 분 부품 판매");
    expect(rowTitle("part_sales", {}).title).toBe("손님 부품 판매");
    expect(rowTitle("part_sales", { customer_id: "c1" }, names).title).toBe("홍길동 부품 판매");
  });

  it("payments name the customer through the account and mark discounts", () => {
    expect(rowTitle("finance_payments", { finance_id: "f1", amount: 30000, paid_date: "2026-12-01", method: "현금" }, names))
      .toEqual({ title: "홍길동 입금", sub: "2026-12-01 · 현금 · 30,000원" });
    expect(rowTitle("finance_payments", { finance_id: "f1", is_discount: true }, names).title).toBe("홍길동 할인");
  });

  it("relations show both people", () => {
    expect(rowTitle("customer_relations", { customer_a: "c1", customer_b: "c2", a_role: "아버지", b_role: "아들" }, names))
      .toEqual({ title: "홍길동 · 홍아들", sub: "아버지 · 아들" });
  });

  it("long text is shortened", () => {
    const t = rowTitle("repairs", { repair_content: "가".repeat(60) });
    expect(t.title.length).toBe(41);
    expect(t.title.endsWith("…")).toBe(true);
  });
});

describe("othersText", () => {
  it("lists child rows, biggest first", () => {
    expect(othersText({ finance_payments: 1, repair_parts: 3 })).toBe("부품 줄 3 · 입금 1");
    expect(othersText(null)).toBe("");
    expect(othersText({ unknown_table: 2 })).toBe("unknown_table 2");
  });
});

describe("openPath", () => {
  it("goes to the record or its screen", () => {
    expect(openPath("customers", { id: "c1" })).toBe("/customers/c1");
    expect(openPath("repairs", { id: "r1", machine_id: "m1" })).toBe("/machines/m1");
    expect(openPath("quotes", { id: "q1" })).toBe("/quotes/q1");
    expect(openPath("expenses", { id: "e1" })).toBe("/expenses");
    expect(openPath("receivable_promises", { customer_id: "c1" })).toBe("/customers/c1");
    expect(openPath("unknown", {})).toBeNull();
  });
});

describe("lookups", () => {
  it("collects ids to name", () => {
    const ids = idsToLookup([group("repairs", { machine_id: "m1" }), group("customer_relations", { customer_a: "c1", customer_b: "c2" }), group("finance_payments", { finance_id: "f1" })]);
    expect(ids.machines).toEqual(["m1"]);
    expect(ids.customers.sort()).toEqual(["c1", "c2"]);
    expect(ids.finance).toEqual(["f1"]);
  });

  it("uses names of customers and machines that are also in the trash", () => {
    const n = namesFromGroups([group("customers", { id: "c9", name: "지운 고객" }), group("machines", { id: "m9", model_name: "YH6140", serial_number: "X1" })]);
    expect(n.customers.get("c9")).toBe("지운 고객");
    expect(n.machines.get("m9")).toBe("YH6140 · X1");
  });
});

describe("matchGroup", () => {
  it("finds by kind label, title or sub line", () => {
    const g = group("repairs", { repair_content: "유압 호스 교체", repair_date: "2026-12-10", machine_id: "m1" });
    expect(matchGroup(g, "")).toBe(true);
    expect(matchGroup(g, "수리이력")).toBe(true);
    expect(matchGroup(g, "유압")).toBe(true);
    expect(matchGroup(g, "yt5113", names)).toBe(true);
    expect(matchGroup(g, "트랙터")).toBe(false);
  });
});

describe("deletedWhen", () => {
  const now = Date.parse("2026-12-11T06:00:00Z"); // 한국 15:00
  it("reads like people talk", () => {
    expect(deletedWhen("2026-12-11T05:59:40Z", now)).toBe("방금");
    expect(deletedWhen("2026-12-11T05:45:00Z", now)).toBe("15분 전");
    expect(deletedWhen("2026-12-11T01:00:00Z", now)).toBe("5시간 전");
    expect(deletedWhen("2026-12-10T03:00:00Z", now)).toBe("어제");
    expect(deletedWhen("2026-12-07T03:00:00Z", now)).toBe("4일 전");
    expect(deletedWhen("2026-11-20T03:00:00Z", now)).toBe("11/20");
    expect(deletedWhen("2025-11-20T03:00:00Z", now)).toBe("2025.11.20");
  });
});
