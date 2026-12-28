/** 저장 뒤 결과 창: 방금 저장된 줄을 데이터베이스에서 다시 읽어 사실만 모은다 (쓰지 않는다) */
import { supabase } from "@/integrations/supabase/client";
import type { Common, LedgerFact, SavedFacts, SavedInput } from "@/lib/afterSave";
import { isFirstServiceTarget } from "@/lib/firstService";
import { isCredit } from "@/lib/purchases";

// 새 칸이 자동 생성 타입에 아직 없어서 느슨하게 읽는다 (읽기만 한다)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const num = (v: unknown) => Number(v) || 0;

async function one<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  if (!data) throw new Error("저장한 내용을 찾지 못했어요");
  return data as T;
}
async function many<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

async function switchDate(): Promise<string | null> {
  const { data } = await db.from("ledger_settings").select("switch_date").eq("id", 1).maybeSingle();
  return (data?.switch_date as string | undefined) ?? null;
}

/** 그 고객 장부의 남은 돈 */
async function balanceOf(customerId: string): Promise<number | null> {
  const { data, error } = await db.from("finance_records").select("amount, paid_amount, merged_into").eq("customer_id", customerId).eq("record_type", "receivable");
  if (error) return null;
  return ((data ?? []) as { amount: number; paid_amount: number | null; merged_into: string | null }[])
    .reduce((s, r) => s + (r.merged_into ? 0 : num(r.amount) - num(r.paid_amount)), 0);
}

/** 이 저장으로 거래 원장에 적힌 줄 (수리·판매·부품 판매) */
async function common(origin: string, ids: string[]): Promise<Common> {
  const [lines, sw] = await Promise.all([
    ids.length ? many<{ customer_id: string; kind: string; total_amount: number; discount_amount: number; customers: { name: string } | null }>(
      db.from("ledger_entries").select("customer_id, kind, total_amount, discount_amount, customers!ledger_entries_customer_id_fkey(name)").eq("book", "app").eq("origin_type", origin).in("origin_id", ids)) : Promise.resolve([]),
    switchDate(),
  ]);
  const money = lines.filter((l) => l.kind === "sale" || l.kind === "discount");
  const first = money[0];
  const ledger: LedgerFact | null = first
    ? { accountId: first.customer_id, accountName: first.customers?.name ?? "현장 손님", walkin: !first.customers, sale: money.reduce((s, l) => s + num(l.total_amount) - num(l.discount_amount), 0) }
    : null;
  return { ledger, switchDate: sw, balance: ledger ? await balanceOf(ledger.accountId) : null };
}

type Hist = { id: string; event_date: string; price: number | null; created_at: string; from_customer_id: string | null; to_customer_id: string | null; from: { name: string } | null; to: { name: string } | null };
const HIST = "id, event_date, price, created_at, from_customer_id, to_customer_id, from:customers!machine_sales_history_from_customer_id_fkey(name), to:customers!machine_sales_history_to_customer_id_fkey(name)";
const lastEvent = (machineId: string, type: string) =>
  one<Hist>(db.from("machine_sales_history").select(HIST).eq("machine_id", machineId).eq("event_type", type).order("created_at", { ascending: false }).limit(1).maybeSingle());
/** 같은 저장으로 같이 적힌 다른 기계들 (달린 작업기, 돌려준 보상 중고) */
const together = async (machineId: string, type: string, at: string) =>
  (await many<{ machines: { model_name: string } | null }>(db.from("machine_sales_history").select("machines!machine_sales_history_machine_id_fkey(model_name)").eq("related_machine_id", machineId).eq("event_type", type).eq("created_at", at)))
    .map((r) => r.machines?.model_name ?? "기계");

