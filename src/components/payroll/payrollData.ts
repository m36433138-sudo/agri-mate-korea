import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { callRpc } from "@/lib/callRpc";
import { sendPush } from "@/lib/appPush";
import { useFlowRun } from "@/hooks/useFlow";
import type { MySlip, PayDoc, PayMonth, PayMonths, PaySettings, TransferRow } from "@/lib/payroll";
import type { OffDay, PersonInput, WorkDayRow, WorkReport, WorkRule, WorkSource, WorkSums } from "@/lib/workRules";

/** 급여 자료는 이 열쇠 아래에만 둔다 (기기에 저장하지 않는다) */
export const PAY_KEY = ["payroll"] as const;
export const WORK_KEY = ["work-month"] as const;

/** 급여 명단에 있는지 (관리자라고 저절로 되지 않는다). 메뉴를 보일지만 정하고, 실제로는 서버가 막는다 */
export function usePayrollAccess(userId: string | null | undefined, enabled = true) {
  return useQuery({ queryKey: [...PAY_KEY, "access", userId ?? null], enabled: !!userId && enabled, staleTime: 30 * 60_000,
    queryFn: async () => { try { return await callRpc<"view" | "edit" | "owner" | null>("payroll_access"); } catch { return null; } } });
}
export const usePayMonths = (enabled = true) => useQuery({ queryKey: [...PAY_KEY, "months"], enabled, staleTime: 30_000, queryFn: () => callRpc<PayMonths>("payroll_months") });
export const usePayMonth = (company: string | undefined, month: string | undefined) => useQuery({
  queryKey: [...PAY_KEY, "month", company, month], enabled: !!company && !!month, staleTime: 0, refetchOnMount: "always", queryFn: () => callRpc<PayMonth>("payroll_month", { p_company: company, p_month: month }),
});

export type PayItem = { code: string; name: string; side: string; how: "매달" | "자동" | "그때"; ordinary: boolean; min_wage: boolean; tax_free: string | null; unchecked: boolean; hint: string | null; active: boolean };
export type PayRate = { id: string; kind: string; company_id: string | null; starts_on: string; emp_rate: number | null; co_rate: number | null; base_min: number | null; base_max: number | null; fee_min: number | null; fee_max: number | null; amount: number | null; valid_to: string | null; status: "확정" | "예정" | "안 바뀜"; source_url: string | null; checked_on: string | null; note: string | null };
export type PayTerms = {
  id: string; company_id: string; starts_on: string; kind: string; job: string; base_pay: number; monthly_hours: number; overtime: boolean; fixed_ot_hours: number; fixed_ot_pay: number; old_hourly: number; items: { code: string; amount: number }[];
  dependents: number; children_8_20: number; children_u6: number; np_on: boolean; np_base: number | null; hi_on: boolean; hi_base: number | null; ei_on: boolean; wc_on: boolean; min_wage_note: string | null; note: string | null; used: boolean;
};
export type PayPerson = { id: string; name: string; branch: string | null; team: string | null; position: string | null; join: string | null; resigned: string | null; active: boolean; birth: boolean; has_account: boolean; company_id: string | null; skip: string | null; old_salary: number | null; old_hourly: number | null; bank: { bank: string; holder: string; masked: string } | null; terms: PayTerms[] };
export type PaySetup = { level: string; today: string; companies: { id: string; name: string; settings: PaySettings | null }[]; items: PayItem[]; rates: PayRate[]; people: PayPerson[] };
export const usePaySetup = () => useQuery({ queryKey: [...PAY_KEY, "setup"], staleTime: 60_000, queryFn: () => callRpc<PaySetup>("payroll_setup") });
export type ViewerList = { viewers: { user_id: string; name: string; level: "view" | "edit" | "owner"; added_by: string | null; added_at: string; me: boolean; staff: boolean }[]; staff: { user_id: string; name: string }[]; log: { at: string; who: string | null; action: string; employee: string | null; note: string | null }[] };

