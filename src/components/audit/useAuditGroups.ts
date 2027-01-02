import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { db } from "@/components/partReceipts/receiptData";
import type { AuditEntry } from "@/lib/audit";
import { groupAudit, type StockMove, type Subject } from "@/lib/auditGroups";
import { machineRepairsPath } from "@/lib/serviceLinks";

type Row = Record<string, unknown> & { id: string };
type Named = { name?: string | null } | null;
type MachineRef = { id?: string; model_name?: string | null; serial_number?: string | null; customers?: Named } | null;
const model = (m: MachineRef) => [m?.model_name, m?.serial_number && !m.serial_number.startsWith("미확인-") ? m.serial_number : null].filter(Boolean).join(" · ") || undefined;
const MACHINE = "id, model_name, serial_number, customers(name)";

/** 표마다 「누구·무엇」을 찾는 법. 누르면 가는 화면도 같이 */
const SUBJECT: Record<string, { select: string; of: (r: Row) => Subject | undefined }> = {
  inventory: { select: "id, branch, part_code, part_name", of: (r) => ({ name: r.part_name as string, code: r.part_code as string, branch: r.branch as string }) },
  finance_payments: { select: "id, finance_records(customer_id, customers(name))", of: (r) => { const f = r.finance_records as { customer_id?: string; customers?: Named } | null; return f?.customers?.name ? { name: f.customers.name, path: `/customers/${f.customer_id}` } : undefined; } },
  finance_records: { select: "id, customer_id, customers(name)", of: (r) => ((r.customers as Named)?.name ? { name: (r.customers as Named)!.name!, path: `/customers/${r.customer_id}` } : undefined) },
  repairs: { select: `id, repair_content, stock_repair, machine_id, machines(${MACHINE})`, of: (r) => { const m = r.machines as MachineRef; return { name: r.stock_repair ? "우리 재고 기계" : m?.customers?.name ?? "고객 없음", sub: [model(m), r.repair_content].filter(Boolean).join(" · "), path: r.machine_id ? machineRepairsPath(r.machine_id as string, r.id) : undefined }; } },
  machines: { select: MACHINE, of: (r) => { const m = r as unknown as MachineRef; return { name: model(m) ?? "기계", sub: m?.customers?.name ?? undefined, path: `/machines/${r.id}` }; } },
  used_listings: { select: `id, machines(${MACHINE})`, of: (r) => { const m = r.machines as MachineRef; return m ? { name: model(m) ?? "기계", path: `/machines/${m.id}` } : undefined; } },
  part_sales: { select: "id, buyer_name, customer_id, customers(name)", of: (r) => ({ name: (r.customers as Named)?.name ?? (r.buyer_name as string) ?? "현장 손님", path: `/part-sales?sale=${r.id}` }) },
  part_receipts: { select: "id, vendor_name, doc_number", of: (r) => ({ name: (r.vendor_name as string) ?? "거래처 없음", sub: (r.doc_number as string) ?? undefined }) },
  purchases: { select: "id, vendor_name, doc_number", of: (r) => ({ name: (r.vendor_name as string) ?? "거래처 없음", sub: (r.doc_number as string) ?? undefined, path: `/purchases?purchase=${r.id}` }) },
  expenses: { select: "id, vendor", of: (r) => (r.vendor ? { name: r.vendor as string } : undefined) },
  bank_transactions: { select: "id, direction, amount, counterparty, description, tx_date", of: (r) => ({ name: (r.counterparty as string) || (r.description as string) || "이름 없는 줄", sub: `${r.tx_date} · ${r.direction === "in" ? "입금" : "출금"}` }) },
  bank_deposits: { select: "id, depositor_name", of: (r) => ({ name: (r.depositor_name as string) || "이름 없는 입금" }) },
  vendor_payments: { select: "id, vendors(name)", of: (r) => ((r.vendors as Named)?.name ? { name: (r.vendors as Named)!.name! } : undefined) },
  vendors: { select: "id, name", of: (r) => ({ name: r.name as string }) },
  customers: { select: "id, name, address", of: (r) => ({ name: r.name as string, sub: (r.address as string) ?? undefined, path: `/customers/${r.id}` }) },
  operation_rows: { select: "id, customer_name, machine, model, branch", of: (r) => ({ name: (r.customer_name as string) ?? "이름 없음", sub: [r.machine, r.model].filter(Boolean).join(" · "), branch: (r.branch as string) ?? undefined }) },
  onsite_visits: { select: "id, customer_name, machine, model", of: (r) => ({ name: (r.customer_name as string) ?? "이름 없음", sub: [r.machine, r.model].filter(Boolean).join(" · ") }) },
  insurance_repairs: { select: "id, customers(name), machines(model_name, serial_number)", of: (r) => ({ name: (r.customers as Named)?.name ?? "고객 없음", sub: model(r.machines as MachineRef) }) },
  quotes: { select: "id, customer_name, quote_number", of: (r) => ({ name: (r.customer_name as string) ?? "이름 없음", sub: (r.quote_number as string) ?? undefined }) },
  receivable_promises: { select: "id, customer_id, customers(name)", of: (r) => ((r.customers as Named)?.name ? { name: (r.customers as Named)!.name!, path: `/customers/${r.customer_id}` } : undefined) },
  machine_50h_services: { select: `id, machines(${MACHINE})`, of: (r) => { const m = r.machines as MachineRef; return m ? { name: model(m) ?? "기계", sub: m.customers?.name ?? undefined, path: `/machines/${m.id}` } : undefined; } },
};

