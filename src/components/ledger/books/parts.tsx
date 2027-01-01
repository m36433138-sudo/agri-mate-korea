import { useCallback, useMemo, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ChevronLeft } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Note, Warn } from "@/components/accounting/AccParts";
import { VoucherDialog } from "@/components/books/VoucherBoard";
import { GL_KEY, type GlListResult } from "@/components/books/booksData";
import { callRpc } from "@/lib/callRpc";
import type { OpeningState } from "@/lib/bookViews";
import { cn } from "@/lib/utils";
import { money, type BookCol, type BookPick, type BookRows } from "../frame";

/**
 * 장부 안에서 한 단계 내려가기. 내려갈 때는 주소를 새로 쌓아서(뒤로 가기 = 한 단계 위),
 * 화면의 「위로」 단추는 우리가 쌓은 것이면 뒤로 가고, 주소로 바로 들어온 것이면 그 값만 지운다.
 */
export function useDrill() {
  const [params] = useSearchParams(), nav = useNavigate(), loc = useLocation();
  const st = loc.state as { deep?: boolean; from?: string } | null, deep = !!st?.deep;
  const down = useCallback((set: Record<string, string | null>) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(set)) { if (v === null) n.delete(k); else n.set(k, v); }
    nav({ search: `?${n}` }, { state: { deep: true } });
  }, [params, nav]);
  /** 다른 탭으로 내려가기 (pick.link 로 만든 주소). from = 돌아갈 곳의 이름 (「시산표」) */
  const go = useCallback((to: string, from: string) => nav(to, { state: { deep: true, from } }), [nav]);
  const up = useCallback((drop: string[]) => {
    if (deep) { nav(-1); return; }
    const n = new URLSearchParams(params);
    for (const k of drop) n.delete(k);
    nav({ search: `?${n}` }, { replace: true });
  }, [deep, params, nav]);
  /** 같은 단계에서 값만 바꾸기 (고르는 칸) */
  const swap = useCallback((set: Record<string, string | null>) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(set)) { if (v === null) n.delete(k); else n.set(k, v); }
    nav({ search: `?${n}` }, { replace: true, state: loc.state });
  }, [params, nav, loc.state]);
  return { params, down, go, up, swap, deep, /** 다른 장부에서 내려왔으면 그 이름 */ from: st?.from };
}

/** 전표 상세 (주소의 v = 전표, vd = 날짜, vs = 종류). 원래 화면으로 가는 길은 저장된 전표 화면의 것을 그대로 쓴다 */
export function VoucherPop({ pick }: { pick: BookPick }) {
  const { params, up } = useDrill();
  const id = params.get("v"), d = params.get("vd"), source = params.get("vs");
  const close = () => up(["v", "vd", "vs"]);
  const args = useMemo(() => ({ p: { from: d, to: d, ...(source ? { source } : {}), limit: 5000 } }), [d, source]);
  const { data, isLoading, error } = useQuery({ queryKey: [...GL_KEY, "gl_list", args], enabled: !!id && !!d, staleTime: 60_000, queryFn: () => callRpc<GlListResult>("gl_list", args) });
  if (!id) return null;
  const v = data?.rows.find((r) => r.id === id) ?? null;
  if (v) return <VoucherDialog v={v} company={pick.companies.find((c) => c.id === v.company_id)?.name} onClose={close} />;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg">
        <DialogHeader className="text-left"><DialogTitle>전표</DialogTitle><DialogDescription>{d ?? ""}{source ? ` · ${source}` : ""}</DialogDescription></DialogHeader>
        {isLoading ? <Skeleton className="h-32 rounded-2xl" /> : <p className="text-sm text-muted-foreground [word-break:keep-all]">{error ? `전표를 읽지 못했어요. ${(error as Error).message}` : "이 전표를 찾지 못했어요. 원래 기록이 바뀌어 전표가 새로 만들어졌을 수 있어요. 창을 닫고 장부를 다시 읽어 보세요."}</p>}
      </DialogContent>
    </Dialog>
  );
}
export const voucherAt = (r: { id: string; d: string; source: string }) => ({ v: r.id, vd: r.d, vs: r.source });

