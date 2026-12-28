import { describe, expect, it } from "vitest";
import {
  ALL_COMPANIES, BATCH, balanceProblem, balanceTotals, companyOptions, filterAccounts, isCrossCompany, KEYWORD_CATEGORIES, matchLabel, normalizeParty, ONE_TAP, splitProblem, suggestionReady, suggestOutflow, transferInfo, wantsBill,
  type BankAccountRow, type OutflowCandidates, type OutflowOptions,
} from "./bankReconcile";
import { EXPENSE_CATEGORIES } from "./expenses";

const acc = (o: Partial<BankAccountRow>): BankAccountRow => ({
  id: "a1", company_id: "A", company_name: "사업장A", entity_type: "corp", branch: "장흥", nickname: "장흥 통장", bank_code: "0011", bank_name: "NH농협은행", account_number_masked: "301-****-0000-00",
  is_active: true, sort_order: 0, opening_balance: 0, opening_date: "2026-12-01", balance: 1000, book_balance: 1000, bank_balance: 1000, bank_balance_at: null, diff: 0, gap_count: 0, first_gap_on: null,
  day_in: 100, day_out: 50, pending_in_count: 1, pending_in_amount: 100, pending_out_count: 2, pending_out_amount: 50, last_tx_at: null, last_synced_at: null, ...o,
});
const A = acc({}), B = acc({ id: "b1", company_id: "B", company_name: "사업장B", nickname: "강진 통장", branch: "강진", balance: 2000 }), C = acc({ id: "c1", company_id: "C", company_name: "사업장C", entity_type: "sole", nickname: "개인 통장", balance: 3000 });
const all = [A, B, C];

describe("사업자 통합·분리", () => {
  it("전체 통합은 모두 더하고, 사업장을 고르면 그 통장만", () => {
    expect(balanceTotals(filterAccounts(all, ALL_COMPANIES)).balance).toBe(6000);
    expect(filterAccounts(all, "B").map((a) => a.id)).toEqual(["b1"]);
    expect(balanceTotals(filterAccounts(all, "B"))).toMatchObject({ balance: 2000, pendingOut: 2, pendingOutAmount: 50 });
    expect(companyOptions([...all, acc({ id: "a2" })]).map((c) => [c.id, c.accounts])).toEqual([["A", 2], ["B", 1], ["C", 1]]);
  });
  it("안 쓰는 통장은 합계에서 뺀다", () => {
    expect(balanceTotals([A, acc({ id: "x", is_active: false, balance: 999 })]).balance).toBe(1000);
  });
  it("잔액이 안 맞으면 언제부터인지 말한다", () => {
    expect(balanceProblem(A)).toBeNull();
    expect(balanceProblem({ diff: -5000, gap_count: 1, first_gap_on: "2026-12-05" })).toBe("12월 5일부터 빠진 거래가 있거나 기초 잔액이 달라요 (차이 5,000원)");
  });
});

describe("다른 사업자 통장 · 사업자간 이체", () => {
  it("거래한 사업자를 모르면 표시하지 않고, 알고 다를 때만 교차", () => {
    expect(isCrossCompany("A", [])).toBe(false);
    expect(isCrossCompany("A", ["A", "B"])).toBe(false);
    expect(isCrossCompany("A", ["B"])).toBe(true);
    expect(isCrossCompany(null, ["B"])).toBe(false);
  });
  it("사업자가 다른 통장끼리만 사업자간 이체, 법인↔개인은 세무사 확인", () => {
    expect(transferInfo(A, acc({ id: "a2" })).interCompany).toBe(false);
    expect(transferInfo(A, B).interCompany).toBe(true);
    expect(transferInfo(A, B).hint).not.toContain("세무사");
    expect(transferInfo(A, C).hint).toContain("세무사");
  });
});

