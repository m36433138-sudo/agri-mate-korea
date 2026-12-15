import { describe, expect, it } from "vitest";
import { billCustomerForSave, billNameOf, billOptions, defaultBillId, mergeCustomerRepairs, sharedMachineGroups } from "./billCustomer";
import type { FamilyRelation } from "./customerFamily";

const rel = (other_id: string, other_name: string, other_role: string): FamilyRelation => ({
  id: `r-${other_id}`, other_id, other_name, other_phone: null, other_bill_to: null, my_role: "관계자", other_role, note: null,
});

describe("billOptions", () => {
  it("기계 주인이 먼저, 관계 고객은 역할과 함께", () => {
    const opts = billOptions({ id: "p", name: "고객가" }, [rel("c", "법인가(주)", "법인")]);
    expect(opts).toEqual([
      { id: "p", name: "고객가", label: "기계 주인", owner: true },
      { id: "c", name: "법인가(주)", label: "법인", owner: false },
    ]);
  });

  it("주인이 없으면 고를 게 없다", () => {
    expect(billOptions(null, [rel("c", "법인가(주)", "법인")])).toEqual([]);
  });

  it("같은 고객이 두 번 나오면 한 번만, 역할이 비면 「관계」", () => {
    const opts = billOptions({ id: "p", name: "고객가" }, [rel("c", "고객나", ""), rel("c", "고객나", "아들"), rel("p", "고객가", "본인")]);
    expect(opts.map((o) => [o.id, o.label])).toEqual([["p", "기계 주인"], ["c", "관계"]]);
  });
});

describe("defaultBillId", () => {
  const opts = billOptions({ id: "p", name: "고객가" }, [rel("c", "법인가(주)", "법인")]);
  it("직원이 고른 고객이 후보면 그 고객", () => expect(defaultBillId(opts, "c")).toBe("c"));
  it("후보가 아니면 기계 주인", () => expect(defaultBillId(opts, "x")).toBe("p"));
  it("고른 고객이 없으면 기계 주인", () => expect(defaultBillId(opts, null)).toBe("p"));
  it("후보가 없으면 null", () => expect(defaultBillId([], "c")).toBeNull());
});

describe("billCustomerForSave", () => {
  it("기계 주인이면 비운다", () => expect(billCustomerForSave("p", "p")).toBeNull());
  it("다른 고객이면 그 고객", () => expect(billCustomerForSave("c", "p")).toBe("c"));
  it("안 골랐으면 비운다", () => expect(billCustomerForSave(null, "p")).toBeNull());
});

describe("billNameOf", () => {
  it("청구 고객이 있으면 이름", () => expect(billNameOf({ bill_customer_id: "c", bill: { name: " 법인가(주) " } })).toBe("법인가(주)"));
  it("이름을 못 읽으면 「다른 고객」", () => expect(billNameOf({ bill_customer_id: "c", bill: null })).toBe("다른 고객"));
  it("없으면 null", () => expect(billNameOf({ bill_customer_id: null })).toBeNull());
});

describe("sharedMachineGroups", () => {
  it("관계 순서대로 주인별로 묶고 기계 없는 고객은 뺀다", () => {
    const ms = [{ id: "m1", customer_id: "a" }, { id: "m2", customer_id: "b" }, { id: "m3", customer_id: "a" }, { id: "m4", customer_id: "z" }];
    const g = sharedMachineGroups(ms, [rel("b", "고객나", "아들"), rel("a", "고객가", "관계자"), rel("c", "고객다", "법인")]);
    expect(g.map((x) => [x.ownerId, x.role, x.machines.map((m) => m.id)])).toEqual([
      ["b", "아들", ["m2"]],
      ["a", "관계자", ["m1", "m3"]],
    ]);
  });
});

describe("mergeCustomerRepairs", () => {
  it("겹치는 수리는 한 번, 최근 날짜 먼저", () => {
    const own = [{ id: "r1", repair_date: "2026-12-01" }, { id: "r2", repair_date: "2026-12-10" }];
    const billed = [{ id: "r2", repair_date: "2026-12-10" }, { id: "r3", repair_date: "2026-12-05" }];
    expect(mergeCustomerRepairs(own, billed).map((r) => r.id)).toEqual(["r2", "r3", "r1"]);
  });
});