const chunk = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const s = (v: unknown) => (typeof v === "string" && v ? v : undefined);

/** 지운 줄은 지금 자료에 없으므로 기록에 남은 값으로 이름을 만든다 */
function fromSnapshot(e: AuditEntry): Subject | undefined {
  const c = e.changed ?? {};
  const name = s(c.customer_name) ?? s(c.buyer_name) ?? s(c.vendor_name) ?? s(c.name) ?? s(c.model_name);
  return name ? { name, sub: s(c.repair_content) ?? s(c.serial_number) ?? s(c.model) } : undefined;
}
const ALL_AT = 60;

/**
 * 기록 줄 → 한 번에 한 일. filtered 면 같은 저장의 다른 줄(자료·종류로 걸러져 빠진 것)도 찾아 같이 묶는다.
 * 재고 흐름(inventory_moves)은 세무·마감을 볼 수 있는 사람만 읽는다: 변경 기록은 관리자 화면이라 늘 읽힌다.
 */
export function useAuditGroups(entries: AuditEntry[], filtered: boolean) {
  const ats = useMemo(() => [...new Set(entries.map((e) => e.at))], [entries]);
  const sibling = useQueries({
    queries: (filtered ? chunk(ats, ALL_AT) : []).map((list) => ({
      queryKey: ["audit-same", list], staleTime: 60_000,
      queryFn: async () => { const { data, error } = await db.from("audit_log").select("*").in("at", list).order("at", { ascending: false }).order("id", { ascending: false }).limit(1000); if (error) throw error; return (data ?? []) as AuditEntry[]; },
    })),
    combine: (r) => ({ rows: r.flatMap((x) => x.data ?? []), loading: r.some((x) => x.isLoading) }),
  });
  const all = useMemo(() => {
    const seen = new Map(entries.map((e) => [e.id, e]));
    for (const e of sibling.rows) if (!seen.has(e.id)) seen.set(e.id, e);
    return [...seen.values()].sort((a, b) => (a.at === b.at ? b.id - a.id : a.at < b.at ? 1 : -1));
  }, [entries, sibling.rows]);

  const stockAts = useMemo(() => [...new Set(all.filter((e) => e.table_name === "inventory").map((e) => e.at))], [all]);
  // 종류가 있는 줄만 받는다: 없는 줄은 손으로 고친 것이라 알 것이 없고, 한꺼번에 고친 날엔 1,000줄을 넘어 잘린다
  const moves = useQueries({
    queries: chunk(stockAts, ALL_AT).map((list) => ({
      queryKey: ["audit-moves", list], staleTime: 60_000,
      queryFn: async () => { const { data, error } = await db.from("inventory_moves").select("id, at, op, branch, part_code, qty, qty_after, kind, reason, ref_type, ref_id").in("at", list).neq("op", "opening").not("kind", "is", null).order("id", { ascending: false }).limit(1000); if (error) throw error; return (data ?? []) as StockMove[]; },
    })),
    combine: (r) => ({ rows: r.flatMap((x) => x.data ?? []), loading: r.some((x) => x.isLoading), failed: r.some((x) => x.isError) }),
  });

  const wanted = useMemo(() => {
    const need = new Map<string, Set<string>>();
    const add = (t: string, id: unknown) => { if (SUBJECT[t] && s(id)) need.set(t, (need.get(t) ?? new Set()).add(id as string)); };
    for (const e of all) {
      if (e.action !== "삭제") add(e.table_name, e.row_id);
      else if (e.table_name !== "inventory") { add("machines", e.changed?.machine_id); add("customers", e.changed?.customer_id); add("finance_records", e.changed?.finance_id); }
    }
    for (const m of moves.rows) if (m.ref_type === "repair") add("repairs", m.ref_id);
    return [...need].flatMap(([table, ids]) => chunk([...ids].sort(), 80).map((list) => ({ table, list })));
  }, [all, moves.rows]);
  const subjects = useQueries({
    queries: wanted.map(({ table, list }) => ({
      queryKey: ["audit-who", table, list], staleTime: 60_000, retry: 1,
      queryFn: async () => { const { data, error } = await db.from(table).select(SUBJECT[table].select).in("id", list); if (error) throw error; return { table, rows: (data ?? []) as Row[] }; },
    })),
    combine: (r) => ({ rows: r.flatMap((x) => (x.data ? [x.data] : [])), loading: r.some((x) => x.isLoading) }),
  });

  return useMemo(() => {
    const found = new Map<string, Subject>();
    for (const { table, rows } of subjects.rows) for (const r of rows) { const v = SUBJECT[table].of(r); if (v) found.set(table + r.id, v); }
    const gone = new Map<string, Subject>();
    for (const e of all) {
      if (e.action !== "삭제" || !e.row_id) continue;
      const c = e.changed ?? {};
      const m = found.get("machines" + c.machine_id), who = found.get("customers" + c.customer_id) ?? found.get("finance_records" + c.finance_id);
      const v = m ? { name: m.sub ?? m.name, sub: [m.sub ? m.name : null, s(c.repair_content)].filter(Boolean).join(" · "), path: m.path } : who ?? fromSnapshot(e);
      if (v) gone.set(e.table_name + e.row_id, v);
    }
    return {
      groups: groupAudit(all, moves.rows, (t, id) => found.get(t + id) ?? gone.get(t + id)),
      loading: sibling.loading || moves.loading || subjects.loading, whyFailed: moves.failed,
    };
  }, [all, moves, subjects, sibling.loading]);
}
