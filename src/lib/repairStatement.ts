import { supabase } from "@/integrations/supabase/client";
import type { StatementDoc, StatementLine } from "./printPartSale";
import { asTaxType } from "./taxType";
import { callRpc } from "./callRpc";

const db = supabase as any;

export type RepairForStatement = {
  id: string;
  repair_date: string;
  repair_content: string | null;
  technician: string | null;
  labor_cost: number | null;
  total_cost: number | null;
  notes: string | null;
  is_free_service?: boolean | null;
  free_reason?: string | null;
  waived_amount?: number | null;
  machine?: { model_name: string | null; serial_number: string | null } | null;
  customer?: { name: string; phone: string | null; address: string | null; tax_type?: string | null } | null;
  /** 청구 고객이 기계 주인과 다르면 기계 주인 이름 (법인으로 계산한 개인 기계 등) */
  machineOwner?: string | null;
  parts: { part_number: string | null; part_name: string | null; quantity: number; unit_price: number }[];
  /** 이 수리 값이 장부에 어떻게 남아 있는지 (repair_settlement) */
  settlement: RepairSettlement;
};

/**
 * 수리 값의 결제 상태 (repair_settlement, migration 0145). 0067 뒤로 수리마다 미수 줄이 없어서 장부와 입금에서 읽는다.
 * posted = 장부에 있음 · before = 전환일 전이라 받은 돈을 모름 · stock = 재고 기계 수리 · none = 청구할 고객 없음
 */
export type RepairSettlement =
  | { state: "posted"; /** 장부에 올린 금액 */ charged: number; /** 이 수리에 이어진 입금 */ paid: number; discount: number; /** 청구한 분 계정의 지금 잔액 */ owed: number }
  | { state: "before" | "stock" | "none" };

/**
 * 명세서에 찍을 받은 금액·남은 금액. null = 알 수 없음(금액만 찍는다).
 * 이 수리에 이어진 돈을 먼저 보고, 입금전표처럼 계정에 통째로 낸 돈은 계정 잔액으로 안다: 계정에 남은 돈보다 많이 청구하지 않는다.
 */
export function repairPaid(s: RepairSettlement): { total: number; paid: number; discount: number; due: number } | null {
  if (s.state !== "posted") return null;
  const total = Number(s.charged) || 0, discount = Math.max(0, Number(s.discount) || 0);
  if (total <= 0) return null; // 0원 수리는 받을 것도 받은 것도 없다
  const left = Math.max(0, total - discount - (Number(s.paid) || 0));
  const due = Math.min(left, Math.max(0, Number(s.owed) || 0));
  return { total, discount, due, paid: Math.max(0, total - discount - due) };
}

/** 수리번호: RP-YYMMDD-ID앞4자리 */
export const repairDocNumber = (r: Pick<RepairForStatement, "id" | "repair_date">) =>
  `RP-${r.repair_date.replace(/-/g, "").slice(2, 8)}-${r.id.replace(/-/g, "").slice(0, 4).toUpperCase()}`;

