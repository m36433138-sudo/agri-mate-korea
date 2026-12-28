import { useQuery, type QueryClient } from "@tanstack/react-query";
import { db } from "@/components/partReceipts/receiptData";
import { fetchAllRows } from "@/lib/pagination";
import { bookLines, fromLedgerEntries, type LedgerEntryRow } from "@/lib/customerLedger";
import { invalidateReceivables, useLedgerSwitchDate } from "@/components/receivables/receivableData";
import { invalidateRepairViews } from "@/lib/serviceLinks";

export type LedgerMoveRow = {
  id: string; from_customer: string | null; to_customer: string | null; keep_tag: boolean; amount: number; line_count: number;
  first_date: string | null; last_date: string | null; note: string | null; moved_by_name: string | null; moved_at: string;
  undone_at: string | null; undone_by_name: string | null; from_name: string; to_name: string;
  lines: { kind: string; origin_id: string | null; entry_date: string | null; label: string | null; amount: number }[];
};

/** 산 사람을 나중에 이은 판매: 앞쪽은 현장 손님 계정이라 고객 목록에서 안 보인다 (지운 고객과 다르다) */
export const NO_BUYER = "고객 없는 판매";
const partyName = (id: string | null, names: Map<string, string>) => (id ? names.get(id) ?? NO_BUYER : "지운 고객");

/** 이 고객 장부에서 나가거나 들어온 「옮긴 기록」 (0125를 적용하기 전이면 조용히 비운다) */
async function fetchMoves(customerId: string): Promise<LedgerMoveRow[]> {
  const { data, error } = await db.from("ledger_moves")
    .select("id, from_customer, to_customer, keep_tag, amount, line_count, first_date, last_date, note, moved_by_name, moved_at, undone_at, undone_by_name, lines:ledger_move_lines(kind, origin_id, entry_date, label, amount)")
    .or(`from_customer.eq.${customerId},to_customer.eq.${customerId}`).order("moved_at", { ascending: false }).limit(50);
  if (error || !data?.length) return [];
  const ids = [...new Set((data as LedgerMoveRow[]).flatMap((m) => [m.from_customer, m.to_customer]).filter(Boolean))];
  const { data: people } = await db.from("customers").select("id, name").in("id", ids);
  const names = new Map(((people ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  return (data as LedgerMoveRow[]).map((m) => ({ ...m, amount: Number(m.amount) || 0, from_name: partyName(m.from_customer, names), to_name: partyName(m.to_customer, names) }));
}

export type LedgerDeleteRow = {
  id: string; action: "delete" | "edit"; amount: number; line_count: number; first_date: string | null; last_date: string | null; note: string | null;
  /** 고친 기록은 한 줄: 줄 번호(key)와 고치기 전·뒤 값 */
  items: { type: string; origin_id: string | null; date: string; label: string | null; amount: number; key?: string; before?: Record<string, string | number | null>; after?: Record<string, string | number | null> }[];
  deleted_by_name: string | null; deleted_at: string; undone_at: string | null; undone_by_name: string | null;
};
const DELETE_COLS = "id, action, amount, line_count, first_date, last_date, items, note, deleted_by_name, deleted_at, undone_at, undone_by_name";
/** 이 고객 장부(또는 이 기계)에서 지우거나 고친 거래 (원래 값이 든 data 칸은 읽을 수 없다) */
async function fetchDeletes(by: { customerId: string } | { machineId: string }): Promise<LedgerDeleteRow[]> {
  const base = db.from("ledger_deletes").select(DELETE_COLS);
  const { data, error } = await ("customerId" in by ? base.eq("customer_id", by.customerId) : base.contains("machine_ids", [by.machineId]))
    .order("deleted_at", { ascending: false }).limit(50);
  return error ? [] : ((data ?? []) as LedgerDeleteRow[]).map((d) => ({ ...d, amount: Number(d.amount) || 0 }));
}

/** 고객 한 명의 장부: 전환일 전은 천년경영에서 가져온 줄, 전환일부터는 CSGM이 적은 줄 (DB가 저장 순간에 적는다) */
export function useCustomerLedger(customerId: string | null | undefined, enabled = true) {
  const { data: switchDate, isFetched } = useLedgerSwitchDate();
  return useQuery({
    queryKey: ["customer-ledger", customerId, switchDate ?? null],
    enabled: isFetched && enabled && !!customerId,
    queryFn: async () => {
      const [entries, moves, deletes] = await Promise.all([
        fetchAllRows<LedgerEntryRow>((from, to) => db.from("ledger_entries")
          .select("id, book, legacy_customer_code, source_key, entry_date, kind, item_code, item_name, spec, quantity, unit, unit_price, supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free, recorded_at, origin_type, origin_id, for_customer_id, tax_type")
          .eq("customer_id", customerId).order("entry_date").order("source_key").range(from, to)),
        fetchMoves(customerId!),
        fetchDeletes({ customerId: customerId! }),
      ]);
      const b = bookLines(entries, switchDate ?? null);
      // 미수 함께: 가족 거래는 대표 장부에 이름표(for_customer_id)를 달고 적힌다
      const forIds = [...new Set(b.rows.map((r) => r.for_customer_id).filter((v): v is string => !!v))];
      const names = new Map<string, string>();
      if (forIds.length) {
        const { data: people } = await db.from("customers").select("id, name").in("id", forIds);
        for (const p of (people ?? []) as { id: string; name: string }[]) names.set(p.id, p.name);
      }
      // 이름표를 남기고 옮겨 온 CSGM 거래는 줄이 아니라 옮긴 기록에 원래 고객이 있다
      const cameFrom = new Map(moves.filter((m) => m.to_customer === customerId && m.keep_tag && !m.undone_at)
        .flatMap((m) => m.lines.filter((l) => l.origin_id).map((l) => [l.origin_id!, m.from_name] as const)));
      const lines = fromLedgerEntries(b.rows, names).map((l) => (!l.forName && l.originId && cameFrom.has(l.originId) ? { ...l, forName: cameFrom.get(l.originId)! } : l));
      return { lines, switchDate: switchDate ?? null, hiddenMj: b.hiddenMj, tagged: forIds.length, moves, deletes };
    },
  });
}

/** 이 기계의 판매 이력에서 지운 기록 */
export const useMachineTradeDeletes = (machineId: string | undefined) =>
  useQuery({ queryKey: ["machine-sales-history", machineId, "deletes"], enabled: !!machineId, queryFn: () => fetchDeletes({ machineId: machineId! }) });

/** 거래를 옮기거나 지우거나 되돌린 뒤: 원장·미수금과 그 거래가 보이는 화면들 */
export function invalidateLedgerMoves(qc: QueryClient) {
  invalidateReceivables(qc);
  invalidateRepairViews(qc);
  for (const k of ["part-sales", "ledger-switch-preview", "machine", "machines", "machine-units", "machine-sales-history", "customer-machines", "customer-machine-history",
    "used-listings", "used-listing", "stock-costs", "sale-units", "sale-trade-ins", "sale-buyer-machines", "trade-link-options", "other-machines", "inventory-search", "inventory-stats", "trash"]) qc.invalidateQueries({ queryKey: [k] });
}
