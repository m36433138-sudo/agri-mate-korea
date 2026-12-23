import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { needsPartSearch, type PartHit } from "@/lib/diagramSearch";
import { jdVariants } from "@/lib/partSearch";
import { photoKey, type Box, type PartPhotoRow, type PhotoMark } from "@/lib/photoMatch";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 자동으로 만든 타입에 이 표가 없다
const db = supabase as any;
const KEY = "photo-marks";
const NONE: PhotoMark[] = [];
const NO_ROWS: PartPhotoRow[] = [];
const SIZES = ["w", "h", "sheet_x", "sheet_y", "sheet_w", "sheet_h"] as const;
/** 숫자 칸이 글자로 오더라도 숫자로 */
const read = <T extends PhotoMark>(m: T): T => {
  const out = { ...m, x: Number(m.x), y: Number(m.y) };
  for (const k of SIZES) out[k] = m[k] == null ? null : Number(m[k]);
  return out;
};

/** 사진 한 장에 찍힌 부품 (찍은 순서) */
export function usePhotoMarks(photoId: string | null) {
  const { data = NONE, isLoading, isError } = useQuery<PhotoMark[]>({
    queryKey: [KEY, "of", photoId],
    enabled: !!photoId,
    queryFn: async () => {
      const { data, error } = await db.from("photo_part_marks").select("*").eq("photo_id", photoId).order("created_at").order("id");
      if (error) throw error;
      return (data as PhotoMark[]).map(read);
    },
  });
  return { marks: data, isLoading, isError };
}

export type MarkCounts = { parts: number; sure: number; photos: Record<string, [number, number]> };
/** 사진마다 찍힌 점 수와 지금까지 쌓은 부품 가짓수 */
export function usePhotoMarkCounts(enabled: boolean) {
  return useQuery<MarkCounts>({
    queryKey: [KEY, "counts"], enabled, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("photo_mark_counts");
      if (error) throw error;
      return data as MarkCounts;
    },
  }).data;
}

/** 이 도면이 든 책의 부품 가짓수와 사진이 이어진 가짓수 */
export function useMatchProgress(diagramId: string | null, bookKey: string) {
  return useQuery<{ total: number; matched: number; sure: number }>({
    queryKey: [KEY, "progress", bookKey], enabled: !!diagramId, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("photo_match_progress", { p_diagram: diagramId });
      if (error) throw error;
      return data;
    },
  }).data;
}

/** 이 부품번호들 중 실물 사진이 이미 있는 것 (true = 확인한 사진이 있음) */
export function useMatchedCodes(codes: string[]) {
  const list = [...new Set(codes)].sort();
  return useQuery<Map<string, boolean>>({
    queryKey: [KEY, "codes", list], enabled: list.length > 0, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("photo_part_marks").select("part_code, status").in("part_code", list.map((c) => c.toUpperCase()));
      if (error) throw error;
      const out = new Map<string, boolean>();
      for (const m of data as Pick<PhotoMark, "part_code" | "status">[]) out.set(m.part_code, out.get(m.part_code) || m.status === "확인함");
      return out;
    },
  }).data;
}

/** 이 부품번호들에 맞춰 둔 실물 사진. 도면에서 부품을 열면 도면이 이미 받아 둔 것을 바로 보여 준다 */
export function usePartPhotos(codes: string[], enabled = true) {
  const qc = useQueryClient();
  const asked = codes.join("|");
  const list = useMemo(() => [...new Set(codes.filter((c) => c.trim()).flatMap(jdVariants))].sort(), [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data = NO_ROWS } = useQuery<PartPhotoRow[]>({
    queryKey: [KEY, "part-photos", list], enabled: enabled && list.length > 0, staleTime: 60_000,
    placeholderData: () => {
      const want = new Set(list.map(photoKey));
      for (const [key, rows] of qc.getQueriesData<PartPhotoRow[]>({ queryKey: [KEY, "part-photos"] })) {
        const had = key[2] as string[];
        if (rows && list.every((c) => had.includes(c))) return rows.filter((m) => want.has(photoKey(m.part_code)));
      }
      return undefined;
    },
    queryFn: async () => {
      const { data, error } = await db.from("photo_part_marks")
        .select("*, photo:diagrams!photo_part_marks_photo_id_fkey(id, title, model_name, image_path)")
        .in("part_code", list).order("status", { ascending: false }).order("created_at", { ascending: false }).limit(600);
      if (error) throw error;
      return (data as PartPhotoRow[]).map(read);
    },
  });
  return data;
}

export type MarkInput = Pick<PhotoMark, "photo_id" | "x" | "y" | "part_code" | "part_name" | "diagram_id" | "callout_no" | "status" | "note" | (typeof SIZES)[number]>;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** 사진의 네모 → 저장하는 값 (한가운데 + 크기) */
export const photoArea = (b: Box) => ({ x: r3(b.x + b.w / 2), y: r3(b.y + b.h / 2), w: r3(b.w), h: r3(b.h) });
/** 도면의 네모 → 저장하는 값 */
export const sheetArea = (b: Box | null) => (b ? { sheet_x: r3(b.x), sheet_y: r3(b.y), sheet_w: r3(b.w), sheet_h: r3(b.h) } : { sheet_x: null, sheet_y: null, sheet_w: null, sheet_h: null });

export function usePhotoMarkEdits() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: [KEY] });
  const add = useMutation({
    mutationFn: async (m: MarkInput) => {
      const { data, error } = await db.from("photo_part_marks").insert(m).select("id").single();
      if (error) throw error;
      return data.id as string;
    },
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: async ({ id, ...patch }: Partial<MarkInput> & { id: string }) => {
      const { data, error } = await db.from("photo_part_marks").update(patch).eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("이미 지워졌거나 고칠 권한이 없어요.");
    },
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await db.from("photo_part_marks").delete().eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("이미 지워졌거나 지울 권한이 없어요.");
    },
    onSuccess: refresh,
  });
  return { add, update, remove };
}

const NO_HITS = new Map<string, PartHit>();
/** 고른 책(그 책의 기종 이름들) 안에서 부품 이름·번호로 도면 찾기 */
export function useBookPartSearch(models: string[], term: string) {
  const q = term.trim();
  const [asked, setAsked] = useState("");
  useEffect(() => { const t = setTimeout(() => setAsked(q), 250); return () => clearTimeout(t); }, [q]);
  const active = needsPartSearch(q) && models.length > 0;
  const { data, isPending } = useQuery<{ id: string; n: number; codes: string[] }[]>({
    queryKey: ["book-part-search", models, asked], enabled: active && asked === q, staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("search_book_parts", { p_models: models, p_term: asked });
      if (error) throw error;
      return data;
    },
  });
  const now = active && asked === q;
  const hits = useMemo(() => (now && data ? new Map(data.map((h) => [h.id, { codes: h.codes, count: h.n }])) : NO_HITS), [now, data]);
  return { hits, pending: active && (!now || isPending) };
}
