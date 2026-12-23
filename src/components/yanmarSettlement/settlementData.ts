import { isYanmarHq } from "@/lib/partReceipts";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/components/purchases/purchaseData";
import { functionErrorMessage } from "@/lib/functionError";
import {
  candidateWindow, fitForAi, halves, normalizeSettlement,
  type AiSettlementRead, type CandidateMachine, type Settlement, type SettlementUnit,
} from "@/lib/yanmarSettlement";
import { isOtherMachine } from "@/lib/otherMachine";
import { inkBottom } from "@/lib/diagramThumb";

/** 얀마 월 판매정산서: 읽기·저장·기계 잇기 (세무·마감 권한만 RLS로 보인다) */

export const SETTLEMENT_BUCKET = "settlements";

type MachineRow = {
  id: string; model_name: string | null; serial_number: string | null; status: string | null; machine_type: string | null; manufacturer: string | null;
  entry_date: string | null; sale_date: string | null; purchase_price: number | string | null; customers: { name: string | null } | null;
};
type ItemRow = {
  id: string; machine_id: string; amount: number | string | null;
  purchases: { purchase_date: string; branch: string | null; payment_method: string | null; vendor_name: string | null; is_return: boolean | null } | null;
};

export function useSettlements(enabled = true) {
  return useQuery({
    queryKey: ["yanmar-settlements"],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<Settlement[]> => {
      const { data, error } = await db.from("yanmar_settlements").select("*, yanmar_settlement_lines(*)").order("settle_month", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((r: Record<string, unknown>) => normalizeSettlement(r));
    },
  });
}

export function useSettlementUnits(enabled = true) {
  return useQuery({
    queryKey: ["yanmar-settlement-units"],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<SettlementUnit[]> => {
      const { data, error } = await db.from("yanmar_settlement_units").select("id, line_id, machine_id, purchase_item_id, unit_supply, unit_total, price_set, item_set");
      if (error) throw error;
      return (data ?? []).map((u: SettlementUnit) => ({ ...u, unit_supply: Number(u.unit_supply), unit_total: Number(u.unit_total) }));
    },
  });
}

const MACHINE_SELECT = "id, model_name, serial_number, status, machine_type, manufacturer, entry_date, sale_date, purchase_price, customers(name)";

/** 정산 달 기계 후보 (입고일이 범위 안인 얀마·제조사 모름 기계) + 이미 이은 기계 + 그 기계를 만든 얀마 매입 */
export function useCandidateMachines(month: string | null, linkedIds: string[]) {
  return useQuery({
    queryKey: ["yanmar-settlement-candidates", month, [...linkedIds].sort().join(",")],
    enabled: !!month,
    staleTime: 30_000,
    queryFn: async (): Promise<CandidateMachine[]> => {
      const { from, to } = candidateWindow(month!);
      const [inWindow, linked] = await Promise.all([
        db.from("machines").select(MACHINE_SELECT).gte("entry_date", from).lte("entry_date", to)
          .or("manufacturer.is.null,manufacturer.ilike.*얀마*,manufacturer.ilike.*yanmar*").limit(1000),
        linkedIds.length ? db.from("machines").select(MACHINE_SELECT).in("id", linkedIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (inWindow.error) throw inWindow.error;
      if (linked.error) throw linked.error;
      const byId = new Map<string, MachineRow>();
      for (const m of [...(inWindow.data ?? []), ...(linked.data ?? [])] as MachineRow[]) byId.set(m.id, m);
      const machines = [...byId.values()].filter((m) => linkedIds.includes(m.id) || !isOtherMachine(m.machine_type));
      const ids = machines.map((m) => m.id);
      const items: ItemRow[] = [];
      for (let i = 0; i < ids.length; i += 150) {
        const { data, error } = await db.from("purchase_items")
          .select("id, machine_id, amount, purchases!inner(purchase_date, branch, payment_method, vendor_name, is_return)")
          .in("machine_id", ids.slice(i, i + 150));
        if (error) throw error;
        items.push(...(data ?? []));
      }
      const itemOf = new Map<string, ItemRow & { purchases: NonNullable<ItemRow["purchases"]> }>();
      for (const it of items) {
        const pu = it.purchases;
        if (!pu || pu.is_return || !isYanmarHq(pu.vendor_name)) continue;
        const prev = itemOf.get(it.machine_id);
        if (!prev || prev.purchases.purchase_date < pu.purchase_date) itemOf.set(it.machine_id, { ...it, purchases: pu });
      }
      return machines.map((m) => {
        const it = itemOf.get(m.id);
        return {
          id: m.id, model_name: m.model_name ?? "", serial_number: m.serial_number, status: m.status, machine_type: m.machine_type,
          manufacturer: m.manufacturer, entry_date: m.entry_date, sale_date: m.sale_date,
          purchase_price: m.purchase_price == null ? null : Number(m.purchase_price), customer_name: m.customers?.name ?? null,
          purchase: it ? { item_id: it.id, amount: Number(it.amount) || 0, purchase_date: it.purchases.purchase_date, branch: it.purchases.branch, payment: it.purchases.payment_method } : null,
        };
      });
    },
  });
}

/** 그 달(과 전달) 50시간 A/S 기록 수: 정산서 「50시간비용」과 맞춰 보려고 */
export function useFiftyHourCount(month: string | null) {
  return useQuery({
    queryKey: ["yanmar-settlement-50h", month],
    enabled: !!month,
    staleTime: 60_000,
    queryFn: async () => {
      const [y, m] = month!.split("-").map(Number);
      const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      const { data, error } = await db.from("machine_50h_services").select("done_on, ycms_done, skipped").gte("done_on", prev).lte("done_on", end);
      if (error) throw error;
      const rows = (data ?? []).filter((r: { skipped: boolean | null }) => !r.skipped);
      const inMonth = rows.filter((r: { done_on: string }) => r.done_on >= month!);
      const count = (list: { ycms_done: boolean | null }[]) => ({ done: list.length, ycms: list.filter((r) => r.ycms_done).length });
      return { month: count(inMonth), prev: count(rows.filter((r: { done_on: string }) => r.done_on < month!)) };
    },
  });
}

export function invalidateSettlements(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["yanmar-settlements"] });
  void qc.invalidateQueries({ queryKey: ["yanmar-settlement-units"] });
  void qc.invalidateQueries({ queryKey: ["yanmar-settlement-candidates"] });
  void qc.invalidateQueries({ queryKey: ["purchases"] });
  void qc.invalidateQueries({ queryKey: ["machines"] });
  void qc.invalidateQueries({ queryKey: ["stock-costs"] });
}

const rpcError = (error: { message?: string } | null, fallback: string) => new Error(error?.message || fallback);

export async function saveSettlement(payload: unknown): Promise<string> {
  const { data, error } = await db.rpc("save_yanmar_settlement", { p: payload });
  if (error) throw rpcError(error, "저장하지 못했어요");
  return data as string;
}

export async function deleteSettlement(id: string) {
  const { data, error } = await db.rpc("delete_yanmar_settlement", { p_id: id });
  if (error) throw rpcError(error, "지우지 못했어요");
  if (data) await supabase.storage.from(SETTLEMENT_BUCKET).remove([data as string]);
}

export async function applyLine(lineId: string, machineIds: string[], overwrite: boolean) {
  const { data, error } = await db.rpc("apply_yanmar_settlement_line", { p_line: lineId, p_machines: machineIds, p_overwrite: overwrite });
  if (error) throw rpcError(error, "잇지 못했어요");
  return data as { machines: number; machines_priced: number; machines_kept: number; items: number; unit_supply: number; unit_total: number };
}

export async function unlinkUnit(machineId: string) {
  const { data, error } = await db.rpc("unlink_yanmar_settlement_unit", { p_machine: machineId });
  if (error) throw rpcError(error, "연결을 풀지 못했어요");
  return data as { price_restored: boolean; item_restored: boolean };
}

export async function originalUrl(path: string) {
  const { data, error } = await supabase.storage.from(SETTLEMENT_BUCKET).createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}

// ---------------- 파일 → 그림 → AI ----------------

async function pdfFirstPage(file: File): Promise<HTMLCanvasElement> {
  const pdfjs = await import("pdfjs-dist");
  const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer(), verbosity: 0 }).promise;
  try {
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(4, 3100 / base.width);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return canvas;
  } finally {
    await pdf.destroy();
  }
}