/** 수리 기록 → 거래명세서. 무상(서비스)이면 원래 금액을 보여 주고 합계는 0원. */
export function repairToStatement(r: RepairForStatement): StatementDoc {
  const lines: StatementLine[] = r.parts.map((p) => ({
    code: p.part_number, name: p.part_name || p.part_number || "부품", qty: Number(p.quantity) || 0, unit: "EA",
    unitPrice: Number(p.unit_price) || 0, amount: (Number(p.quantity) || 0) * (Number(p.unit_price) || 0),
  }));
  const labor = Number(r.labor_cost) || 0;
  if (labor > 0) lines.push({ code: null, name: `공임${r.technician ? ` (${r.technician})` : ""}`, qty: 1, unitPrice: labor, amount: labor });
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const free = !!r.is_free_service;
  const waived = free ? Number(r.waived_amount) || subtotal : 0;
  const st = r.settlement, money = free ? null : repairPaid(st);
  // 장부에 있으면 장부 금액 그대로 (0원 수리에 부품 값이 합계로 찍히지 않게)
  const total = free ? 0 : st.state === "posted" ? Number(st.charged) || 0 : Number(r.total_cost) || subtotal;
  const machine = [r.machine?.model_name, r.machine?.serial_number && `(${r.machine.serial_number})`].filter(Boolean).join(" ");
  return {
    docNo: repairDocNumber(r),
    date: r.repair_date,
    subtitle: "수리",
    buyerName: r.customer?.name ?? "고객",
    buyerPhone: r.customer?.phone,
    buyerAddress: r.customer?.address,
    lines,
    subtotal,
    total,
    paid: money?.paid ?? 0,
    due: free ? 0 : money ? money.due : null,
    payLabel: free ? "무상(서비스)" : !money ? "-" : (money.due > 0 ? (money.paid > 0 ? "일부 입금" : "외상") : "완납") + (money.discount > 0 ? ` · 할인 ${money.discount.toLocaleString("ko-KR")}원` : ""),
    notes: [machine && `기계: ${machine}${r.machineOwner ? ` · 기계 주인 ${r.machineOwner}` : ""}`, r.repair_content && `수리 내용: ${r.repair_content}`, r.notes].filter(Boolean).join("\n") || null,
    freeService: free ? { waived, reason: r.free_reason } : null,
    taxType: asTaxType(r.customer?.tax_type),
  };
}

/** 인쇄 창에서 직원에게만 보이는 말: 종이에 결제가 왜 그렇게 찍히는지 */
export function repairSettleHint(r: Pick<RepairForStatement, "settlement" | "is_free_service">): string {
  if (r.is_free_service) return "무상(서비스)으로 찍혀요.";
  if (r.settlement.state === "before") return "장부 전환일 전 수리라 받은 돈을 알 수 없어요. 금액만 찍고 「영수」나 「청구」라고 쓰지 않아요. 잔액까지 필요하면 고객 화면의 거래 원장에서 인쇄해 주세요.";
  if (r.settlement.state === "stock") return "재고 기계 수리라 청구한 손님이 없어요. 금액만 찍혀요.";
  const m = repairPaid(r.settlement);
  if (!m) return "장부에 올린 금액이 없어요. 결제 칸은 비워 두고 찍혀요.";
  const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
  if (m.due <= 0) return "다 받은 수리라 「완납 · 영수합니다」로 찍혀요.";
  return `${m.paid > 0 ? `받은 돈 ${won(m.paid)}, ` : ""}남은 돈 ${won(m.due)} — 「청구합니다」로 찍혀요.${m.due < Number((r.settlement as { charged: number }).charged) - m.discount - Number((r.settlement as { paid: number }).paid) ? " (이 고객이 지금 갚을 돈까지만 적어요)" : ""}`;
}

/** 수리 한 건을 거래명세서용으로 불러온다 (기계·고객·부품·결제 상태). 청구 고객이 따로 있으면 그 고객 앞으로 */
export async function loadRepairForStatement(repairId: string): Promise<RepairForStatement> {
  const [{ data: r, error }, { data: parts, error: partErr }, settlement] = await Promise.all([
    db.from("repairs").select("id, repair_date, repair_content, technician, labor_cost, total_cost, notes, is_free_service, free_reason, waived_amount, bill:customers!repairs_bill_customer_id_fkey(name, phone, address, tax_type), machines(model_name, serial_number, customers(name, phone, address, tax_type))").eq("id", repairId).single(),
    db.from("repair_parts").select("quantity, unit_price, parts(part_number, part_name)").eq("repair_id", repairId),
    callRpc<RepairSettlement>("repair_settlement", { p_repair: repairId }),
  ]);
  if (error || partErr) throw new Error((error ?? partErr).message);
  return {
    ...r,
    machine: r.machines ? { model_name: r.machines.model_name, serial_number: r.machines.serial_number } : null,
    customer: r.bill ?? r.machines?.customers ?? null,
    machineOwner: r.bill ? r.machines?.customers?.name ?? null : null,
    parts: (parts ?? []).map((p: any) => ({ part_number: p.parts?.part_number ?? null, part_name: p.parts?.part_name ?? null, quantity: p.quantity, unit_price: p.unit_price })),
    settlement,
  };
}
