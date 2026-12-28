import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { sameName } from "@/lib/boardRepairMatch";

export type RepairDraftPart = {
  id: string;
  draft_id: string;
  part_code: string | null;
  part_name: string;
  quantity: number;
  unit_price: number;
  /** 수리에 실제로 들어간 수량. null = 아직 확인 전, 0 = 안 씀(다시 넣을 것) */
  used_qty?: number | null;
  /** 보험수리 부품 (보험 견적으로) — 아니면 일반 수리(손님 청구) */
  for_insurance?: boolean;
  /** 보험 견적에 넣었으면 그 보험수리 건 */
  sent_insurance_repair_id?: string | null;
  sent_to_insurance_at?: string | null;
  created_at: string;
};

export type RepairDraft = {
  id: string;
  branch: string;
  row_index: number;
  customer_name: string | null;
  machine_type: string | null;
  model: string | null;
  technician: string | null;
  description: string | null;
  labor_cost: number;
  operating_hours: number | null;
  created_at: string;
  updated_at: string;
  is_finalized: boolean;
  /** 이 임시 수리로 만든 수리이력 (올렸으면). 그 수리를 지우면 비고, is_finalized는 그대로 남는다 */
  repair_id?: string | null;
  converted_at?: string | null;
  parts?: RepairDraftPart[];
  /** 목록에서만: 적어 둔 부품 줄 수 */
  part_count?: number;
};

export { draftState, type DraftState } from "@/lib/boardRepairMatch";