async function imageCanvas(file: File): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(bmp, 0, 0);
  bmp.close();
  return canvas;
}

function cropJpeg(src: HTMLCanvasElement, x: number, width: number, height: number): string {
  const size = fitForAi(width, height);
  const c = document.createElement("canvas");
  c.width = size.w;
  c.height = size.h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, x, 0, width, height, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.9);
}

/** 원본 파일을 보관함에 올리고 경로를 돌려준다 */
async function uploadOriginal(file: File): Promise<string> {
  const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  const ext = pdf ? "pdf" : (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${new Date().getFullYear()}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from(SETTLEMENT_BUCKET).upload(path, file, { contentType: file.type || (pdf ? "application/pdf" : "image/jpeg") });
  if (up.error) throw new Error(`원본을 올리지 못했어요: ${up.error.message}`);
  return path;
}

/** 원본 없이 저장한 정산서에 PDF·사진만 붙인다. 숫자·줄은 다시 저장하지 않아 다른 사람이 고친 값을 덮지 않는다 */
export async function attachOriginal(s: Settlement, file: File): Promise<void> {
  if (!s.id) throw new Error("저장한 정산서에만 붙일 수 있어요");
  if (file.size > 20 * 1024 * 1024) throw new Error("20MB 이하 파일만 올릴 수 있어요");
  if (!/^(application\/pdf|image\/)/.test(file.type) && !/\.(pdf|jpe?g|png|webp|heic)$/i.test(file.name)) throw new Error("PDF나 사진만 붙일 수 있어요");
  const path = await uploadOriginal(file);
  const { error } = await db.rpc("attach_yanmar_settlement_file", { p_id: s.id, p_path: path });
  if (error) {
    await supabase.storage.from(SETTLEMENT_BUCKET).remove([path]).catch(() => undefined);
    throw rpcError(error, "원본을 붙이지 못했어요");
  }
}

/** 정산서 PDF·사진 → 원본은 보관함에, 그림 세 장(전체·왼쪽·오른쪽)은 AI로 → 줄별 숫자 */
export async function readSettlementFile(file: File): Promise<{ read: AiSettlementRead; path: string; degraded: boolean }> {
  if (file.size > 20 * 1024 * 1024) throw new Error("20MB 이하 파일만 올릴 수 있어요");
  const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  const canvas = pdf ? await pdfFirstPage(file) : await imageCanvas(file);
  // 쪽 아래 빈 여백은 잘라 낸다 (숫자가 그만큼 크게 간다)
  const bottom = inkBottom(canvas, 0, canvas.height);
  const height = bottom < 0 ? canvas.height : Math.min(canvas.height, bottom + 24);
  const images = halves(canvas.width).map((h) => cropJpeg(canvas, h.x, h.width, height));
  const path = await uploadOriginal(file);
  const { data, error } = await supabase.functions.invoke("read-yanmar-settlement", { body: { images } });
  if (error || data?.error) {
    await supabase.storage.from(SETTLEMENT_BUCKET).remove([path]);
    throw new Error(data?.error ?? (await functionErrorMessage(error, "정산서를 읽지 못했어요")));
  }
  return { read: data.read as AiSettlementRead, path, degraded: !!data.degraded };
}