describe("출금 추천", () => {
  const opts: OutflowOptions = {
    vendors: [{ id: "v1", name: "(주)업체A", balance: 500000, holders: [] }, { id: "v2", name: "업체B", balance: 0, holders: ["예금주나"] }],
    cards: [{ id: "k1", name: "농협 법인카드", issuer: "NH농협카드", last4: "0000" }, { id: "k2", name: "신한 카드", issuer: "신한카드", last4: "1111" }],
    aliases: [{ alias_norm: "별명", vendor_id: "v2", hits: 2 }], rules: [{ id: "r1", keyword: "캡스", category: "기타" }],
  };
  const none: OutflowCandidates = { payments: [], expenses: [], transfers: [] };
  const go = (counterparty: string, c: Partial<OutflowCandidates> = {}, amount = 500000) =>
    suggestOutflow({ amount, counterparty, description: null, memo: null, bank_account_id: "a1" }, opts, { ...none, ...c }, all);

  it("거래처 이름이 같고 미지급과 금액이 같으면 맨 앞", () => {
    expect(go("업체A")[0]).toMatchObject({ kind: "vendor", vendorId: "v1", score: 90 });
  });
  it("이름만 같고 금액이 안 맞으면 「한꺼번에 정리」에 미리 넣지 않는다", () => {
    const s = go("업체A", {}, 777)[0];
    expect(s).toMatchObject({ kind: "vendor", vendorId: "v1" });
    expect(s.score).toBeGreaterThanOrEqual(ONE_TAP);
    expect(s.score).toBeLessThan(BATCH);
  });
  it("예금주 이름·배운 이름으로도 찾는다", () => {
    expect(go("예금주나")[0]).toMatchObject({ vendorId: "v2", reason: "예금주가 같아요" });
    expect(go("별명")[0].vendorId).toBe("v2");
  });
  it("이미 적어 둔 출금·지출이 있으면 새로 만들지 말고 잇기를 먼저", () => {
    const s = go("업체A", { payments: [{ id: "p1", vendor_id: "v1", vendor: "(주)업체A", date: "2026-12-09", method: "계좌이체" }] });
    expect(s[0]).toMatchObject({ kind: "vendor", paymentId: "p1" });
    expect(s.filter((x) => x.vendorId === "v1")).toHaveLength(1);
    expect(go("모름", { expenses: [{ ids: ["e1", "e2"], vendor: "모름상회", description: null, category: "소모품", date: "2026-12-10" }] })[0]).toMatchObject({ kind: "expense", expenseIds: ["e1", "e2"] });
  });
  it("같은 금액 입금이 우리 통장에 있으면 이체, 이름이 우리가 아니면 확인하라고", () => {
    const t = { transfers: [{ id: "i1", account_id: "b1", counterparty: "사업장A", occurred_at: "2026-12-10T01:00:00Z" }] };
    expect(go("사업장B", t)[0]).toMatchObject({ kind: "internal_transfer", pairTxId: "i1", score: 95 });
    expect(go("모름", { transfers: [{ ...t.transfers[0], counterparty: "김고객" }] })[0]).toMatchObject({ score: 55 });
  });
  it("카드대금은 카드사로 어느 카드인지 고르고, 모르면 비워 둔다", () => {
    expect(go("신한카드")[0]).toMatchObject({ kind: "card_settlement", cardId: "k2" });
    expect(go("삼성카드")[0]).toMatchObject({ kind: "card_settlement", cardId: undefined });
  });
  it("규칙이 먼저, 없으면 흔한 적요로 지출 분류", () => {
    expect(go("캡스12월")[0]).toMatchObject({ kind: "expense", category: "기타", score: 74 });
    expect(go("한국전력공사")[0].category).toBe("전기·수도·가스");
    expect(go("KT12월")[0].category).toBe("통신비");
  });
  it("계약금을 맡긴 손님·대표님 이름·보증금을 알아본다 (대표 돈과 보증금은 메모를 적어야 저장된다)", () => {
    const adv = { id: "v", customer: "고객라", purpose: "이앙기 계약금", same: true, refund: null };
    const top = (words: string, extra: Partial<OutflowCandidates>) => go(words, extra, 1_000_000)[0];
    expect(top("고객라", { advances: [adv] })).toMatchObject({ kind: "advance", advanceId: "v" });
    expect(suggestionReady(top("고객라", { advances: [adv] }))).toBe(true);
    expect(top("고객라", { advances: [{ ...adv, refund: "r1" }] })).toMatchObject({ kind: "advance", refundId: "r1" });
    expect(top("고객라", { advances: [{ ...adv, same: false }] }).score).toBeLessThan(ONE_TAP);
    expect(top("대표가", { owner: true })).toMatchObject({ kind: "owner" });
    expect(suggestionReady(top("대표가", { owner: true }))).toBe(false);
    expect(top("임대보증금", {})).toMatchObject({ kind: "deposit" });
  });
  it("보험료·월세·택배·수수료는 한 번에, 보증금은 월세로 보지 않고, 체크카드는 카드대금이 아니라 지출", () => {
    for (const [w, c] of [["자동차보험", "보험료"], ["12월 월세", "임대료"], ["택배사아", "운송·택배"], ["이체수수료", "수수료"], ["주차 과태료", "세금·공과금"]]) {
      const s = go(w)[0];
      expect(s).toMatchObject({ kind: "expense", category: c });
      expect(s.score).toBeGreaterThanOrEqual(ONE_TAP);
    }
    expect(go("임차보증금").map((s) => s.kind)).toEqual(["deposit"]);
    const check = go("편의점자 체크카드");
    expect(check.map((s) => s.kind)).toEqual(["expense"]);
    expect(suggestionReady(check[0])).toBe(false);
    expect([wantsBill(undefined), wantsBill(go("자동차보험")[0]), wantsBill(go("택배사아")[0]), wantsBill(go("국민연금")[0])]).toEqual([true, false, true, false]);
  });
  it("근거가 없으면 추천하지 않는다", () => expect(go("누구세요")).toEqual([]));
  it("추천하는 분류는 모두 지출 관리에 있는 이름", () => {
    for (const [, c] of KEYWORD_CATEGORIES) expect(EXPENSE_CATEGORIES as readonly string[]).toContain(c);
  });
});

describe("작은 규칙", () => {
  it("상호 정리", () => {
    expect([normalizeParty("(주)업체 A"), normalizeParty("업체A㈜"), normalizeParty("주식회사 업체A"), normalizeParty(null)]).toEqual(["업체a", "업체a", "업체a", ""]);
  });
  it("상태 이름", () => {
    expect(matchLabel({ match_status: "pending", match_type: null, inter_company: false, direction: "out" })).toBe("정리 전");
    expect(matchLabel({ match_status: "matched", match_type: "internal_transfer", inter_company: true, direction: "in" })).toBe("사업자간 이체");
  });
  it("나눈 금액 안내", () => {
    expect(splitProblem(1000, [400, 600])).toBeNull();
    expect(splitProblem(1000, [400])).toBe("600원이 남았어요");
    expect(splitProblem(1000, [1200])).toBe("출금액보다 200원 많아요");
  });
});
