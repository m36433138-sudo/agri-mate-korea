import { describe, expect, it } from "vitest";
import { countsInPurchase, deductText, guessDeduct, guessProof, lacksProof, proofNote, proofView, type ProofRow } from "./expenseProof";
import { categoryChoices, spreadVat } from "./expenses";

const row = (r: Partial<ProofRow>): ProofRow => ({ category: "소모품", amount: 55_000, ...r });

describe("지출 증빙과 공제", () => {
  it("증빙은 계산서·카드·현금영수증만 알 수 있다", () => {
    expect(guessProof({ source: "tax_invoice" })).toBe("세금계산서");
    expect(guessProof({ card_id: "x" })).toBe("카드");
    expect(guessProof({ payment_method: "법인카드" })).toBe("카드");
    expect(guessProof({ payment_method: "현금영수증" })).toBe("현금영수증");
    expect(guessProof({ payment_method: "현금" })).toBeNull();
  });
  it("기름값과 차량은 묻고, 접대·간이·면세는 안 된다", () => {
    expect(guessDeduct("유류비", "카드")).toEqual({ ok: null, reason: null });
    expect(guessDeduct("접대", "카드")).toEqual({ ok: false, reason: "접대" });
    expect(guessDeduct("소모품", "간이영수증")).toEqual({ ok: false, reason: "계산서 없음" });
    expect(guessDeduct("소모품", "계산서")).toEqual({ ok: false, reason: "면세 관련" });
    expect(guessDeduct("소모품", "카드").ok).toBe(true);
    expect(guessDeduct("소모품", null).ok).toBeNull();
  });
  it("사람이 고른 값은 규칙보다 먼저다", () => {
    const r = row({ category: "유류비", proof_type: "카드", vat_deductible: false, no_deduct_reason: "승용차", proof_checked_by: "직원B" });
    expect(proofView(r)).toMatchObject({ ok: false, reason: "승용차", byHand: true });
    expect(deductText(r)).toBe("안 됨(승용차)");
  });
  it("3만원이 넘는데 증빙이 없으면 알리고, 문제가 없으면 조용하다", () => {
    expect(lacksProof(row({ proof_type: "간이영수증", amount: 30_000 }))).toBe(false);
    expect(proofNote(row({ proof_type: "간이영수증", amount: 30_001 }))).toEqual({ text: "증빙 없음", tone: "warn" });
    expect(proofNote(row({ payment_method: "법인카드", vat: 5_000 }))).toBeNull();
    expect(proofNote(row({ category: "접대", payment_method: "법인카드" }))?.tone).toBe("ask");
    expect(proofNote(row({ category: "유류비", payment_method: "법인카드", vat: 5_000 }))?.text).toBe("공제되는지 골라 주세요");
    expect(proofNote(row({ category: "유류비", payment_method: "법인카드", vat: null }))).toBeNull();
  });
  it("부품·기계 매입 줄은 매입에서 센다", () => {
    expect(["부품 매입", "기계 매입", "작업기 매입", "소모품"].map(countsInPurchase)).toEqual([true, true, true, false]);
  });
  it("영수증의 부가세를 줄마다 나누면 합이 딱 맞고, 이상하면 그대로 둔다", () => {
    const r = (...a: number[]) => a.map((amount) => ({ amount, vat: null as number | null }));
    const out = spreadVat(r(11_000, 22_000, 100), 33_100, 3_009);
    expect(out.reduce((s, x) => s + (x.vat ?? 0), 0)).toBe(3_009);
    expect(spreadVat(r(11_000), 11_000, 2_000)[0].vat).toBeNull(); // 11분의 1을 넘는다
    expect(spreadVat(r(11_000), 22_000, 1_000)[0].vat).toBeNull(); // 합계가 다르다
  });
  it("예전 분류 「세금·수수료」는 이미 그 분류인 줄에서만 고를 수 있다", () => {
    expect(categoryChoices()).not.toContain("세금·수수료");
    expect(categoryChoices("세금·수수료")).toContain("세금·수수료");
    expect(categoryChoices()).toEqual(expect.arrayContaining(["접대", "수수료", "세금·공과금", "기타"]));
  });
});
