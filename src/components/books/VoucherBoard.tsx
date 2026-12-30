import { useDeferredValue, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, ChevronRight, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Note, Retry, Section } from "@/components/accounting/AccParts";
import { FilterChips, SearchField, ShowMore } from "@/components/page/PageParts";
import { lineAccount, type GlVoucher } from "@/lib/glAccounts";
import { todayKst } from "@/lib/kstDate";
import { plRange } from "@/lib/profitLoss";
import { cn } from "@/lib/utils";
import { companyOptions, FreshLine, md, MonthNav, Pick, won } from "./BooksParts";
import { readPick, useAccounts, useFreshGl, useGlCheck, useGlList, useGlStatus, useKeepPick } from "./booksData";

/** 저장된 전표: 기록에서 저절로 만들어 두고, 마감한 달은 그대로 두며 뒤에 바뀐 만큼만 「정정」으로 적는다 */
export function VoucherBoard() {
  const today = todayKst(), now = today.slice(0, 7);
  const [params, setParams] = useSearchParams();
  const group = params.get("kind") === "adjust" ? "adjust" : "";
  const setGroup = (v: string) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set("kind", v); else n.delete("kind"); return n; }, { replace: true });
  const [ym, setYm] = useState(now);
  const [company, setCompany] = useState(readPick().company ?? "");
  const [source, setSource] = useState(""), [flag, setFlag] = useState(""), [q, setQ] = useState(""), [limit, setLimit] = useState(100);
  useKeepPick(company, readPick().branch ?? "");
  const fresh = useFreshGl(), { data: status } = useGlStatus(fresh.ready);
  const [from, to] = plRange(ym, "month"), text = useDeferredValue(q.trim());
  const { data, isLoading, error, refetch, isFetching } = useGlList({ from, to, company, source, flag, group, q: text, limit }, fresh.ready);
  const [open, setOpen] = useState<GlVoucher | null>(null);
  const reset = () => { setSource(""); setFlag(""); setQ(""); setLimit(100); if (group) setGroup(""); };
  const filtered = !!(source || flag || q || group);
  const co = (id: string | null) => status?.companies.find((c) => c.id === id)?.name;
  return (
    <div className="space-y-4">
      <Note>전표는 매출·매입·지출·통장 기록에서 저절로 만들어져요. 직접 적거나 고칠 일은 없고, 틀렸으면 원래 화면에서 고치면 따라 바뀌어요.</Note>
      <div className="grid gap-2 sm:grid-cols-3">
        <MonthNav ym={ym} set={(v) => { setYm(v); setLimit(100); }} max={now} />
        <Pick label="사업자" value={company} onChange={setCompany} options={companyOptions(status?.companies ?? [])} />
        <SearchField value={q} onChange={setQ} placeholder="거래처·내용·금액" />
      </div>
      <FreshLine fresh={fresh} ranAt={status?.ran_at} />
      <Checks from={from} to={to} on={fresh.ready} />
      {error ? <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry> : isLoading || !data ? <Skeleton className="h-80 rounded-3xl" /> : (
        <section className="space-y-3">
          <FilterChips label="종류" value={group || source} onChange={(v) => { setLimit(100); if (v === "adjust") { setSource(""); setGroup("adjust"); } else { if (group) setGroup(""); setSource(v); } }}
            options={[{ value: "", label: "모두" }, ...data.sources.filter((s) => s.source !== "정정").map((s) => ({ value: s.source, label: s.source, count: s.n })), { value: "adjust", label: "정정", count: data.sources.find((s) => s.source === "정정")?.n ?? 0 }]} />
          {data.flags.length > 0 && <Pick label="확인할 것" value={flag} onChange={(v) => { setFlag(v); setLimit(100); }} className="sm:w-80" options={[{ value: "", label: "확인할 것도 모두" }, { value: "*", label: `확인할 것만 ${data.flags.reduce((n, f) => n + f.n, 0)}` }, ...data.flags.map((f) => ({ value: f.label, label: `${f.label} ${f.n}` }))]} />}
          <div className="flex items-center justify-between gap-2 text-sm"><p aria-live="polite">{data.n.toLocaleString("ko-KR")}장 · {won(data.total)}</p>{filtered && <Button variant="ghost" size="sm" className="h-10" onClick={reset}>전체 초기화</Button>}</div>
          {data.hidden > 0 && <Note>적은 사람의 급여 합계라 감춘 전표가 {data.hidden}장 있어요.</Note>}
          {!data.rows.length ? <p className="rounded-3xl border bg-card py-10 text-center text-sm text-muted-foreground">{filtered ? "맞는 전표가 없어요." : to < (status?.start_on ?? "") ? "장부를 시작하기 전 달이에요." : "이 달에는 아직 전표가 없어요."}</p> : (
            <ul className={cn("divide-y rounded-3xl border bg-card", isFetching && "opacity-70")}>{data.rows.map((v) => (
              <li key={v.id}><button type="button" onClick={() => setOpen(v)} className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/40">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular-nums">{md(v.d)} · {v.source}{v.kind === "adjust" && <Badge tone="sky">정정</Badge>}{v.frozen && <Lock className="h-3 w-3" aria-label="잠긴 전표" />}{!company && <span className="max-w-[9rem] truncate">· {co(v.company_id) ?? "사업자 모름"}</span>}</span>
                  <span className="block truncate font-medium">{v.partner || v.memo || v.source}</span>
                  {v.flags.length > 0 && <span className="block truncate text-xs text-amber-700 dark:text-amber-300">{v.flags.join(" · ")}</span>}
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{v.lines.length ? won(v.total) : "모름"}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button></li>
            ))}</ul>
          )}
          <ShowMore shown={data.rows.length} total={data.n} onMore={() => setLimit((l) => l + 100)} />
        </section>
      )}
      <VoucherDialog v={open} company={open ? co(open.company_id) : undefined} onClose={() => setOpen(null)} />
    </div>
  );
}
const Badge = ({ children, tone }: { children: string; tone: "sky" | "amber" }) => <span className={cn("rounded-full px-1.5 py-0.5 text-[11px]", tone === "sky" ? "bg-sky-500/15 text-sky-700 dark:text-sky-300" : "bg-amber-500/15 text-amber-700 dark:text-amber-300")}>{children}</span>;

