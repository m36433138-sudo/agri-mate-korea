import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ProcureFields } from "@/lib/procureParts";

export type RepairNote = {
  id: string;
  branch: string;
  row_index: number;
  /** 알림·예전 화면용 한 줄 글 (아래 세 칸을 조합한 것) */
  content: string;
  part_code?: string | null;
  part_name?: string | null;
  quantity?: number | null;
  is_done: boolean;
  created_at: string;
  done_at: string | null;
  /** 언제 시켰고(누가) 언제 오는지. 왔으면 is_done */
  ordered_on?: string | null;
  ordered_by?: string | null;
  expected_on?: string | null;
};

export function useRepairNotes() {
  const qc = useQueryClient();

  const { data: allNotes = [], isLoading } = useQuery({
    queryKey: ["repair-notes"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("repair_notes")
        .select("*")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data as RepairNote[];
    },
    staleTime: 1000 * 30,
  });

  const getNotesForRow = (branch: string, rowIndex: number) =>
    allNotes.filter(n => n.branch === branch && n.row_index === rowIndex);

  const pendingCount = allNotes.filter(n => !n.is_done).length;

  const addNote = useMutation({
    mutationFn: async ({ branch, rowIndex, fields }: { branch: string; rowIndex: number; fields: ProcureFields }) => {
      const { error } = await supabase.from("repair_notes").insert({
        branch,
        row_index: rowIndex,
        ...fields,
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-notes"] }),
  });

  const toggleDone = useMutation({
    mutationFn: async ({ id, isDone }: { id: string; isDone: boolean }) => {
      const { error } = await supabase
        .from("repair_notes")
        .update({ is_done: isDone, done_at: isDone ? new Date().toISOString() : null })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-notes"] }),
  });

  /** 주문한 날과 오는 날 (안 시킨 것으로 되돌리면 둘 다 null) */
  const setOrder = useMutation({
    mutationFn: async ({ id, orderedOn, expectedOn }: { id: string; orderedOn: string | null; expectedOn: string | null }) => {
      const { error } = await supabase.from("repair_notes").update({ ordered_on: orderedOn, expected_on: expectedOn } as never).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-notes"] }),
  });

  const deleteNote = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("repair_notes").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["repair-notes"] }),
  });

  return { allNotes, isLoading, getNotesForRow, pendingCount, addNote, toggleDone, setOrder, deleteNote };
}
