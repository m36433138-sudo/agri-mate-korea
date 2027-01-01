import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Note, Warn } from "@/components/accounting/AccParts";
import { VAT_KEY, keyRange, useVatDetail, useVatReady } from "@/components/vat/vatData";
import { supabase } from "@/integrations/supabase/client";
import { todayKst } from "@/lib/kstDate";
import { fetchAllRows } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import { FORM_BASIS, FORM_WARN, type BoxState, type InvRow } from "@/lib/vatForm";
import { vatKeys, vatLabel } from "@/lib/vatPrep";
import { money, type BookPick } from "../frame";

/** 부가세 서식 화면들이 같이 쓰는 것: 신고 기간 고르기, 자료 읽기, 「확인 필요」 표시 */
const KEPT = "vat.pick";
const kept = (): string | undefined => { try { return JSON.parse(sessionStorage.getItem(KEPT) ?? "{}").key; } catch { return undefined; } };
/**
 * 신고 기간(2026h2 · 2026q4). 주소의 ?vk= 에 적고, 없으면 세무·마감 「부가세 준비」에서 보던 기간, 그것도 없으면 가장 가까운 신고 기간.
 * 부가세 준비와 같은 곳(vat.pick)에 기억해 두 화면이 같은 기간을 본다
 */
export function useVatKey() {
  const [params, setParams] = useSearchParams();
  const keys = vatKeys(todayKst(), true), asked = params.get("vk") ?? kept();
  const key = asked && keys.includes(asked) ? asked : keys[0], [from, to] = keyRange(key);
  const set = useCallback((k: string) => {
    try { sessionStorage.setItem(KEPT, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(KEPT) ?? "{}"), key: k })); } catch { /* 저장이 막혀도 그대로 */ }
    setParams((p) => { const n = new URLSearchParams(p); n.set("vk", k); n.delete("box"); return n; }, { replace: true });
  }, [setParams]);
  return { key, keys, from, to, label: vatLabel(key), text: `${vatLabel(key)} (${from} ~ ${to})`, set };
}
export type VatKey = ReturnType<typeof useVatKey>;
/** 조회 조건 줄에 놓는 신고 기간 칸 */
export function VatKeyPick({ vk }: { vk: VatKey }) {
  return (
    <Select value={vk.key} onValueChange={vk.set}>
      <SelectTrigger aria-label="신고 기간" className="h-11 min-w-0 gap-1 rounded-xl bg-card px-3 text-left text-base md:h-9 md:w-44 md:rounded-[8px] md:px-2.5 md:text-[13px] [&>span]:truncate"><SelectValue /></SelectTrigger>
      <SelectContent>{vk.keys.map((k) => <SelectItem key={k} value={k} className="min-h-10 md:min-h-8 md:text-[13px]">{vatLabel(k)}</SelectItem>)}</SelectContent>
    </Select>
  );
}
/** 고른 사업자 하나. 「모든 사업자」나 「모르는 것」이면 null: 신고서는 사업자마다 따로 낸다 */
export const companyOf = (pick: BookPick) => (pick.company && pick.company !== "none" && pick.companies.some((c) => c.id === pick.company) ? pick.company : null);
/** 부가세 준비와 같은 숫자(vat_ready)와 줄(vat_detail) */
export function useVatForm(pick: BookPick, vk: VatKey) {
  const company = companyOf(pick), ready = useVatReady(company, vk.key), detail = useVatDetail(company, vk.key);
  return { company, ready, detail, error: (ready.error ?? detail.error) as Error | null, loading: !!company && (ready.isLoading || detail.isLoading), fetching: ready.isFetching || detail.isFetching, again: () => { void ready.refetch(); void detail.refetch(); } };
}
/** 홈택스에서 올린 계산서 (세금계산서합계표). 1,000줄 제한에 안 걸리게 나눠 읽는다 */
export const useInvoices = (company: string | null, from: string, to: string) => useQuery({
  queryKey: [...VAT_KEY, "invoices", company, from, to], enabled: !!company, staleTime: 30_000,
  queryFn: () => fetchAllRows<InvRow>((a, b) => supabase.from("tax_invoices" as never).select("id, direction, tax_type, write_date, counterparty_name, counterparty_biz_no, counterparty_id_type, supply_amount, vat_amount, nts_confirm_num").eq("company_id", company!).gte("write_date", from).lte("write_date", to).order("write_date").order("id").range(a, b) as never),
});

export const STATE_TEXT: Record<BoxState, string> = { ok: "", sum: "", rough: "확인 필요", ask: "확인 필요", none: "전산에 없음" };
/** 모르는 칸의 표시: 0 이 아니라 말로 */
export function StateTag({ state, className }: { state: BoxState; className?: string }) {
  const t = STATE_TEXT[state];
  return t ? <span className={cn("whitespace-nowrap rounded px-1 py-px text-[11px] font-medium", state === "none" ? "bg-muted text-muted-foreground" : "bg-amber-500/15 text-amber-700 dark:text-amber-300", className)}>{t}</span> : null;
}
/** 금액 칸: 값이 있으면 금액(짐작이 섞였으면 표시와 함께), 모르면 말 */
export function Cell({ v, state }: { v: number | null | undefined; state: BoxState }) {
  if (v === undefined) return null;
  if (v === null) return <StateTag state={state === "ok" || state === "sum" ? "ask" : state} />;
  return <span className="whitespace-nowrap tabular-nums">{money(v, "0")}</span>;
}
/** 인쇄·엑셀에 찍는 값: 모르는 칸은 0 이 아니라 글 */
export const cellValue = (v: number | null | undefined, state: BoxState): number | string => (v === undefined ? "" : v === null ? STATE_TEXT[state === "ok" || state === "sum" ? "ask" : state] : v);
export const bizNo = (v: string | null) => { const d = (v ?? "").replace(/\D/g, ""); return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : ""; };

/** 모든 부가세 서식 위에: 예상이라는 것과 서식의 출처 */
export function FormHead({ children }: { children?: ReactNode }) {
  return <div className="space-y-1.5"><Warn>{FORM_WARN}</Warn>{children}<Note>칸 번호와 이름은 {FORM_BASIS}과 그 부속 서식을 따랐어요. 서식이 바뀌면 번호가 달라질 수 있어요.</Note></div>;
}
export function NeedCompany() {
  return <p className="rounded-2xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground">위에서 사업자를 하나 골라 주세요. 부가세는 사업자마다 따로 신고해요.</p>;
}
/** 세무·마감의 고치는 화면으로 가는 작은 링크 */
export function Go({ to, children }: { to: string; children: ReactNode }) {
  return <Link to={to} className="inline-flex items-center gap-0.5 whitespace-nowrap font-medium text-primary underline-offset-2 hover:underline">{children}<ArrowUpRight className="h-3.5 w-3.5" /></Link>;
}
/** 서식 옆에 거래 칸을 나란히 놓을 만큼 넓은지 (왼쪽 메뉴와 가이드 칸을 빼고도 두 칸이 들어가는 너비) */
export function useRoomy(px = 1800) {
  const [ok, setOk] = useState(() => typeof window !== "undefined" && window.innerWidth >= px);
  useEffect(() => { const m = window.matchMedia(`(min-width: ${px}px)`), on = () => setOk(m.matches); on(); m.addEventListener("change", on); return () => m.removeEventListener("change", on); }, [px]);
  return ok;
}
