import { supabase } from "@/integrations/supabase/client";
import type { SheetRow } from "@/types/operations";
import type { OpLogEntry } from "@/lib/operationLog";
import { readPrepItems } from "@/lib/boardPrep";

/** 작업현황판의 원본은 operation_rows. 구글시트는 백업으로만 따라 쓰고, 시트에서 앱으로 가져오지 않는다. */
export type Branch = "장흥" | "강진";
export const sheetNameOf = (b: Branch) => (b === "강진" ? "강진(입출수)" : "장흥(입출수)");

export function dbToSheetRow(r: any): SheetRow {
  return {
    status_label: r.status_label || "",
    손님성명: r.customer_name || "",
    기계: r.machine || "",
    품목: r.model || "",
    전화번호: r.phone || "",
    주소: r.address || "",
    위치: r.location || "",
    수리기사: r.technician || "",
    손님요구사항: r.requirements || "",
    제조번호: r.serial_number || "",
    입고일: r.entry_date || "",
    수리시작일: r.repair_start_date || "",
    수리완료일: r.repair_done_date || "",
    수리관료일: "",
    출고일: r.dispatch_date || "",
    연락여부: r.contacted || "",
    연락사항: r.contact_note || "",
    전체완료: r.is_completed ? "TRUE" : "",
    비고: r.notes || "",
    입력자: r.writer || "",
    _branch: r.branch,
    _rowIndex: r.row_index,
    _doneCol: "P",
    _id: r.id || undefined,
    _createdAt: r.created_at || undefined,
    _updatedAt: r.updated_at || undefined,
    _machineId: r.machine_id || undefined,
    _insuranceWork: !!r.insurance_work,
    _generalWork: r.general_work !== false,
    _insuranceRepairId: r.insurance_repair_id || undefined,
    _prepChecks: readPrepItems(r.prep_checks),
    _buyerId: r.buyer_customer_id || undefined,
    _buyerName: r.buyer?.name || undefined,
    _buyerPhone: r.buyer?.phone || undefined,
  };
}

/** 시트 백업 한 줄(A~R열)의 값: 진행사항 · 성함 · 기계 · 품목 · 전화 · 주소 · 위치 · 기사 · 요구사항 · (S/N 안 씀) · 날짜 4개 · 연락 · 견적 · (빈칸) · 비고 */
export function recordToSheetValues(r: {
  status_label?: string | null; customer_name?: string | null; machine?: string | null; model?: string | null; phone?: string | null;
  address?: string | null; location?: string | null; technician?: string | null; requirements?: string | null; entry_date?: string | null;
  repair_start_date?: string | null; repair_done_date?: string | null; dispatch_date?: string | null; contacted?: string | null;
  contact_note?: string | null; notes?: string | null;
}): string[] {
  const v = (x: string | null | undefined) => x ?? "";
  return [
    v(r.status_label), v(r.customer_name), v(r.machine), v(r.model), v(r.phone), v(r.address), v(r.location), v(r.technician),
    v(r.requirements), "", v(r.entry_date), v(r.repair_start_date), v(r.repair_done_date), v(r.dispatch_date), v(r.contacted),
    v(r.contact_note), "", v(r.notes),
  ];
}

/** 시트에 줄을 붙인 응답에서 행 번호 */
export function sheetRowIndexFrom(data: unknown): number | undefined {
  const r = (data as { result?: { updates?: { updatedRange?: string } } } | null | undefined)?.result?.updates?.updatedRange;
  const m = r?.match(/!(?:[A-Z]+)(\d+):/);
  return m ? Number(m[1]) : undefined;
}

/** 시트에 없는 앱 전용 행 번호(음수). 시트 백업이 실패해도 저장되게 함. */
export const localRowIndex = () => -Math.floor(Date.now() % 2_000_000_000);

export async function fetchBranchRows(branch: Branch): Promise<SheetRow[]> {
  const all: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await (supabase as any)
      .from("operation_rows").select("*, buyer:customers!operation_rows_buyer_customer_id_fkey(name, phone)")
      .eq("branch", branch).eq("source_tab", "active")
      .order("row_index").range(from, from + 999);
    if (error) throw new Error(error.message);
    all.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return all.filter((r) => r.customer_name).map(dbToSheetRow);
}

/** 시트 백업 쓰기 — 실패해도 앱 저장은 유지. 성공 여부 반환. */
export async function mirrorToSheet(body: Record<string, unknown>): Promise<{ ok: boolean; data?: any }> {
  try {
    const { data, error } = await supabase.functions.invoke("google-sheets", { body });
    if (error || data?.error) return { ok: false };
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

/**
 * 지운 작업 되살리기: 시트 백업에 줄을 새로 붙여 행 번호를 받고(안 되면 앱 전용 번호), 삭제 기록의 값으로 같은 작업을 다시 넣는다.
 * DB가 거절하면 방금 붙인 시트 줄은 다시 비운다.
 */
export async function restoreDeletedRow(e: Pick<OpLogEntry, "id" | "changed">): Promise<void> {
  const snap = (e.changed ?? {}) as Record<string, string | null>;
  const branch: Branch = snap.branch === "강진" ? "강진" : "장흥";
  const sheetName = sheetNameOf(branch);
  const add = await mirrorToSheet({ action: "addRow", sheetName, values: recordToSheetValues(snap) });
  const idx = (add.ok ? sheetRowIndexFrom(add.data) : undefined) ?? localRowIndex();
  const rpc = supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
  const { error } = await rpc.call(supabase, "restore_operation_row", { p_log_id: e.id, p_row_index: idx });
  if (error) {
    if (add.ok && idx > 0) await mirrorToSheet({ action: "clearRow", sheetName, rowIndex: idx });
    throw new Error(error.message);
  }
}

export async function updateOperationRow(branch: Branch, rowIndex: number, patch: Record<string, unknown>) {
  const { error } = await (supabase as any).from("operation_rows").update(patch)
    .eq("branch", branch).eq("source_tab", "active").eq("row_index", rowIndex);
  if (error) throw new Error(error.message);
}
