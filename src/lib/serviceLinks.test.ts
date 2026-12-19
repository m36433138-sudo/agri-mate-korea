import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  accountLabel,
  invalidateRepairViews,
  machineRepairsPath,
  receivablesPath,
  repairAccount,
  type RepairPosting,
} from "./serviceLinks";

const part: RepairPosting = {
  id: "part",
  customer_id: "법인가",
  for_customer_id: "고객가",
  entry_date: "2026-12-11",
  kind: "sale",
  item_name: "예시 부품",
  total_amount: 45000,
  is_free: false,
};

describe("고객·기계와 수리 원장의 연결", () => {
  it("수리의 실제 장부와 청구 고객을 분리하고 조정 금액을 반영한다", () => {
    expect(
      repairAccount([
        part,
        { ...part, id: "labor", total_amount: 15000 },
        { ...part, id: "adjust", total_amount: -3000 },
      ]),
    ).toEqual({ accountId: "법인가", billedId: "고객가", amount: 57000 });
    expect(
      repairAccount([
        { ...part, for_customer_id: null, is_free: true },
        { ...part, for_customer_id: null, kind: "memo" },
      ]),
    ).toEqual({ accountId: "법인가", billedId: "법인가", amount: 0 });
  });

  it("수리 전표가 없거나 청구처가 섞이면 다른 고객의 미수금을 대신 표시하지 않는다", () => {
    expect(repairAccount([])).toBeNull();
    expect(() => repairAccount([part, { ...part, customer_id: "법인나" }])).toThrow();
    expect(() => repairAccount([part, { ...part, for_customer_id: "고객나" }])).toThrow();
  });

  it("선수금과 미수금, 잔액 정보가 없는 경우를 구분한다", () => {
    expect(accountLabel(-8000)).toEqual({ label: "선수금", amount: "8,000원" });
    expect(accountLabel(0).amount).toBe("0원");
    expect(accountLabel(undefined).amount).toBe("잔액 정보 없음");
  });

  it("동일 기종의 다른 작업 대신 지정한 수리와 장부로 이동한다", () => {
    expect(machineRepairsPath("m1", "r2")).toBe("/machines/m1#repair-r2");
    expect(machineRepairsPath("m1")).toBe("/machines/m1#repairs");
    expect(receivablesPath("c2")).toBe("/customers/c2#receivables");
  });

  it("수정 전후 두 고객의 수리·장부·입금 잔액을 모두 다시 읽는다", () => {
    const qc = new QueryClient();
    const keys = [
      ["repairs", "m1"],
      ["customer-repairs", "c1", ["m1"]],
      ["customer-repairs", "c2", []],
      ["customer-family", "c1"],
      ["customer-ledger", "c2"],
      ["customer-receivables", "c1"],
      ["customer-outstanding", "c2"],
      ["repair-posting", "r2"],
    ];
    for (const key of keys) qc.setQueryData(key, []);
    invalidateRepairViews(qc);
    for (const key of keys) expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
    qc.clear();
  });
});
