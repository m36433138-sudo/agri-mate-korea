import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { UsedRow } from "@/lib/usedMachines";
import { fetchAllRows } from "@/lib/pagination";

export const db = supabase as any;
const BUCKET = "machine-photos";

const SELECT = "*, machines(id, model_name, manufacturer, classification, serial_number, status, entry_date, purchase_price, sale_price, sale_date, notes, customers(name))";

/** 중고 매물 전부 (1000줄씩 나눠 읽는다) */
export function useUsedListings() {
  return useQuery({
    queryKey: ["used-listings"],
    staleTime: 30_000,
    queryFn: async () => {
      // Data API 한 번에 1000줄까지라 나눠서 다 읽는다 (판매완료가 쌓여도 빠지지 않게)
      const data = await fetchAllRows<UsedRow>((a, b) => db.from("used_listings").select(SELECT).order("updated_at", { ascending: false }).order("id").range(a, b));
      return data.map((r) => ({ ...r, asking_price: r.asking_price == null ? null : Number(r.asking_price), min_price: r.min_price == null ? null : Number(r.min_price), highlights: r.highlights ?? [], photo_ids: r.photo_ids ?? [] }));
    },
  });
}

/** 한 기계의 매물 (기계 상세 카드용) */
export function useUsedListingFor(machineId: string | undefined) {
  return useQuery({
    queryKey: ["used-listing", machineId],
    enabled: !!machineId,
    queryFn: async () => {
      const { data } = await db.from("used_listings")
        .select("id, status, publish_market, asking_price, public_id, prev_owner_customer_id, prev_owner_name, prev_owner_phone, fuel_card_status").eq("machine_id", machineId).maybeSingle();
      return data as Pick<UsedRow, "id" | "status" | "publish_market" | "asking_price" | "public_id" | "prev_owner_customer_id" | "prev_owner_name" | "prev_owner_phone" | "fuel_card_status"> | null;
    },
  });
}

export function invalidateUsed(qc: QueryClient) {
  for (const k of ["used-listings", "used-listing", "used-covers", "machines", "machine"]) qc.invalidateQueries({ queryKey: [k] });
}

export type MachinePhoto = { id: string; machine_id: string; file_path: string; file_name: string; created_at: string; url?: string };

/** 기계 사진 (MachinePhotoManager와 같은 캐시: 같은 키·같은 모양) */
export function useMachinePhotos(machineId: string | undefined) {
  return useQuery({
    queryKey: ["machine-photos", machineId],
    enabled: !!machineId,
    staleTime: 1000 * 60 * 10,
    queryFn: async () => {
      const { data, error } = await db.from("machine_photos").select("*").eq("machine_id", machineId).order("created_at", { ascending: false });
      if (error) throw error;
      return Promise.all(((data || []) as MachinePhoto[]).map(async (photo) => {
        const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(photo.file_path, 60 * 60);
        return { ...photo, url: signed?.signedUrl };
      }));
    },
  });
}

/** 목록 카드 대표 사진: 고른 첫 사진, 없으면 그 기계의 가장 최근 사진 — 한 번에 서명 */
export function useCoverUrls(rows: UsedRow[]) {
  const ids = rows.map((r) => r.machine_id).sort().join(",");
  return useQuery({
    queryKey: ["used-covers", ids, rows.map((r) => r.photo_ids[0] ?? "").join(",")],
    enabled: rows.length > 0,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const machineIds = rows.map((r) => r.machine_id);
      const { data } = await db.from("machine_photos").select("id, machine_id, file_path, created_at").in("machine_id", machineIds).order("created_at", { ascending: false });
      const photos = (data ?? []) as { id: string; machine_id: string; file_path: string }[];
      const pick = new Map<string, string>();
      for (const r of rows) {
        const chosen = r.photo_ids[0] ? photos.find((p) => p.id === r.photo_ids[0]) : undefined;
        const any = chosen ?? photos.find((p) => p.machine_id === r.machine_id);
        if (any) pick.set(r.machine_id, any.file_path);
      }
      const paths = [...new Set(pick.values())];
      if (!paths.length) return new Map<string, string>();
      const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
      const urlOf = new Map((signed ?? []).filter((s) => s.signedUrl).map((s) => [s.path as string, s.signedUrl]));
      return new Map([...pick.entries()].flatMap(([mid, path]) => (urlOf.get(path) ? [[mid, urlOf.get(path)!] as [string, string]] : [])));
    },
  });
}

/** 판매자 기본값: 대표 사업자 이름·전화 */
export function useDefaultSeller() {
  return useQuery({
    queryKey: ["default-seller"],
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const { data } = await db.from("companies").select("company_name, phone").order("is_default", { ascending: false }).order("sort_order").limit(1).maybeSingle();
      return { name: (data?.company_name as string | undefined) ?? "광문농기", phone: (data?.phone as string | undefined) ?? "" };
    },
  });
}

export const MARKET_FEED_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/market-feed`;
export const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
export const won = (n: number | null | undefined) => (n == null ? "-" : `${Math.round(Number(n)).toLocaleString("ko-KR")}원`);
/** 「2,300만원」 처럼 짧게 */
export const manwon = (n: number | null | undefined) => {
  if (n == null || !n) return "가격 미정";
  const m = n / 10000;
  return m >= 1 ? `${Number.isInteger(m) ? m.toLocaleString("ko-KR") : m.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}만원` : won(n);
};