/** 기초 잔액이 들어 있는지 말로. 빠져 있으면 눈에 띄게 */
export function OpeningNote({ state, pick }: { state: OpeningState; pick: BookPick }) {
  const body = <>{state.text}{state.partial && <> <Link to={pick.link("opening")} className="font-medium text-primary underline-offset-2 hover:underline">기초 잔액 넣으러 가기</Link></>}</>;
  return state.partial ? <Warn>{body}</Warn> : <Note>{body}</Note>;
}
/** 급여라 감춘 전표, 사업자를 모르는 전표 */
export function HiddenNotes({ hidden, noCompany, company }: { hidden: number; noCompany?: number; company: string }) {
  return <>
    {hidden > 0 && <Note>적은 사람의 급여 합계라 감춘 전표가 {hidden}장 있어요. 그 전표는 통째로 빼고 셈했어요.</Note>}
    {!!noCompany && company && company !== "none" && <Note>이 기간에 어느 사업자 것인지 모르는 전표가 {noCompany}장 있어요. 사업자를 고르면 그 전표는 빠져요. 「모든 사업자」로 보면 들어 있어요.</Note>}
  </>;
}

/** 차변과 대변이 같은지 숫자로 보여 주는 줄 */
export function Proof({ pairs, okText, badText }: { pairs: { label: string; dr: number; cr: number }[]; okText: string; badText: ReactNode }) {
  const ok = pairs.every((p) => p.dr === p.cr);
  return (
    <div role="status" className={cn("rounded-xl border px-3.5 py-2.5 text-sm", ok ? "border-emerald-500/30 bg-emerald-500/[0.07]" : "border-rose-500/40 bg-rose-500/10")}>
      <p className={cn("flex items-center gap-2 font-semibold", ok ? "text-emerald-800 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300")}>
        {ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}{ok ? okText : "차변과 대변이 달라요"}
      </p>
      <dl className="mt-1.5 grid gap-x-6 gap-y-1 sm:grid-cols-2">{pairs.map((p) => (
        <div key={p.label} className="flex flex-wrap items-baseline justify-between gap-x-3 tabular-nums">
          <dt className="text-muted-foreground">{p.label}</dt>
          <dd className="text-right">차변 {money(p.dr, "0")} {p.dr === p.cr ? "=" : "≠"} 대변 {money(p.cr, "0")}{p.dr !== p.cr && <span className="ml-1.5 font-semibold text-rose-700 dark:text-rose-300">차이 {money(Math.abs(p.dr - p.cr))}</span>}</dd>
        </div>
      ))}</dl>
      {!ok && <p className="mt-1.5 text-rose-800 [word-break:keep-all] dark:text-rose-200">{badText}</p>}
    </div>
  );
}
export const proofText = (pairs: { label: string; dr: number; cr: number }[]) => pairs.map((p) => `${p.label}: 차변 ${money(p.dr, "0")} ${p.dr === p.cr ? "=" : "≠"} 대변 ${money(p.cr, "0")}`).join(" / ");

/** 한 단계 위로 가는 머리줄: 「‹ 모든 계정」 + 지금 보는 것 */
export function Crumb({ back, onBack, title, sub, children }: { back: string; onBack: () => void; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-3 py-2.5">
      <button type="button" onClick={onBack} className="-ml-1 flex h-11 shrink-0 items-center gap-0.5 rounded-lg px-2 text-sm text-primary hover:bg-primary/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"><ChevronLeft className="h-4 w-4" />{back}</button>
      <div className="min-w-0 flex-1"><p className="truncate text-base font-bold">{title}</p>{sub && <p className="text-xs text-muted-foreground [word-break:keep-all]">{sub}</p>}</div>
      {children}
    </div>
  );
}
/** 숫자 한 칸 (계정 머리의 기간 전 잔액·차변·대변·잔액) */
export function Stat({ label, v, unknown, strong }: { label: string; v: number | null; unknown?: string; strong?: boolean }) {
  return <div className="min-w-0 rounded-xl border bg-card px-3 py-2 [container-type:inline-size]"><p className="text-xs text-muted-foreground">{label}</p><p className={cn("tabular-nums", v === null ? "text-sm font-medium text-amber-700 [word-break:keep-all] dark:text-amber-300" : strong ? "whitespace-nowrap text-[clamp(0.6875rem,12cqw,1.125rem)] font-bold" : "whitespace-nowrap text-[clamp(0.6875rem,12cqw,1rem)] font-semibold")}>{v === null ? unknown ?? "모름" : money(v, "0")}</p></div>;
}
/** 종이의 좁은 칸에는 머리글의 꼬리말(「기초 잔액 없이」)이 들어가지 않아 떼고, 같은 말을 표 아래 덧붙이는 글로 적는다 */
export const forPaper = <Row,>(b: BookRows<Row>): BookRows<Row> => ({ ...b, cols: b.cols.map((c): BookCol<Row> => ({ ...c, head: c.head.replace(/ \(기[^)]*\)$/, "") })) });
