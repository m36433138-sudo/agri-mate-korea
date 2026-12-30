import { describe, expect, it } from "vitest";
import { withDiscount } from "./depositMatch";

describe("withDiscount", () => {
  const rec = (id: string, outstanding: number, created_at: string) => ({ id, customer_id: "c", customer_name: "고객가", outstanding, due_date: null, created_at, label: "" });
  it("입금이 들어간 미수부터 깎고, 남으면 다른 미수로, 남은 미수보다 많이는 안 깎는다", () => {
    const rows = [rec("a", 1000, "2026-01-01"), rec("b", 500, "2026-02-01")];
    expect(withDiscount([{ finance_id: "a", amount: 900 }], rows, 50)).toEqual([{ finance_id: "a", amount: 900, discount: 50 }]);
    expect(withDiscount([{ finance_id: "a", amount: 900 }], rows, 300)).toEqual([{ finance_id: "a", amount: 900, discount: 100 }, { finance_id: "b", amount: 0, discount: 200 }]);
    expect(withDiscount([{ finance_id: "a", amount: 900 }], rows, 9999).reduce((s, x) => s + (x.discount ?? 0), 0)).toBe(600);
  });
});
