import { useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";
import { Note, Warn } from "@/components/accounting/AccParts";
import { GL_KEY, type GlListResult } from "@/components/books/booksData";
import { Button } from "@/components/ui/button";
import { callRpc } from "@/lib/callRpc";
import type { Chart } from "@/lib/chart";
import type { GlVoucher } from "@/lib/glAccounts";
import { buildJournal, SLIP_LABEL, TYPE_LABEL, type CrossCheck, type JVoucher, type SlipKind } from "@/lib/journalViews";
import type { PartnerList } from "@/lib/ledgerBooks";
import { cn } from "@/lib/utils";
import { Money, money, type BookPick } from "../frame";
import { useDrill, voucherAt } from "./parts";

/** 한 번에 읽는 전표 수. 이보다 많으면 기간을 줄이라고 알린다 (반쪽 장부를 다 센 것처럼 보이면 안 된다) */
export const JOURNAL_MAX = 20000;
const md = (d: string) => `${d.slice(5, 7)}.${d.slice(8, 10)}`;
export const ymd = (d: string) => `${d.slice(0, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}`;

/**
 * 기간의 전표를 줄까지 모두 읽어 날짜 순으로 세운다 (분개장·전표출력·일월계표·매입매출장이 같이 쓴다).
 * gl_list 는 「공통」(지점 없는 전표)만 고르는 조건이 없어서 그때는 모두 읽고 여기서 거른다.
 */
export function useJournal(pick: BookPick, chart: Chart | undefined, ready: boolean, range?: { from: string; to: string }) {
  const none = pick.branch === "none", from = range?.from ?? pick.from, to = range?.to ?? pick.to;
  const args = useMemo(() => ({ p: { from, to, ...(pick.company ? { company: pick.company } : {}), ...(pick.branch && !none ? { branch: pick.branch } : {}), limit: JOURNAL_MAX } }), [from, to, pick.company, pick.branch, none]);
  const query = useQuery({ queryKey: [...GL_KEY, "gl_list", args], enabled: ready, staleTime: 60_000, queryFn: () => callRpc<GlListResult>("gl_list", args), placeholderData: (o: GlListResult | undefined) => o });
  const raw = useMemo(() => { const rows = query.data?.rows; return rows && none ? rows.filter((r) => !r.branch) : rows; }, [query.data, none]);
  const list = useMemo(() => (chart && raw ? buildJournal(chart, raw) : undefined), [chart, raw]);
  const byId = useMemo(() => new Map((raw ?? []).map((r) => [r.id, r])), [raw]);
  return { ...query, list, raw: byId as Map<string, GlVoucher>, /** 다 읽지 못했다 */ cut: !!query.data && query.data.rows.length < query.data.n, hidden: query.data?.hidden ?? 0, noCompany: query.data?.no_company ?? 0, /** 금액을 몰라 줄이 없는 전표 */ empty: (raw ?? []).filter((r) => !r.lines.length).length };
}

/**
 * 거래처 이름 → 코드 (gl_partner_list, 0166). 같은 이름이 둘이면 어느 쪽인지 몰라 코드를 적지 않는다.
 * 아직 그 함수가 없는 서버나 코드를 붙이기 전에는 빈 표라 코드 칸이 비어 보인다.
 */
export function usePartnerCodes(enabled = true) {
  const { data } = useQuery({ queryKey: [...GL_KEY, "gl_partner_list", "codes"], enabled, staleTime: 5 * 60_000, retry: false, queryFn: () => callRpc<PartnerList>("gl_partner_list", { p: { limit: 5000 } }).catch(() => null) });
  return useMemo(() => {
    const m = new Map<string, number | null>();
    for (const r of data?.rows ?? []) m.set(r.name, m.has(r.name) ? null : r.code);
    const codeOf = (name: string | null | undefined) => (name ? m.get(name) ?? null : null);
    return { codeOf, text: (name: string | null | undefined) => { const c = codeOf(name); return c === null ? "" : String(c).padStart(5, "0"); }, has: m.size > 0 };
  }, [data]);
}

const SLIP_TONE: Record<SlipKind, string> = { in: "text-rose-600 dark:text-rose-400", out: "text-sky-700 dark:text-sky-300", transfer: "text-foreground" };
/** 구분 글: 입금은 붉게, 출금은 푸르게 (전표 용지 색과 같은 관례) */
export const SlipWord = ({ kind }: { kind: SlipKind }) => <span className={cn("font-medium", SLIP_TONE[kind])}>{SLIP_LABEL[kind]}</span>;

/** 읽은 전표에 대해 알릴 것: 다 못 읽음, 급여라 감춤, 사업자 모름, 금액을 몰라 빠진 전표 */
export function JournalNotes({ j, pick }: { j: ReturnType<typeof useJournal>; pick: BookPick }) {
  return <>
    {j.cut && <Warn>이 기간에는 전표가 {money(j.data!.n)}장이라 앞의 {money(JOURNAL_MAX)}장만 읽었어요. 합계가 다가 아니니 기간을 줄여 주세요.</Warn>}
    {j.hidden > 0 && <Note>적은 사람의 급여 합계라 감춘 전표가 {j.hidden}장 있어요. 그 전표는 통째로 빼고 셈했어요.</Note>}
    {j.noCompany > 0 && !!pick.company && pick.company !== "none" && <Note>이 기간에 어느 사업자 것인지 모르는 전표가 {j.noCompany}장 있어요. 사업자를 고르면 그 전표는 빠져요.</Note>}
    {j.empty > 0 && <Note>원가를 몰라 금액을 적지 못한 전표가 {j.empty}장 있어요. 줄이 없어서 장부에는 나오지 않아요. 세무·마감의 「전표」에서 볼 수 있어요.</Note>}
  </>;
}

/** 분개장 합 = 시산표 합 = 총계정원장 합 을 숫자로 */
export function CrossProof({ c, filtered }: { c: CrossCheck; filtered?: boolean }) {
  const rows = [c.journal, c.trial, ...(c.general ? [c.general] : [])];
  return (
    <div role="status" aria-label="장부끼리 합계 확인" className={cn("rounded-xl border px-3.5 py-2.5 text-sm", c.ok ? "border-emerald-500/30 bg-emerald-500/[0.07]" : "border-rose-500/40 bg-rose-500/10")}>
      <p className={cn("flex items-center gap-2 font-semibold", c.ok ? "text-emerald-800 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300")}>
        {c.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}{c.ok ? "분개장, 시산표, 총계정원장의 합계가 같아요" : "장부끼리 합계가 달라요"}
      </p>
      <dl className="mt-1.5 grid gap-x-6 gap-y-1 lg:grid-cols-3">{rows.map((p) => (
        <div key={p.label} className="flex flex-wrap items-baseline justify-between gap-x-3 tabular-nums"><dt className="text-muted-foreground">{p.label}</dt><dd className="text-right">차변 {money(p.dr, "0")} {p.dr === p.cr ? "=" : "≠"} 대변 {money(p.cr, "0")}</dd></div>
      ))}</dl>
      {c.asOpening > 0 && <p className="mt-1 text-xs text-muted-foreground [word-break:keep-all]">기초 잔액 기준일까지의 전표 {c.asOpening}장은 장부가 기초 잔액으로 치기 때문에 세 합계에서 모두 뺐어요.</p>}
      {filtered && <p className="mt-1 text-xs text-muted-foreground">이 확인은 거르지 않은 기간 전체로 해요.</p>}
      {!c.ok && <p className="mt-1.5 text-rose-800 [word-break:keep-all] dark:text-rose-200">{c.badAccounts.length ? `다른 계정: ${c.badAccounts.slice(0, 12).join(", ")}${c.badAccounts.length > 12 ? ` 밖에 ${c.badAccounts.length - 12}개` : ""}. ` : ""}있으면 안 되는 일이에요. 화면을 새로 고쳐도 같으면 숫자를 그대로 관리자에게 알려 주세요.</p>}
    </div>
  );
}
export const crossText = (c: CrossCheck) => [c.journal, c.trial, ...(c.general ? [c.general] : [])].map((p) => `${p.label}: 차변 ${money(p.dr, "0")} / 대변 ${money(p.cr, "0")}`).join(", ") + (c.ok ? " (세 장부가 같아요)" : " (달라요)");

/**
 * 아래 분개 칸: 장부에서 고른 줄의 전표를 화면 아래에 분개 모습 그대로 보인다.
 * 손으로 친 전표는 일반전표입력에서 고치고, 전산이 만든 전표는 원래 화면에서 고친다 (여기서는 고치지 않는다).
 */
export function VoucherBelow({ v, pick, onClose, children }: { v: JVoucher; pick: BookPick; onClose: () => void; children?: ReactNode }) {
  const { down } = useDrill();
  return (
    <section aria-label="고른 전표의 분개" className="rounded-xl border bg-card">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-2">
        <p className="min-w-0 flex-1 text-sm font-semibold"><span className="tabular-nums">{ymd(v.d)}</span> <span className="tabular-nums text-muted-foreground">{String(v.no).padStart(5, "0")}</span> <SlipWord kind={v.slip} />전표 <span className="font-normal text-muted-foreground">· {TYPE_LABEL[v.type]} · {v.source}{v.partner ? ` · ${v.partner}` : ""}</span></p>
        {children}
        {v.manual && v.origin_id ? <Button asChild size="sm" variant="outline" className="h-9 md:h-8 md:text-[13px]"><Link to={pick.link("entry", { v: v.origin_id })}>전표 고치기</Link></Button>
          : <Button type="button" size="sm" variant="outline" className="h-9 md:h-8 md:text-[13px]" onClick={() => down(voucherAt(v))}>원본 열기</Button>}
        <button type="button" aria-label="분개 칸 닫기" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" /></button>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-[13px]">
          <thead><tr className="border-b text-xs text-muted-foreground"><th className="w-12 px-2 py-1.5 text-left font-medium">구분</th><th className="px-2 py-1.5 text-left font-medium">계정과목</th><th className="px-2 py-1.5 text-left font-medium">거래처</th><th className="px-2 py-1.5 text-left font-medium">적요</th><th className="w-28 px-2 py-1.5 text-right font-medium">차변</th><th className="w-28 px-2 py-1.5 text-right font-medium">대변</th></tr></thead>
          <tbody>{v.lines.map((l) => (
            <tr key={l.i} className="border-b last:border-0">
              <td className="px-2 py-1.5">{l.side === "D" ? "차변" : "대변"}</td>
              <td className="px-2 py-1.5"><span className="tabular-nums text-muted-foreground">{l.code || "없음"}</span> {l.name}</td>
              <td className="px-2 py-1.5">{l.partner ?? ""}</td><td className="px-2 py-1.5 text-muted-foreground">{l.memo ?? ""}</td>
              <td className="px-2 py-1.5 text-right">{l.side === "D" && <Money v={l.amount} zero="0" />}</td><td className="px-2 py-1.5 text-right">{l.side === "C" && <Money v={l.amount} zero="0" />}</td>
            </tr>
          ))}</tbody>
          <tfoot><tr className="bg-primary/[0.06] font-semibold"><td className="px-2 py-1.5" colSpan={4}>합계{v.dr !== v.cr && <span className="ml-2 text-rose-600 dark:text-rose-400">차액 {money(Math.abs(v.dr - v.cr))}</span>}</td><td className="px-2 py-1.5 text-right tabular-nums">{money(v.dr, "0")}</td><td className="px-2 py-1.5 text-right tabular-nums">{money(v.cr, "0")}</td></tr></tfoot>
        </table>
      </div>
      <p className="px-3 py-2 text-xs text-muted-foreground [word-break:keep-all]">{v.manual ? "손으로 친 전표예요. 「전표 고치기」를 누르면 일반전표입력에서 고치거나 지울 수 있어요." : "전산이 기록에서 만든 전표라 여기서는 고치지 못해요. 「원본 열기」로 원래 화면에 가서 고치면 전표도 따라 바뀌어요."}</p>
    </section>
  );
}
export const mdText = md;
