import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { booksWith, noteCodes, type ServiceNote } from "@/lib/serviceNotes";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 자동으로 만든 타입에 이 표가 없다
const db = supabase as any;
const KEY = "service-notes";
const COLUMNS = "id, book, page_label, page_no, kind, title, body, places, models, also, part_codes, sort, updated_by_name";
const NONE: ServiceNote[] = [];
/** 배열 칸 찾기 값: {"a","b"} */
const pgArray = (list: string[]) => `{${list.map((x) => `"${x.replace(/["\\,{}]/g, "")}"`).join(",")}}`;
const chunk = <T,>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/** 이 자리나 이 부품번호에 붙은 정비 자료 (어느 것을 보여 줄지는 notesFor가 고른다) */
export function useServiceNotes(places: readonly string[], codes: readonly string[], enabled = true) {
  const at = [...new Set(places)].sort(), parts = noteCodes(codes).sort();
  const { data = NONE, isLoading } = useQuery<ServiceNote[]>({
    queryKey: [KEY, at, parts], enabled: enabled && at.length + parts.length > 0, staleTime: 30 * 60_000,
    queryFn: async ({ signal }) => {
      // 번호가 많은 도면은 주소가 길어지지 않게 나눠 묻는다
      const asks = [...(at.length ? [["places", at] as const] : []), ...chunk(parts, 60).map((c) => ["part_codes", c] as const)];
      const rows = await Promise.all(asks.map(async ([col, list]) => {
        const { data, error } = await db.from("service_notes").select(COLUMNS).is("hidden_at", null).filter(col, "ov", pgArray(list)).order("sort").abortSignal(signal);
        if (error) throw error;
        return data as ServiceNote[];
      }));
      return [...new Map(rows.flat().map((n) => [n.id, n])).values()];
    },
  });
  return { notes: data, isLoading };
}

/** 책 한 권(딸린 사용설명서까지)에서 옮긴 정비 자료 전부 (「배선·정비」 탭) */
export function useBookNotes(book: string | null) {
  const { data = NONE, isLoading, isError } = useQuery<ServiceNote[]>({
    queryKey: [KEY, "book", book], enabled: !!book, staleTime: 30 * 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await db.from("service_notes").select(COLUMNS).is("hidden_at", null).in("book", booksWith(book!)).order("sort").order("id").limit(1000).abortSignal(signal);
      if (error) throw error;
      return data as ServiceNote[];
    },
  });
  return { notes: data, isLoading, isError };
}

/** 잘못 옮긴 것을 고치거나 화면에서 뺀다 (도면 관리 권한) */
export function useFixNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...set }: { id: string; title?: string; body?: string; hidden_at?: string | null }) => {
      const { data, error } = await db.from("service_notes").update(set).eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("고칠 권한이 없어요.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

export type PartError = { id: string; code: string; series: string; part: string | null; symptom: string | null };
/** 이 부품이 원인인 에러코드들 */
export function usePartErrorCodes(code: string | null, enabled = true) {
  const parts = noteCodes([code]);
  return useQuery<PartError[]>({
    queryKey: ["error-code-catalog", "of-part", parts], enabled: enabled && parts.length > 0, staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("error_code_catalog").select("id, code, series, part, symptom").filter("part_codes", "ov", pgArray(parts)).order("sort_order").limit(60);
      if (error) throw error;
      return data;
    },
  }).data;
}