// 근태
export type WorkPerson = PersonInput & { id: string; name: string; team: string | null; has_account: boolean; skip: string | null; hash: string };
export type WorkMonthSource = {
  month: string; from: string; to: string; can: boolean; today: string; rules: WorkRule[]; closing: { status: "확정" | "다시 엶"; by: string | null; at: string; rev: number; locked: string | null } | null; uploads: Record<string, string>;
  unknown: { fp_name: string; branch: string; days: number }[]; off_days: OffDay[]; names: { id: string; name: string; active: boolean }[]; people: WorkPerson[]; saved: (WorkDayRow & { employee_id: string })[] | null; sums: (WorkSums & { employee_id: string; legacy_ot_min: number; over52_weeks: number })[] | null;
  log: { at: string; who: string | null; action: string; note: string | null }[];
};
export const useWorkMonth = (month: string) => useQuery({ queryKey: [...WORK_KEY, month], staleTime: 0, refetchOnMount: "always", queryFn: () => callRpc<WorkMonthSource>("work_month_source", { p_month: month }) });
export const useWorkMonths = () => useQuery({ queryKey: [...WORK_KEY, "list"], staleTime: 30_000, queryFn: () => callRpc<{ month: string; status: "확정" | "다시 엶"; from: string; to: string }[]>("work_month_list") });
export type MyWork = Omit<WorkSource, "until"> & { month: string; from: string; to: string; today: string; join: string | null; name: string; confirmed: boolean; skip: boolean; reports: WorkReport[]; days: WorkDayRow[]; sum: (WorkSums & { over52_weeks: number }) | null };
export const useMyWork = (month: string) => useQuery({ queryKey: ["my-pay", "work", month], staleTime: 0, queryFn: () => callRpc<MyWork | null>("my_work_month", { p_month: month }) });
export const useMyPayslips = () => useQuery({ queryKey: ["my-pay", "slips"], staleTime: 60_000, queryFn: () => callRpc<MySlip[]>("my_payslips") });
export const useMyPayslip = (id: string | null) => useQuery({ queryKey: ["my-pay", "slip", id], enabled: !!id, staleTime: 0, queryFn: () => callRpc<PayDoc>("my_payslip", { p_slip: id }) });

/** 급여·근태를 바꾼 뒤 관련 화면을 모두 새로 읽는다 */
export function useReloadPay() {
  const qc = useQueryClient();
  return () => { for (const k of [PAY_KEY, WORK_KEY, ["flow"], ["due-feed"], ["my-pay"], ["leave-requests"], ["fingerprint-fixes"]]) void qc.invalidateQueries({ queryKey: k as readonly unknown[] }); };
}
/** DB 함수 하나 부르기: 두 번 눌러도 한 번, 거절되면 그 글을 그대로 보여 준다 */
export function useCall<T = unknown>(name: string) {
  const reload = useReloadPay();
  return useMutation({ mutationFn: (args: Record<string, unknown>) => callRpc<T>(name, args), onSuccess: () => reload(), onError: (e) => { reload(); toast.error((e as Error).message); } });
}
export const fetchTransfer = (run: string) => callRpc<TransferRow[]>("payroll_transfer_list", { p_run: run });

/** 알림에는 금액·사유를 넣지 않는다 */
export async function pushTo(names: string[], title: string, body: string, url: string, tag: string) {
  if (!names.length) return;
  const r = await sendPush("general", { employee_names: names }, { title, body, url, tag });
  if (!r.ok) toast.warning("저장은 됐지만 휴대폰 알림은 못 보냈어요. 직접 말해 주세요.");
}

/** 옆 사람이 볼까 봐 금액을 가리는 단추 (이 기기에만 켜짐/꺼짐을 기억) */
const HIDE = "payroll.hide";
export function useHide(): [boolean, () => void] {
  const [hide, setHide] = useState(() => { try { return localStorage.getItem(HIDE) === "1"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem(HIDE, hide ? "1" : "0"); } catch { /* 못 적어도 동작 */ } }, [hide]);
  return [hide, () => setHide((v) => !v)];
}
/** 엑셀 한 파일 받기 */
export async function saveXlsx(file: string, sheets: Record<string, (string | number)[][]>) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = (rows[0] ?? []).map((_, i) => ({ wch: Math.min(28, Math.max(9, ...rows.map((r) => String(r[i] ?? "").length * 1.6))) }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  XLSX.writeFile(wb, file);
}

/** 처음 정해진 값을 그대로 둔다: 확정하고 나면 「다음 할 달」이 바뀌는데, 보던 달에서 저절로 넘어가면 안 된다 */
export function usePinned(key: string, value: string | undefined): string {
  const kept = useRef({ key, value });
  if (kept.current.key !== key || !kept.current.value) kept.current = { key, value };
  return kept.current.value ?? "";
}
/** 「순서대로 하기」에서 달 없이 왔으면 그 순서의 달과 회사 */
export function useBackRun(): { month?: string; company?: string | null } {
  const [params] = useSearchParams(), back = params.get("back"), { data } = useFlowRun(back && !params.get("month") ? back : undefined);
  return data && /^20\d{2}-\d{2}$/.test(data.subject) ? { month: data.subject, company: data.company } : {};
}
