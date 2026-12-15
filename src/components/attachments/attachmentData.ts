import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/pagination";
import { digitCore, isUnitLedgerLine, ledgerTerm, type MountedRow, type UnitRow } from "@/lib/attachmentUnits";

export const db = supabase as any;

export type CatalogItem = {
  id: string;
  brand: string;
  name: string;
  model: string | null;
  category: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  rotary_blade_options: string[] | null;
};

const UNIT_SELECT = "id, model_name, serial_number, status, machine_type, entry_date, purchase_price, sale_price, sale_date, customer_id, notes, catalog_id, customers(id, name)";

/** 작업기 모델에 이어진 기계(한 대씩)와 기계에 단 작업기 전부 (목록 카드 숫자·상세 창이 같이 쓴다) */
export function useAttachmentUnits() {
  return useQuery({
    queryKey: ["attachment-units"],
    staleTime: 60_000,
    queryFn: async () => {
      const [units, mounted] = await Promise.all([
        fetchAllRows<UnitRow>((a, b) => db.from("machines").select(UNIT_SELECT).not("catalog_id", "is", null).order("id").range(a, b)),
        fetchAllRows<MountedRow>((a, b) => db.from("machine_attachments")
          .select("id, machine_id, name, model, serial_number, catalog_id, created_at, stock_at:from_stock->>mounted_at, machines(id, model_name, serial_number, status, customers(id, name))")
          .not("catalog_id", "is", null).order("id").range(a, b)),
      ]);
      return { units, mounted };
    },
  });
}

export type LedgerLine = {
  id: string; entry_date: string; book: string; item_name: string; spec: string | null;
  quantity: number | null; unit_price: number | null; total_amount: number | null;
  customer_id: string | null; customers?: { id: string; name: string } | null;
};

/** 천년경영 원장에서 이 모델 본체를 판 줄 (부품·수리 줄은 뺀다) */
export function useLedgerUnitLines(model: string | null | undefined, enabled: boolean) {
  const term = ledgerTerm(model);
  return useQuery({
    queryKey: ["attachment-ledger", term],
    enabled: enabled && !!term,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("ledger_entries")
        .select("id, entry_date, book, item_name, spec, quantity, unit_price, total_amount, customer_id, customers(id, name)")
        .eq("kind", "sale").ilike("item_name", `%${term}%`)
        .order("entry_date", { ascending: false }).limit(500);
      if (error) throw error;
      return ((data ?? []) as LedgerLine[]).filter((l) => isUnitLedgerLine(l.item_name, model));
    },
  });
}

/** 아직 어느 작업기에도 안 이어진, 모델에 같은 숫자가 들어간 기계 (예: 「무논정지기5100 대호」 → KR5100++) */
export function useLinkCandidates(model: string | null | undefined, enabled: boolean) {
  const core = digitCore(model);
  return useQuery({
    queryKey: ["attachment-link-candidates", core],
    enabled: enabled && !!core,
    queryFn: async () => {
      const { data, error } = await db.from("machines").select(UNIT_SELECT)
        .is("catalog_id", null).ilike("model_name", `%${core}%`)
        .or("classification.is.null,classification.not.in.(농업용트랙터,콤바인,이앙기)")
        .order("sale_date", { ascending: false, nullsFirst: false }).limit(30);
      if (error) throw error;
      return (data ?? []) as UnitRow[];
    },
  });
}

export function invalidateAttachmentUnits(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ["attachment-units"] });
  qc.invalidateQueries({ queryKey: ["attachment-link-candidates"] });
  qc.invalidateQueries({ queryKey: ["machines"] });
  qc.invalidateQueries({ queryKey: ["mount-hosts"] });
}

export const BOOK_LABEL: Record<string, string> = { new: "신천년", "old-jh": "구천년 장흥", "old-gj": "구천년 강진", app: "앱" };