export async function loadFacts(input: SavedInput): Promise<SavedFacts> {
  switch (input.kind) {
    case "machine_sale": {
      const [m, h] = await Promise.all([
        one<{ id: string; model_name: string; machine_type: string; classification: string | null; manufacturer: string | null; sale_date: string | null; customer_id: string | null; kind: string }>(
          db.from("machines").select("id, kind, model_name, machine_type, classification, manufacturer, sale_date, customer_id").eq("id", input.machineId).maybeSingle()),
        lastEvent(input.machineId, "sale"),
      ]);
      const [c, units, trade] = await Promise.all([
        common("machine", [h.id]),
        together(m.id, "sale", h.created_at),
        input.tradeInId
          ? Promise.all([one<{ model_name: string }>(db.from("machines").select("model_name").eq("id", input.tradeInId).maybeSingle()), lastEvent(input.tradeInId, "trade_in")])
          : Promise.resolve(null),
      ]);
      return {
        kind: "machine_sale", ...c, machineId: m.id, model: m.model_name, buyerId: h.to_customer_id, buyerName: h.to?.name ?? null, price: num(h.price), date: h.event_date,
        firstService: isFirstServiceTarget(m), closing: m.kind === "본기계", units, tradeIn: trade ? { id: input.tradeInId!, model: trade[0].model_name, price: num(trade[1].price) } : null,
      };
    }
    case "machine_return": {
      const [m, h] = await Promise.all([
        one<{ id: string; model_name: string; machine_type: string }>(db.from("machines").select("id, model_name, machine_type").eq("id", input.machineId).maybeSingle()),
        lastEvent(input.machineId, "return"),
      ]);
      const [c, back] = await Promise.all([common("machine", [h.id]), together(m.id, "trade_in_back", h.created_at)]);
      return {
        kind: "machine_return", ...c, machineId: m.id, model: m.model_name, customerId: h.from_customer_id, customerName: h.from?.name ?? null,
        refund: num(h.price), date: h.event_date, used: m.machine_type === "중고기계", tradeBack: back,
      };
    }
    case "machine_in": {
      const [m, repairs] = await Promise.all([
        one<{ model_name: string; machine_type: string }>(db.from("machines").select("model_name, machine_type").eq("id", input.id).maybeSingle()),
        db.from("repairs").select("id", { count: "exact", head: true }).eq("machine_id", input.id),
      ]);
      const trade = input.from === "trade_in"
        ? (await db.from("machine_sales_history").select("related_machine_id, from:customers!machine_sales_history_from_customer_id_fkey(name)").eq("machine_id", input.id).eq("event_type", "trade_in").order("created_at", { ascending: false }).limit(1).maybeSingle()).data
        : null;
      const sold = trade?.related_machine_id ? (await db.from("machines").select("model_name").eq("id", trade.related_machine_id).maybeSingle()).data : null;
      return {
        kind: "machine_in", id: input.id, model: m.model_name, from: input.from, used: m.machine_type === "중고기계", repairs: repairs.count ?? 0,
        owner: (trade?.from?.name as string | undefined) ?? null, soldModel: (sold?.model_name as string | undefined) ?? null,
      };
    }
    case "repair": {
      const isMissing = (branch: string, code?: string | null) => !!input.missing?.some((m) => m.branch === branch && m.part_code === code);
      const r = await one<{
        id: string; machine_id: string | null; repair_date: string; total_cost: number | null; is_free_service: boolean | null; stock_repair: boolean | null; bill_customer_id: string | null;
        machines: { model_name: string; customer_id: string | null; customers: { name: string } | null } | null;
        bill: { name: string } | null; repair_parts: { branch: string; is_imported: boolean; parts: { part_number: string | null } | null }[];
      }>(db.from("repairs").select("id, machine_id, repair_date, total_cost, is_free_service, stock_repair, bill_customer_id, machines(model_name, customer_id, customers(name)), bill:customers!repairs_bill_customer_id_fkey(name), repair_parts(branch, is_imported, parts(part_number))").eq("id", input.id).maybeSingle());
      const [c, pays] = await Promise.all([
        common("repair", [r.id]),
        many<{ amount: number }>(db.from("finance_payments").select("amount").eq("origin_type", "repair").eq("origin_id", r.id)),
      ]);
      const byBranch = new Map<string, number>();
      for (const p of r.repair_parts) if (!p.is_imported && !isMissing(p.branch, p.parts?.part_number)) byBranch.set(p.branch, (byBranch.get(p.branch) ?? 0) + 1);
      return {
        kind: "repair", ...c, id: r.id, machineId: r.machine_id, model: r.machines?.model_name ?? "기계", ownerId: r.bill_customer_id ?? r.machines?.customer_id ?? null,
        ownerName: r.bill?.name ?? r.machines?.customers?.name ?? null, date: r.repair_date, total: num(r.total_cost), free: !!r.is_free_service, stock: !!r.stock_repair,
        parts: [...byBranch].map(([branch, kinds]) => ({ branch, kinds })), paid: pays.reduce((s, p) => s + num(p.amount), 0), missing: input.missing,
      };
    }
    case "part_sale": {
      const s = await one<{ id: string; customer_id: string | null; buyer_name: string | null; branch: string; sale_date: string; total_amount: number; paid_amount: number; customers: { name: string } | null; part_sale_items: { quantity: number; part_code: string }[] }>(
        db.from("part_sales").select("id, customer_id, buyer_name, branch, sale_date, total_amount, paid_amount, customers(name), part_sale_items(quantity, part_code)").eq("id", input.id).maybeSingle());
      return {
        kind: "part_sale", ...(await common("part_sale", [s.id])), id: s.id, customerId: s.customer_id, buyerName: s.customers?.name ?? s.buyer_name, branch: s.branch, date: s.sale_date,
        qty: s.part_sale_items.reduce((t, i) => t + (input.missing?.some((m) => m.part_code === i.part_code) ? 0 : num(i.quantity)), 0), missing: input.missing, total: num(s.total_amount), paid: num(s.paid_amount),
      };
    }
    case "payment":
      return { kind: "payment", customerId: input.customerId, customerName: input.customerName, amount: input.amount, discount: input.discount, balance: await balanceOf(input.customerId) };
    case "purchase": {
      const p = await one<{ id: string; vendor_name: string; total_amount: number; payment_method: string; branch: string | null; purchase_items: { item_kind: string; quantity: number }[] }>(
        db.from("purchases").select("id, vendor_name, total_amount, payment_method, branch, purchase_items(item_kind, quantity)").eq("id", input.id).maybeSingle());
      return {
        kind: "purchase", id: p.id, vendor: p.vendor_name, total: num(p.total_amount), credit: isCredit(p.payment_method), method: p.payment_method, branch: p.branch,
        parts: p.purchase_items.filter((i) => i.item_kind === "부품").length,
        units: p.purchase_items.filter((i) => i.item_kind === "기계" || i.item_kind === "작업기").reduce((t, i) => t + num(i.quantity), 0),
      };
    }
    case "parts_received":
      return { kind: "parts_received", branch: input.branch, lines: input.lines, qty: input.qty, left: input.left };
  }
}