export function useRepairDrafts() {
  const qc = useQueryClient();

  const { data: drafts = [], isLoading } = useQuery({
    queryKey: ["repair-drafts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("operation_repair_drafts")
        .select("*, part_rows:operation_repair_draft_parts(count)")
        .eq("is_finalized", false)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as (RepairDraft & { part_rows: { count: number }[] })[]).map(({ part_rows, ...d }) => ({ ...d, part_count: part_rows?.[0]?.count ?? 0 })) as RepairDraft[];
    },
    staleTime: 1000 * 15,
  });

  // 수리이력으로 올린 임시 수리 (repair_id가 없는 예전 전환도 「올림」으로 잠근다)
  const { data: converted = [] } = useQuery({
    queryKey: ["repair-drafts", "converted"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("operation_repair_drafts")
        .select("id, branch, row_index, customer_name, repair_id, converted_at")
        .eq("is_finalized", true)
        .order("converted_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as Pick<RepairDraft, "id" | "branch" | "row_index" | "customer_name" | "repair_id" | "converted_at">[];
    },
    staleTime: 1000 * 30,
  });

  const getDraftForRow = (branch: string, rowIndex: number) =>
    drafts.find(d => d.branch === branch && d.row_index === rowIndex) || null;

  /** 이 칸(같은 손님)의 작업을 이미 수리이력으로 올렸으면 그 임시 수리 (실제 삭제된 연결 작업은 제외) */
  const getConvertedForRow = (branch: string, rowIndex: number, customerName: string | null | undefined) =>
    converted.find(d => d.branch === branch && d.row_index === rowIndex && sameName(d.customer_name, customerName) && (d.repair_id || !d.converted_at)) || null;

  /** 이 칸의 임시 수리 (쓰는 중이든 올린 것이든) + 부품 */
  const fetchDraftWithParts = async (branch: string, rowIndex: number): Promise<RepairDraft | null> => {
    const { data: draft } = await supabase
      .from("operation_repair_drafts")
      .select("*")
      .eq("branch", branch)
      .eq("row_index", rowIndex)
      .maybeSingle();

    if (!draft) return null;

    const { data: parts } = await supabase
      .from("operation_repair_draft_parts")
      .select("*")
      .eq("draft_id", draft.id)
      .order("created_at", { ascending: true });

    return { ...draft, parts: parts || [] } as RepairDraft;
  };

  const upsertDraft = useMutation({
    mutationFn: async (input: {
      branch: string;
      row_index: number;
      customer_name?: string;
      machine_type?: string;
      model?: string;
      technician?: string;
      description?: string;
      labor_cost?: number;
      operating_hours?: number | null;
    }) => {
      const { data, error } = await supabase
        .from("operation_repair_drafts")
        .upsert(
          {
            branch: input.branch,
            row_index: input.row_index,
            customer_name: input.customer_name || null,
            machine_type: input.machine_type || null,
            model: input.model || null,
            technician: input.technician || null,
            description: input.description || null,
            labor_cost: input.labor_cost || 0,
            operating_hours: input.operating_hours ?? null,
            updated_at: new Date().toISOString(),
            // is_finalized는 넣지 않는다: 올린 임시 수리를 임시 저장으로 되살리지 않게 (비우기는 resetDraft만)
          },
          { onConflict: "branch,row_index" }
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-drafts"] }),
  });

  const addDraftPart = useMutation({
    mutationFn: async (input: {
      draft_id: string;
      part_code?: string;
      part_name: string;
      quantity: number;
      unit_price: number;
      for_insurance?: boolean;
    }) => {
      const { error } = await supabase.from("operation_repair_draft_parts").insert({
        draft_id: input.draft_id,
        part_code: input.part_code || null,
        part_name: input.part_name,
        quantity: input.quantity,
        unit_price: input.unit_price,
        for_insurance: !!input.for_insurance,
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-drafts"] }),
  });

  const setDraftPartUsed = useMutation({
    mutationFn: async ({ id, used_qty }: { id: string; used_qty: number | null }) => {
      const { error } = await (supabase as any).from("operation_repair_draft_parts").update({ used_qty }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-drafts"] }),
  });

  /** 부품을 보험/일반으로 (보험 견적에 이미 넣은 부품은 못 바꾼다) */
  const setDraftPartKind = useMutation({
    mutationFn: async ({ id, for_insurance }: { id: string; for_insurance: boolean }) => {
      const { data, error } = await (supabase as any).from("operation_repair_draft_parts")
        .update({ for_insurance }).eq("id", id).is("sent_insurance_repair_id", null).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("보험 견적에 이미 넣은 부품이에요. 보험수리 견적에서 고쳐 주세요.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-drafts"] }),
  });

  const removeDraftPart = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("operation_repair_draft_parts").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-drafts"] }),
  });

  /** 같은 칸을 새 작업으로: 부품을 지우고 내용을 비운 뒤 다시 연다 (올린 수리이력과의 연결도 끊는다 — 수리이력은 그대로) */
  const resetDraft = useMutation({
    mutationFn: async (input: { id: string; customer_name?: string; machine_type?: string; model?: string; technician?: string }) => {
      const { error: pe } = await supabase.from("operation_repair_draft_parts").delete().eq("draft_id", input.id);
      if (pe) throw pe;
      const { data, error } = await (supabase as any)
        .from("operation_repair_drafts")
        .update({
          repair_id: null, converted_at: null, is_finalized: false, description: null, labor_cost: 0, operating_hours: null,
          customer_name: input.customer_name || null, machine_type: input.machine_type || null,
          model: input.model || null, technician: input.technician || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.id)
        .select()
        .single();
      if (error) throw error;
      return data as RepairDraft;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-drafts"] }),
  });

  /** 올렸던 수리이력이 지워진 임시 수리를 부품째 다시 연다 */
  const reopenDraft = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any)
        .from("operation_repair_drafts")
        .update({ is_finalized: false, converted_at: null, updated_at: new Date().toISOString() })
        .eq("id", id)
        .is("repair_id", null);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-drafts"] }),
  });

  const finalizeDraft = useMutation({
    mutationFn: async (draftId: string) => {
      const { error } = await supabase
        .from("operation_repair_drafts")
        .update({ is_finalized: true, updated_at: new Date().toISOString() })
        .eq("id", draftId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-drafts"] }),
  });

  return {
    drafts,
    isLoading,
    setDraftPartUsed,
    setDraftPartKind,
    getDraftForRow,
    getConvertedForRow,
    fetchDraftWithParts,
    resetDraft,
    reopenDraft,
    upsertDraft,
    addDraftPart,
    removeDraftPart,
    finalizeDraft,
  };
}
