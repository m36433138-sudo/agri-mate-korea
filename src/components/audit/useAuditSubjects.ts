import { useQueries } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AuditEntry } from "@/lib/audit";
import { recordedStock, type AuditSubject } from "./auditDisplay";

export type SubjectLookup = { subject?: AuditSubject; loading: boolean; failed: boolean };

// 관리자 목록에 보이는 행만 묶는다. 로그 원본과 상세 화면의 권한 및 조회는 그대로 둔다.
export function useAuditSubjects(entries: AuditEntry[]) {
  const batches: { table: "inventory" | "finance_payments"; ids: string[] }[] = [];
  for (const table of ["inventory", "finance_payments"] as const) {
    const ids = [
      ...new Set(entries.flatMap((e) => (e.table_name === table && e.row_id && !recordedStock(e) ? [e.row_id] : []))),
    ];
    for (let i = 0; i < ids.length; i += 80) batches.push({ table, ids: ids.slice(i, i + 80) });
  }
  const results = useQueries({
    queries: batches.map(({ table, ids }) => ({
      queryKey: ["audit-subjects", table, ids],
      staleTime: 30_000,
      retry: 1,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const subjects = new Map<string, AuditSubject>();
        if (table === "inventory") {
          const { data, error } = await supabase
            .from("inventory")
            .select("id, branch, part_code, part_name")
            .in("id", ids)
            .abortSignal(signal);
          if (error) throw error;
          for (const r of data) subjects.set(r.id, { name: r.part_name, branch: r.branch, code: r.part_code });
        } else {
          const { data, error } = await supabase
            .from("finance_payments")
            .select("id, finance_records(customers(name))")
            .in("id", ids)
            .abortSignal(signal);
          if (error) throw error;
          for (const r of data) {
            const name = r.finance_records?.customers?.name;
            if (name) subjects.set(r.id, { name });
          }
        }
        return subjects;
      },
    })),
  });
  const byRow = new Map<string, SubjectLookup>();
  batches.forEach(({ table, ids }, i) => {
    const result = results[i];
    for (const id of ids) byRow.set(table + id, { subject: result.data?.get(id), loading: result.isPending, failed: result.isError });
  });
  return (e: AuditEntry) => byRow.get(e.table_name + e.row_id);
}
