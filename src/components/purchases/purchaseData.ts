import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/pagination";
import { shrinkPhoto } from "@/lib/partHolds";
import type { PurchaseRow, VendorInfo, VendorPaymentRow } from "@/lib/purchases";

export const db = supabase as any;
export const PHOTO_BUCKET = "part-photos";
export const RECEIPT_BUCKET = "receipts";
export const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
export const won = (n: number | null | undefined) => (n == null ? "-" : `${Math.round(Number(n)).toLocaleString("ko-KR")}원`);

const ITEM_SELECT = "purchase_items(id, line_no, item_kind, part_code, name, spec, quantity, unit_price, amount, machine_id, catalog_id, expense_category, machines(id, model_name, serial_number, status))";
const ROW_SELECT = `*, ${ITEM_SELECT}, part_receipts(status, branch, part_receipt_items(part_code, received_qty, status))`;

const num = <T extends Record<string, unknown>>(r: T, keys: (keyof T)[]) => {
  const o = { ...r } as Record<string, unknown>;
  for (const k of keys) if (o[k as string] != null) o[k as string] = Number(o[k as string]);
  return o as T;
};
const normPurchase = (r: PurchaseRow): PurchaseRow => ({
  ...num(r, ["total_amount", "supply_amount", "vat_amount", "statement_balance"]),
  photo_paths: r.photo_paths ?? [],
  purchase_items: (r.purchase_items ?? []).map((i) => num(i, ["quantity", "unit_price", "amount"])).sort((a, b) => a.line_no - b.line_no),
});

/** 매입 전부 (출금이 어느 외상을 갚았는지 계산하려면 다 있어야 한다. 한 해에 수백 건이라 그대로 읽는다) */
export function useAllPurchases(enabled = true) {
  return useQuery({
    queryKey: ["purchases"],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const rows = await fetchAllRows<PurchaseRow>((a, b) => db.from("purchases").select(ROW_SELECT)
        .order("purchase_date", { ascending: false }).order("created_at", { ascending: false }).range(a, b));
      return rows.map(normPurchase);
    },
  });
}

export function useVendorPayments(enabled = true) {
  return useQuery({
    queryKey: ["vendor-payments-all"],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const rows = await fetchAllRows<VendorPaymentRow>((a, b) => db.from("vendor_payments")
        .select("id, vendor_id, paid_date, amount, method, bank_account, notes, photo_paths, created_at")
        .order("paid_date", { ascending: false }).order("created_at", { ascending: false }).range(a, b));
      return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
    },
  });
}

export function useVendorsInfo(enabled = true) {
  return useQuery({
    queryKey: ["vendors-info"],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("vendors").select("id, name, business_number, phone, opening_balance, opening_date").order("name");
      if (error) throw new Error(error.message);
      return ((data ?? []) as VendorInfo[]).map((v) => ({ ...v, opening_balance: Number(v.opening_balance ?? 0) }));
    },
  });
}

export function invalidatePurchases(qc: QueryClient) {
  for (const k of ["purchases", "vendor-payments-all", "vendors-info", "vendor-balances", "vendor-payments", "vendor-receipts", "vendor-purchases",
    "expenses", "part-receipts", "machines", "attachment-units", "vendors-for-expenses"]) {
    qc.invalidateQueries({ queryKey: [k] });
  }
}

/** 사진 올리기 (part-photos/purchases/…) — 올린 경로를 돌려준다. 실패하면 이번에 올린 것은 지운다 */
export async function uploadPurchasePhotos(files: File[], folder: string): Promise<string[]> {
  const added: string[] = [];
  try {
    for (const f of files.slice(0, 12)) {
      const path = `purchases/${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
      const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, await shrinkPhoto(f), { contentType: "image/jpeg" });
      if (up.error) throw new Error(up.error.message);
      added.push(path);
    }
    return added;
  } catch (e) {
    if (added.length) await supabase.storage.from(PHOTO_BUCKET).remove(added);
    throw e;
  }
}

/** 사진 미리보기 주소 (한 시간) */
export function usePhotoUrls(paths: string[]) {
  return useQuery({
    queryKey: ["purchase-photo-urls", paths.join("|")],
    enabled: paths.length > 0,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
      return new Map((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path as string, d.signedUrl]));
    },
  });
}

export async function openReceiptFile(path: string) {
  const { data, error } = await supabase.storage.from(RECEIPT_BUCKET).createSignedUrl(path, 600);
  if (error || !data) throw new Error("명세서 원본을 열 수 없어요");
  window.open(data.signedUrl, "_blank", "noopener");
}
