import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { db } from "@/components/partReceipts/receiptData";

export type Favorite = { customer_id: string; note: string | null; created_at: string };

/** 나만의 고객: 내가 중점 관리하는 고객 (계정마다 따로) */
export function useFavorites() {
  return useQuery({
    queryKey: ["customer-favorites"],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("customer_favorites").select("customer_id, note, created_at").order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as Favorite[];
    },
  });
}

export function useToggleFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ customerId, on }: { customerId: string; on: boolean }) => {
      const { error } = on
        ? await db.from("customer_favorites").insert({ customer_id: customerId })
        : await db.from("customer_favorites").delete().eq("customer_id", customerId);
      if (error && !error.message.includes("duplicate")) throw new Error(error.message);
    },
    onMutate: async ({ customerId, on }) => {
      await qc.cancelQueries({ queryKey: ["customer-favorites"] });
      const prev = qc.getQueryData<Favorite[]>(["customer-favorites"]);
      qc.setQueryData<Favorite[]>(["customer-favorites"], (old = []) =>
        on ? [{ customer_id: customerId, note: null, created_at: new Date().toISOString() }, ...old] : old.filter((f) => f.customer_id !== customerId));
      return { prev };
    },
    onError: (_e, _v, ctx) => { if (ctx?.prev) qc.setQueryData(["customer-favorites"], ctx.prev); },
    onSettled: () => qc.invalidateQueries({ queryKey: ["customer-favorites"] }),
  });
}

export function useSaveFavoriteNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ customerId, note }: { customerId: string; note: string }) => {
      const { error } = await db.from("customer_favorites").update({ note: note.trim() || null }).eq("customer_id", customerId);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customer-favorites"] }),
  });
}