/** 저장된 전표 합계가 다른 화면과 같은지. 다르면 까닭도 */
function Checks({ from, to, on }: { from: string; to: string; on: boolean }) {
  const { data, error, isFetching, refetch } = useGlCheck(from, to, on);
  const [open, setOpen] = useState(false);
  if (error) return <Retry busy={isFetching} onRetry={() => void refetch()}>다른 화면과 견주지 못했어요. {(error as Error).message}</Retry>;
  if (!data?.rows.length) return null;
  const bad = data.rows.filter((r) => !r.soft && r.mine !== r.theirs), soft = data.rows.find((r) => r.soft), r = data.reasons;
  const why = r ? [r.sale_discount && `판매 때 깎아 준 돈 ${won(r.sale_discount)}`, r.returned && `판매 취소 ${won(Math.abs(r.returned))}`, r.outside && `장부에 안 들어간 거래 ${won(r.outside)}`].filter(Boolean) : [];
  return (
    <Section title={bad.length ? `다른 화면과 ${bad.length}곳이 달라요` : "다른 화면과 숫자가 같아요"} action={<Button variant="ghost" size="sm" className="h-10" onClick={() => setOpen((v) => !v)}>{open ? "접기" : "자세히"}</Button>}>
      {!bad.length && !open && <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />부가세 집계·세무사 자료와 견주어 봤어요.</p>}
      {(open || bad.length > 0) && <ul className="divide-y">{(open ? data.rows : bad).map((x) => (
        <li key={x.screen + x.label} className="flex items-start justify-between gap-3 py-2 text-sm"><span className="min-w-0">{x.label}<span className="block text-xs text-muted-foreground">{x.screen}</span></span>
          <span className="shrink-0 text-right tabular-nums">{won(x.mine)}<span className={cn("block text-xs", x.mine === x.theirs ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")}>{x.mine === x.theirs ? "같아요" : `${x.screen} ${won(x.theirs)}`}</span></span></li>
      ))}</ul>}
      {open && soft && soft.mine !== soft.theirs && <Note>경영 현황은 판 날의 값을, 전표는 원장에 올라간 값을 봐요{why.length ? ` (${why.join(", ")})` : ""}.</Note>}
      {!!r?.adjusts && <Note>마감한 뒤 바뀐 것이 있어요. 마감한 달의 전표는 그대로 두고 달라진 만큼만 다음 달에 「정정」으로 적었어요. 그래서 그 달은 다른 화면과 다를 수 있어요.</Note>}
    </Section>
  );
}

const FROM: Record<string, { t: string; to?: (id: string) => string }> = {
  repair: { t: "수리", to: () => "/repairs" }, part_sale: { t: "부품 판매" }, machine: { t: "기계 판매" }, slip: { t: "거래 입력" }, manual: { t: "직접 입력" }, gl_manual: { t: "손으로 친 전표", to: (id) => `/books?tab=entry&v=${id}` }, insurance: { t: "보험수리", to: () => "/insurance-repairs" },
  purchase: { t: "매입", to: (id) => `/purchases?purchase=${id}` }, expense: { t: "지출", to: () => "/expenses" }, bank: { t: "통장", to: () => "/bank?tab=tx" }, advance: { t: "맡아 둔 계약금", to: () => "/receivables?tab=advance" }, fixed_asset: { t: "장부 자산", to: () => "/accounting?tab=assets" },
};
export function VoucherDialog({ v, company, onClose }: { v: GlVoucher | null; company?: string; onClose: () => void }) {
  const { data: accounts } = useAccounts(), from = v?.origin_type ? FROM[v.origin_type] : undefined;
  return (
    <Dialog open={!!v} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[88dvh] w-[calc(100vw-1rem)] overflow-y-auto overflow-x-hidden sm:max-w-lg">
        {v && <>
          <DialogHeader className="text-left"><DialogTitle>{v.source} · {v.lines.length ? won(v.total) : "금액 모름"}</DialogTitle>
            <DialogDescription>{md(v.d)}{v.partner ? ` · ${v.partner}` : ""} · {company ?? "사업자 모름"}{v.branch ? ` · ${v.branch}` : ""}</DialogDescription></DialogHeader>
          {v.memo && <p className="text-sm">{v.memo}</p>}
          {v.flags.length > 0 && <ul className="space-y-1 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">{v.flags.map((f) => <li key={f}>{f}</li>)}</ul>}
          {v.kind === "adjust" && <div className="space-y-2">
            <Note>{v.for_month ? `${v.for_month.slice(0, 4)}년 ${Number(v.for_month.slice(5, 7))}월은 마감해서 그대로 두고, ` : ""}뒤에 달라진 만큼만 여기에 적었어요.</Note>
            <ul className="divide-y rounded-2xl border">{(v.detail ?? []).map((d, i) => <li key={i} className="px-3 py-2 text-sm"><span className="flex justify-between gap-3"><span className="min-w-0 truncate">{d.source}{d.partner ? ` · ${d.partner}` : ""}</span><span className="shrink-0 text-xs text-muted-foreground">{d.why}</span></span><span className="block text-xs text-muted-foreground tabular-nums">{md(d.d)} · {won(d.was)} → {won(d.now)}</span></li>)}</ul>
          </div>}
          {from && <p className="text-sm text-muted-foreground">「{from.t}」 기록에서 만들었어요.{from.to && v.origin_id && <> <Link to={from.to(v.origin_id)} className="text-primary underline-offset-2 hover:underline">그 화면 열기</Link></>}</p>}
          {v.lines.length > 0 && <details className="rounded-2xl border px-3"><summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted-foreground">세무사가 보는 모습</summary>
            <ul className="divide-y pb-2">{v.lines.map((l, i) => { const a = lineAccount(l.k, accounts ?? {}); return <li key={i} className="flex items-start justify-between gap-3 py-2 text-sm"><span className="min-w-0"><span className="text-xs text-muted-foreground">{l.s === "D" ? "차변" : "대변"} {a.code}</span> {a.name}{!a.sure && <span className="block text-[11px] text-amber-700 dark:text-amber-300">세무사 확인 전</span>}</span><span className="shrink-0 tabular-nums">{won(l.a)}</span></li>; })}</ul>
          </details>}
          <p className="text-xs text-muted-foreground">{v.frozen ? "마감한 달이라 바뀌지 않아요." : "원래 기록을 고치면 따라 바뀌어요."}</p>
        </>}
      </DialogContent>
    </Dialog>
  );
}
