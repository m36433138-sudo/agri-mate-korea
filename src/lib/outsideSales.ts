/**
 * 장부에 안 들어간 거래 (고객 없는 부품 판매, 구매자를 모르는 기계 판매, 청구를 안 올린 보험수리, 청구할 고객이 없는 수리).
 * outside_sales(p_from, p_to) 가 찾고, 사람이 하나씩 골라 assign_sale_buyer 로 넣는다. 저절로 넣지 않는다.
 */
export type OutsideKind = "part_sale" | "machine" | "repair" | "insurance";
export type OutsideRow = {
  kind: OutsideKind; id: string; sale_date: string; branch: string | null; label: string; buyer: string | null; amount: number;
  /** outside 장부에 없음 · walkin 현장 손님 장부에 있음 */
  state: "outside" | "walkin"; why: string; machine_id: string | null; suggest_id: string | null; suggest_name: string | null; method: string | null;
};
export type OutsideSales = { switch_date: string; closed_through: string | null; rows: OutsideRow[] };

export const OUTSIDE_KIND_LABEL: Record<OutsideKind, string> = { part_sale: "부품 판매", machine: "기계 판매", repair: "수리", insurance: "보험수리" };
/** 한 줄에서 무엇을 누르면 되는지 */
export const OUTSIDE_HINT: Record<OutsideKind, string> = {
  part_sale: "산 사람을 고객으로 잇거나 현장 손님 장부에 넣어요",
  machine: "산 사람을 고객으로 잇거나 현장 손님 장부에 넣어요",
  repair: "기계에 고객을 이으면 그 고객 장부에 저절로 올라가요",
  insurance: "보험수리에서 「청구하기」를 누르면 장부에 올라가요",
};
export const outsideLink = (r: OutsideRow): string => (r.kind === "insurance" ? `/insurance-repairs?bill=${r.id}` : r.kind === "machine" ? `/machines/${r.machine_id}` : r.kind === "repair" ? `/machines/${r.machine_id}#repair-${r.id}` : "/part-sales");

export const outsideTotals = (rows: OutsideRow[]) => {
  const pick = (s: OutsideRow["state"]) => rows.filter((r) => r.state === s);
  const sum = (xs: OutsideRow[]) => ({ n: xs.length, amount: xs.reduce((t, r) => t + (Number(r.amount) || 0), 0) });
  return { outside: sum(pick("outside")), walkin: sum(pick("walkin")) };
};

/* ── 구매자 정하기 (assign_sale_buyer) ───────────────────────── */
export type AssignTo = "customer" | "walkin" | "none";
export type AssignTarget = {
  kind: "machine" | "part_sale";
  /** 판매 기록 id. 기계 화면에서 열면 없을 수 있다 (그 기계의 마지막 판매) */
  id?: string | null; machineId?: string | null;
  title: string; date: string | null; amount: number | null; buyer?: string | null;
  walkin: boolean; branch?: string | null; method?: string | null;
  suggest?: { id: string; name: string } | null;
};
export type AssignForm = { to: AssignTo; customerId: string; customerLabel: string; isNew: boolean; newName: string; newPhone: string; branch: string; method: string; paid: "" | "paid" | "unpaid" };
export const ONSPOT_METHODS = ["현금", "계좌이체", "카드"];

export const emptyAssign = (t: AssignTarget): AssignForm => ({
  to: "customer", customerId: t.suggest?.id ?? "", customerLabel: t.suggest?.name ?? "", isNew: false, newName: t.buyer?.trim() ?? "", newPhone: "",
  branch: t.branch ?? "", method: t.method ?? "", paid: "",
});

/** 전환일 뒤이고 아직 장부에 없을 때만 돈을 받았는지 묻는다 (현장 손님 장부에 있으면 이미 다 받은 것) */
export const asksPaid = (t: AssignTarget, f: AssignForm, beforeSwitch: boolean) => f.to === "customer" && !t.walkin && !beforeSwitch && (t.amount ?? 0) > 0;

export function assignProblems(t: AssignTarget, f: AssignForm, beforeSwitch: boolean): string[] {
  const out: string[] = [];
  if (f.to === "customer") {
    if (f.isNew ? !f.newName.trim() : !f.customerId) out.push(f.isNew ? "새 고객 이름을 적어 주세요" : "산 사람을 고객 목록에서 골라 주세요");
    if (asksPaid(t, f, beforeSwitch) && !f.paid) out.push("돈을 그 자리에서 다 받았는지, 외상인지 골라 주세요");
  }
  if (f.to === "walkin") {
    if (beforeSwitch) out.push("장부 전환일 전 판매는 천년경영 기록이라 현장 손님 장부에 안 넣어요");
    if (t.kind === "machine" && !f.branch) out.push("어느 지점에서 팔았는지 골라 주세요");
    if (!f.method) out.push("돈을 어떻게 받았는지 골라 주세요");
  }
  return out;
}

export const assignPayload = (t: AssignTarget, f: AssignForm, customerId: string | null, beforeSwitch: boolean) => ({
  kind: t.kind, ...(t.id ? { id: t.id } : {}), ...(t.machineId ? { machine_id: t.machineId } : {}), to: f.to,
  ...(f.to === "customer" ? { customer_id: customerId } : {}),
  ...(f.branch ? { branch: f.branch } : {}), ...(f.method ? { method: f.method } : {}),
  ...(asksPaid(t, f, beforeSwitch) ? { paid: f.paid === "paid" } : {}),
});

export type AssignResult = { move_id: string | null; posted: boolean; why: "before_switch" | "no_sale_row" | null; amount: number | null; left?: number | null; customer?: string; before?: number; after?: number; dry?: boolean };
const won = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;
/** 저장하기 전에 보여 주는 글 · 저장한 뒤 알림 글 */
export function assignLines(f: Pick<AssignForm, "to">, r: AssignResult): string[] {
  if (f.to === "none") return ["장부에서 빼요. 판매 기록과 재고는 그대로 남아요."];
  if (f.to === "walkin") return [`현장 손님 장부에 매출 ${won(r.amount)}과 받은 돈이 같이 적혀 남는 돈은 0원이에요.`, "부가세 집계와 세무사 자료에 들어가요."];
  const out = [`${r.customer ?? "고객"}님 거래로 이어요.`];
  if (r.why === "before_switch") out.push("장부 전환일 전 판매라 거래 원장 잔액은 안 바뀌어요.");
  else if (r.why === "no_sale_row") out.push("판매 기록이 없는 기계라 기계 주인만 적고, 거래 원장은 안 바뀌어요.");
  else if (r.before != null && r.after != null) out.push(r.before === r.after ? `잔액은 그대로 ${won(r.after)}이에요.` : `잔액 ${won(r.before)} → ${won(r.after)}`);
  return out;
}
