/**
 * 재고 수불부 화면의 표·인쇄에 쓰는 글과 고르기 (계산은 stockLedger.ts 그대로).
 * 조회 조건은 회계 장부와 같은 틀(useBookPick)을 쓰는데, 그 지점 값에는 「공통(none)」이 있고 수불부에는 없다.
 */
import { LEDGER_VIEWS, type CostBasis, type LedgerView, type StockLedgerRow, type StockTotals } from "./stockLedger";

export type StockBranch = "all" | "장흥" | "강진";
export const STOCK_BRANCHES: StockBranch[] = ["all", "장흥", "강진"];
export const STOCK_BRANCH_LABEL: Record<StockBranch, string> = { all: "전체", 장흥: "장흥", 강진: "강진" };

/** 회계 장부의 지점 값 → 수불부 지점. 안 고른 것과 「공통」은 전체로 본다 (재고는 늘 어느 창고에 있다) */
export const stockBranchOf = (pick: string | null | undefined): StockBranch => (pick === "장흥" || pick === "강진" ? pick : "all");
/** 수불부 지점 → 회계 장부의 지점 값 */
export const pickBranchOf = (b: StockBranch): string => (b === "all" ? "" : b);

/** 평균 단가 칸: 재고가 남았는데 단가가 없으면 「단가 모름」, 재고도 없으면 빈칸. 0 으로 적지 않는다 */
export const avgCostOf = (r: Pick<StockLedgerRow, "avg_cost" | "close_qty">): number | null => (r.avg_cost ? r.avg_cost : null);
export const avgCostText = (r: Pick<StockLedgerRow, "avg_cost" | "close_qty">): string => (r.avg_cost ? "" : r.close_qty !== 0 ? "단가 모름" : "");

/** 좁은 표 칸에 적는 단가 기준 (긴 글은 basisLabel) */
export const basisShort = (b: CostBasis | null | undefined): string => (b === "공급가" ? "공급가" : b === "포함" ? "포함" : b === "섞임" ? "섞임" : "모름");

/** 인쇄물 제목 아래 작은 글: 지점 · 보기 · 찾는 말 */
export function stockSub(branch: StockBranch, view: LedgerView, q: string): string {
  const v = LEDGER_VIEWS.find((x) => x.value === view)?.label ?? "";
  return [`지점 ${STOCK_BRANCH_LABEL[branch]}`, v, q.trim() ? `찾는 말 「${q.trim()}」` : ""].filter(Boolean).join(" · ");
}

/** 인쇄물 아래에 붙는 글: 화면의 안내·경고와 같은 뜻을 종이에도 남긴다 */
export function stockNotes(t: StockTotals, o: { notice?: string | null; mismatch?: number; shown: number; all: number }): string[] {
  const n = (v: number) => v.toLocaleString("ko-KR");
  return [
    o.shown < o.all ? `전체 ${n(o.all)}품목 가운데 고른 ${n(o.shown)}품목만 찍었어요. 합계도 찍힌 줄의 합계예요.` : "",
    o.notice ?? "",
    "금액은 이동평균단가예요. 출고는 판매·수리·거래 입력(매출원가), 조정은 재고 직접 수정·실사·새 부품 등록·삭제예요.",
    t.mach_qty !== 0 ? "재고 기계를 고치는 데 쓴 부품은 그 기계의 원가라서 출고와 따로 셌어요." : "",
    t.noCost > 0 ? `매입가도 공급가도 없어 0원으로 잡힌 부품이 ${n(t.noCost)}개 있어요.` : "",
    t.noBasis > 0 ? `매입가가 공급가인지 부가세 포함인지 모르는 부품이 ${n(t.noBasis)}개 있어요. 결산 재고로 쓰기 전에 세무사와 확인해 주세요.` : "",
    t.negative > 0 ? `재고가 마이너스인 부품이 ${n(t.negative)}개 있어요.` : "",
    o.mismatch ? `기록과 지금 재고 수량이 다른 칸이 ${n(o.mismatch)}개 있어요.` : "",
  ].filter(Boolean);
}
