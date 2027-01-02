import { supabase } from "@/integrations/supabase/client";
import { SheetRow } from "@/types/operations";
import type { OpLogEntry } from "@/lib/operationLog";
import { readPrepItems } from "@/lib/boardPrep";

/** 작업현황판의 작업은 operation_rows에만 있다. 구글 시트 읽기·백업은 2027-01-02에 끊었다. */
export type Branch = "장흥" | "강진";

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
    _promisedOn: r.promised_on || undefined,
    _planOn: r.plan_on || undefined,
    _diagnosis: r.diagnosis || undefined,
    _quoteAmount: Number(r.quote_amount) || undefined,
    _consent: r.quote_consent || undefined,
    _consentHow: r.quote_consent_how || undefined,
    _consentAt: r.quote_consent_at || undefined,
    _consentBy: r.quote_consent_by || undefined,
    _toldWhat: r.told_what || undefined,
    _toldAt: r.told_at || undefined,
    _toldBy: r.told_by || undefined,
    _hours: Number(r.machine_hours) || undefined,
    _workKind: r.work_kind || undefined,
    _waitingFor: r.waiting_for || undefined,
  };
}

/** 새 줄의 번호. 옛 시트 줄 번호(양수)와 겹치지 않게 음수로 준다. */
export const localRowIndex = () => -Math.floor(Date.now() % 2_000_000_000);

export async function fetchBranchRows(branch: Branch): Promise<SheetRow[]> {
  const all: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await (supabase as any)
      .from("operation_rows").select("*, buyer:customers!operation_rows_buyer_customer_id_fkey(name, phone)")
      .eq("branch", branch).eq("source_tab", "active")
      .order("created_at").order("row_index").range(from, from + 999);
    if (error) throw new Error(error.message);
    all.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return all.filter((r) => r.customer_name).map(dbToSheetRow);
}

/** 지운 작업 되살리기: 삭제 기록의 값으로 같은 작업을 다시 넣는다. */
export async function restoreDeletedRow(e: Pick<OpLogEntry, "id">): Promise<void> {
  const rpc = supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
  const { error } = await rpc.call(supabase, "restore_operation_row", { p_log_id: e.id, p_row_index: localRowIndex() });
  if (error) throw new Error(error.message);
}

export async function updateOperationRow(branch: Branch, rowIndex: number, patch: Record<string, unknown>) {
  const { error } = await (supabase as any).from("operation_rows").update(patch)
    .eq("branch", branch).eq("source_tab", "active").eq("row_index", rowIndex);
  if (error) throw new Error(error.message);
}
