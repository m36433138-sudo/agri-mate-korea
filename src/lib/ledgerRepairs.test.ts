import { describe, expect, it } from "vitest";
import { existingFor, groupLedger, lineKind, missingInLedger, modelCores, pickMachine, repairContent, repairNotes, repairPartsOf, techniciansOf, type LedgerLine } from "./ledgerRepairs";

const L = (o: Partial<LedgerLine>): LedgerLine => ({ source_key: "k", customer_id: "c1", entry_date: "2026-11-25", item_code: null, item_name: null, spec: null, quantity: 1, unit_price: 0, total_amount: 0, is_free: false, ...o });

// 실제 원장 모양 (2026-11-25 한 고객): 부품 두 줄 + 공임
const day = [
  L({ source_key: "new:mj:261125000300", item_code: "000796", item_name: "A-36", spec: "25122-003600", unit_price: 12500, total_amount: 12500 }),
  L({ source_key: "new:mj:261125001500", item_code: "000377", item_name: "하우스, 슬랫 피더", spec: "1E9111-27690", quantity: 2, unit_price: 40000, total_amount: 80000 }),
  L({ source_key: "new:mj:261125001600", item_name: "공임비(이동진", unit_price: 60000, total_amount: 60000 }),
  L({ source_key: "new:mj:261125001700", item_name: "사장님 서비스", unit_price: -35000, total_amount: -35000 }),
];

describe("원장 줄 나누기", () => {
  it("공임·출장 / 부품 / 할인 / 기타 / 기계", () => {
    expect(lineKind(day[0])).toBe("part");
    expect(lineKind(day[2])).toBe("labor");
    expect(lineKind(L({ item_name: "출장비", spec: "유호상" }))).toBe("labor");
    expect(lineKind(day[3])).toBe("discount");
    expect(lineKind(L({ item_name: "택배비", total_amount: 5000 }))).toBe("other");
    expect(lineKind(L({ item_code: "009", item_name: "YT5113A", unit_price: 48_000_000, total_amount: 48_000_000 }))).toBe("machine");
  });
  it("기사 이름: 괄호 안(닫는 괄호 없어도)과 규격 칸", () => {
    expect(techniciansOf([L({ item_name: "공임비(이동진,이재현" })])).toEqual(["이동진", "이재현"]);
    expect(techniciansOf([L({ item_name: "출장비", spec: "유호상,마성수" }), L({ item_name: "공임비", spec: "유호상" })])).toEqual(["유호상", "마성수"]);
    expect(techniciansOf([L({ item_name: "A-36", item_code: "1", spec: "김영일" })])).toEqual([]);
  });
});

describe("고객·날짜 묶음 → 수리", () => {
  const [g] = groupLedger(day);
  it("한 고객 하루치가 수리 하나", () => {
    expect(g).toMatchObject({ key: "mj:new:c1:2026-11-25", isRepair: true, laborCost: 60000, total: 117500, technicians: ["이동진"] });
    expect(repairContent(g)).toBe("공임비 / 부품: A-36, 하우스, 슬랫 피더 ×2");
    expect(repairNotes(g)).toBe("천년경영 원장에서 가져옴 · 사장님 서비스 -35,000원");
    expect(repairPartsOf(g)).toEqual([
      { code: "25122-003600", name: "A-36", quantity: 1, unit_price: 12500 },
      { code: "1E9111-27690", name: "하우스, 슬랫 피더", quantity: 2, unit_price: 40000 },
    ]);
  });
  it("공임 없는 날은 부품만(수리 아님)", () => {
    const [p] = groupLedger([day[0]]);
    expect(p.isRepair).toBe(false);
  });
});

describe("어느 기계인지", () => {
  const machines = [{ id: "t", model_name: "YT5113A" }, { id: "c", model_name: "YH6140-X" }];
  const models = new Map([["1E9111-27690", ["YH6140 / YH7140"]], ["25122-003600", ["YH6140 / YH7140", "YT490 / YT5101 / YT5113"]]]);
  it("핵심 기종", () => {
    expect(modelCores("YT5113A")).toEqual(["YT5113"]);
    expect(modelCores("YH6140 / YH7140")).toEqual(["YH6140", "YH7140"]);
  });
  it("도면 기종이 더 많이 맞는 기계, 비기면 직원이 고름, 기계 하나면 그것", () => {
    expect(pickMachine(machines, ["1E9111-27690", "25122-003600"], models)).toBe("c");
    expect(pickMachine(machines, ["25122-003600"], models)).toBeNull();
    expect(pickMachine([machines[0]], [], models)).toBe("t");
    expect(pickMachine([], [], models)).toBeNull();
  });
});

describe("중복·누락 거르기", () => {
  const [g] = groupLedger(day);
  const r = (o: Partial<Parameters<typeof existingFor>[1][number]>) => ({ id: "r", customer_id: "c1", repair_date: "2026-11-24", ledger_key: null, repair_content: "", accounting_posted: false, ...o });
  it("같은 고객 ±3일 수리나 이미 가져온 묶음은 이미 있음", () => {
    expect(existingFor(g, [r({})])?.id).toBe("r");
    expect(existingFor(g, [r({ repair_date: "2026-11-20" })])).toBeNull();
    expect(existingFor(g, [r({ customer_id: "c2" })])).toBeNull();
    expect(existingFor(g, [r({ id: "x", repair_date: "2025-01-01", ledger_key: "mj:new:c1:2026-11-25" })])?.id).toBe("x");
  });
  it("앱에만 있는 미기표 수리는 기표 빠뜨림으로", () => {
    expect(missingInLedger([r({ id: "a" }), r({ id: "b", customer_id: "c9" }), r({ id: "c", customer_id: "c9", accounting_posted: true })], [g]).map((x) => x.id)).toEqual(["b"]);
  });
});

describe("직원이 넣고 빼기", () => {
  it("줄을 빼면 금액·내용을 다시 센다, 기계 판매 줄은 처음부터 뺀다", async () => {
    const { summarize, defaultExcluded, holdReasons } = await import("./ledgerRepairs");
    const machineLine = L({ item_code: "009", item_name: "YT5113A", unit_price: 48_000_000, total_amount: 48_000_000 });
    const [g] = groupLedger([...day, machineLine]);
    expect([...defaultExcluded(g)]).toEqual([4]);
    const kept = g.lines.filter((_, i) => i !== 0 && i !== 4);
    const s = summarize(g.key, g.customer_id, g.date, kept);
    expect(s.total).toBe(105000);
    expect(repairContent(s)).toBe("공임비 / 부품: 하우스, 슬랫 피더 ×2");
    expect(holdReasons(g, { existing: null, machineCount: 2, machineId: null })).toEqual(["기계 판매 줄이 있어 그 줄은 뺐어요", "기계가 여러 대라 어느 기계인지 골라야 해요"]);
    expect(holdReasons(groupLedger([day[0]])[0], { existing: null, machineCount: 0, machineId: null })).toEqual(["공임·출장 줄이 없어 부품 판매로 봤어요", "이 고객 기계가 앱에 없어요"]);
  });
});
