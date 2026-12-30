import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Note, Retry } from "@/components/accounting/AccParts";
import { BookBar, BookTable, bookExcel, bookSheet, lastYear, periodText, printBook, printSection, shiftPeriod, useBookPick, type BookCol } from "@/components/ledger/frame";
import { Segmented } from "@/components/page/PageParts";
import { monthSpan, plFlatRows, rowsSheet, spanFor, spanName, type PlRow } from "@/lib/accountingViews";
import { callRpc } from "@/lib/callRpc";
import { buildPl, diffText, plIncomplete, plNotes, plSheetRows, trialRows, type GlSums, type Pl, type PlBlock } from "@/lib/profitLoss";
import { cn } from "@/lib/utils";
import { FreshLine, md, Notes, signed, won } from "./BooksParts";
import { sumArgs, useAccounts, useFreshGl, useGlStatus, useGlSums } from "./booksData";

type Mode = "month" | "ytd";
type Vs = "prev" | "year";
type TrialRow = ReturnType<typeof trialRows>[number];
const trialCols = (dr: number, cr: number): BookCol<TrialRow>[] => [
  { key: "code", head: "번호", width: "4.25rem", align: "center", value: (r) => r.code, card: "sub" },
  { key: "account", head: "계정", grow: true, value: (r) => (r.sure ? r.account : `${r.account} (세무사 확인 전)`), cell: (r) => <>{r.account}{!r.sure && <span className="ml-1.5 text-[11px] text-amber-700 dark:text-amber-300">세무사 확인 전</span>}</> },
  { key: "dr", head: "차변", num: true, value: (r) => r.dr, foot: dr, card: "value" },
  { key: "cr", head: "대변", num: true, value: (r) => r.cr, foot: cr, card: "value" },
];
const plCols = (name: string, vsName: string | null): BookCol<PlRow>[] => [
  { key: "label", head: "항목", grow: true, value: (r) => r.label },
  { key: "code", head: "계정", width: "11rem", value: (r) => r.code },
  { key: "v", head: name, num: true, value: (r) => r.v },
  ...(vsName ? [{ key: "was", head: vsName, num: true, value: (r) => r.was } satisfies BookCol<PlRow>] : []),
  { key: "memo", head: "비고", width: "9rem", value: (r) => r.memo },
];

/**
 * 월 손익: 판 돈에서 물건 값과 비용을 빼 얼마 벌었는지. 모르는 원가는 0원으로 두지 않고 말해 준다.
 * 조회 줄은 회계 장부와 같은 틀이고(사업자·지점·기간이 다른 탭과 장부에도 이어진다), 셈은 달 단위라 달 중간을 고르면 그 달 전체로 넓혀 보인다.
 */
export function ProfitBoard() {
  const pick = useBookPick("last"), { company, branch, today } = pick, now = today.slice(0, 7);
  const span = useMemo(() => monthSpan(pick.from, pick.to), [pick.from, pick.to]), { from, to, mode } = span;
  const [vs, setVs] = useState<Vs>("prev");
  const fresh = useFreshGl(), { data: status } = useGlStatus(fresh.ready), acc = useAccounts();
  const against: Vs = mode === "month" ? vs : "year";
  const [wf, wt] = against === "prev" ? shiftPeriod(from, to, -1) : lastYear(from, to);
  const cur = useGlSums(from, to, company, branch, fresh.ready), was = useGlSums(wf, wt, company, branch, fresh.ready && !!cur.data);
  const pl = useMemo(() => (cur.data && acc.data ? buildPl(cur.data, acc.data) : null), [cur.data, acc.data]);
  const old = useMemo(() => (was.data && acc.data ? buildPl(was.data, acc.data) : null), [was.data, acc.data]);
  const notes = cur.data ? plNotes(cur.data, today, { company: !!company && company !== "none", branch: !!branch }) : [];
  const name = spanName(span), vsName = against === "prev" ? "지난달" : "작년 같은 때";
  const error = (cur.error ?? acc.error) as Error | null;
  const noPay = !!branch || !!cur.data?.unknown.pay_hidden || !cur.data?.unknown.pay_months.length;
  const trial = useMemo(() => (cur.data && acc.data ? trialRows(cur.data, acc.data) : []), [cur.data, acc.data]);
  const dr = trial.reduce((n, r) => n + r.dr, 0), cr = trial.reduce((n, r) => n + r.cr, 0);
  const tCols = useMemo(() => trialCols(dr, cr), [dr, cr]);
  const year = to.slice(0, 4), who = pick.companyName === "모든 사업자" ? "전체" : company === "none" ? "모르는것" : pick.companyName;
  const top = { title: "월 손익", company: pick.companyName, period: periodText(from, to) };
  const branchText = branch ? (branch === "none" ? "공통" : branch) : undefined;
  const lead = "부가세를 뺀 금액이고, 소득세·법인세 내기 전이에요.";
  /** 엑셀: 그 해 1월부터 보고 있는 끝 달까지 달마다 (예전의 「○○년 엑셀」) + 지금 보는 기간의 계정별 합계 */
  const excel = async () => {
    if (!acc.data || !cur.data) return;
    try {
      const s = await callRpc<GlSums>("gl_sums", sumArgs(`${year}-01-01`, to, company, branch));
      await bookExcel(`월손익_${who}${branch && branch !== "none" ? `_${branch}` : ""}_${year}`, [
        rowsSheet("손익", plSheetRows(s, acc.data), [26, 18]),
        rowsSheet("알아 둘 것", plNotes(s, today, { company: !!company, branch: !!branch }).map((n) => ({ "알아 둘 것": n.text })), [90]),
        bookSheet("계정별 합계", { cols: tCols, rows: trial }, { ...top, title: "계정별 합계" }),
      ]);
    } catch (e) { toast.error((e as Error).message); }
  };
  const print = () => {
    if (!pl) return;
    printBook({ ...top, sub: [branchText, name].filter(Boolean).join(" · "), cols: plCols(name, old ? vsName : null), rows: plFlatRows(pl, old, { noPay }), kind: (r) => r.kind, indent: (r) => r.depth, notes: [lead, ...notes.map((n) => n.text)] },
      [printSection({ heading: `세무사가 보는 표 (계정별 합계) · 차변 합 ${won(dr)} · 대변 합 ${won(cr)} · ${dr === cr ? "맞아요" : "맞지 않아요"}`, cols: tCols, rows: trial })]);
  };
  return (
    <div className="space-y-3">
      <BookBar pick={pick} unknownCompany onExcel={pl ? excel : undefined} onPrint={pl ? print : undefined}>
        <Segmented<Mode> label="기간 모양" value={mode as Mode} onChange={(m) => { const [f, t] = spanFor(m, to); pick.set({ from: f, to: t }); }} options={[{ value: "month", label: "한 달" }, { value: "ytd", label: "1월부터" }]} className="max-md:h-11 md:h-9" />
      </BookBar>
      {span.snapped && <Note>월 손익은 달 단위로 셈해요. 고른 날짜가 달 중간이라 {periodText(from, to)} 전체로 보여 드려요. <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => pick.set({ from, to })}>기간을 달에 맞추기</button></Note>}
      <FreshLine fresh={fresh} ranAt={status?.ran_at} />
      {error ? <Retry busy={cur.isFetching} onRetry={() => { void cur.refetch(); void acc.refetch(); }}>{error.message}</Retry> : !pl ? <Skeleton className="h-96 rounded-3xl" /> : (
        <>
          <Headline pl={pl} old={old} name={name} vsName={vsName} partial={plIncomplete(notes)} running={span.ym === now} today={today} />
          {notes.length > 0 && <Notes list={notes} />}
          <section className="rounded-3xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <h2 className="font-bold">어떻게 나왔나요</h2>
              {mode === "month" && <Segmented<Vs> label="무엇과 견줄까요" value={vs} onChange={setVs} options={[{ value: "prev", label: "지난달과" }, { value: "year", label: "작년과" }]} />}
            </div>
            {pl.empty ? <p className="py-8 text-center text-sm text-muted-foreground">이 기간에는 적힌 거래가 없어요.</p> : <Flow pl={pl} old={old} vsName={vsName} noPay={noPay} />}
          </section>
          <details className="rounded-3xl border bg-card px-4 sm:px-5">
            <summary className="flex min-h-12 cursor-pointer items-center text-sm text-muted-foreground">세무사가 보는 표 (계정별 합계)</summary>
            <div className="space-y-2 pb-4">
              <BookTable<TrialRow> label="계정별 합계" cols={tCols} rows={trial} rowKey={(r) => r.code + r.account} maxHeight="none" empty="이 기간에는 적힌 전표가 없어요." />
              <p className="text-xs text-muted-foreground tabular-nums">차변 합 {won(dr)} · 대변 합 {won(cr)} · {dr === cr ? "맞아요" : "맞지 않아요"}</p>
            </div>
          </details>
          <p className="px-1 text-xs text-muted-foreground [word-break:keep-all]">「엑셀」은 {year}년 1월부터 {Number(to.slice(5, 7))}월까지를 달마다 적은 손익과 알아 둘 것, 지금 기간의 계정별 합계를 담아요. 「인쇄」는 지금 보는 기간의 손익이에요.</p>
        </>
      )}
    </div>
  );
}

function Headline({ pl, old, name, vsName, partial, running, today }: { pl: Pl; old: Pl | null; name: string; vsName: string; partial: boolean; running: boolean; today: string }) {
  const main = pl.net ?? pl.sales, d = diffText(main, pl.net === null ? old?.sales : old?.net, won);
  return (
    <section className="rounded-3xl border bg-card p-4 sm:p-5">
      <p className="text-sm text-muted-foreground">{name} {pl.net === null ? "판 돈" : main < 0 ? "모자란 돈" : "번 돈"}{pl.net !== null && partial ? " · 아직 빠진 것이 있어요" : ""}</p>
      <p className={cn("text-[28px] font-extrabold leading-tight tabular-nums sm:text-4xl", pl.net !== null && main < 0 && "text-rose-700 dark:text-rose-300")}>{won(Math.abs(main))}</p>
      <p className="mt-1 text-sm text-muted-foreground">{d ? `${vsName}보다 ${d.text}`.replace("보다 그대로", "과 같아요") : pl.net !== null && (old?.mj || old?.noCost) ? `${vsName === "지난달" ? "지난달은" : `${vsName}는`} 산 값을 다 알 수 없어 견주지 않아요` : ""}</p>
      <p className="mt-1 text-xs text-muted-foreground">부가세를 뺀 금액이고, 소득세·법인세 내기 전이에요.{running ? ` 이번 달은 아직 ${md(today)}까지라 지난달보다 작게 보여요.` : ""}</p>
    </section>
  );
}

function Flow({ pl, old, vsName, noPay }: { pl: Pl; old: Pl | null; vsName: string; noPay: boolean }) {
  const b = pl.blocks, o = old?.blocks;
  return (
    <div className="divide-y">
      <Block b={b.sales} was={o?.sales.total} vsName={vsName} />
      <Block b={b.cogs} was={old?.mj || old?.noCost ? null : o?.cogs.total} vsName={vsName} minus unknown={pl.mj || pl.noCost ? "모름" : undefined} />
      <Total label="남은 돈" v={pl.gross} was={old?.gross} vsName={vsName} sub="판 돈에서 물건 값을 뺀 돈" />
      <Block b={b.pay} was={o?.pay.total} vsName={vsName} minus unknown={noPay && !b.pay.lines.length ? "아직 없음" : undefined} />
      <Block b={b.cost} was={o?.cost.total} vsName={vsName} minus />
      {b.other_in.lines.length > 0 && <Block b={b.other_in} was={o?.other_in.total} vsName={vsName} />}
      {b.other_out.lines.length > 0 && <Block b={b.other_out} was={o?.other_out.total} vsName={vsName} minus />}
      <Total label="번 돈" v={pl.net} was={old?.net} vsName={vsName} big sub="세금 내기 전" />
    </div>
  );
}
function Was({ now, was, vsName }: { now: number | null; was: number | null | undefined; vsName: string }) {
  if (was == null) return null;
  return <span className="block text-right text-[11px] font-normal text-muted-foreground tabular-nums">{vsName} {signed(was)}{now !== null && now !== was ? (now > was ? " ▲" : " ▼") : ""}</span>;
}
function Block({ b, was, vsName, minus, unknown }: { b: PlBlock; was?: number | null; vsName: string; minus?: boolean; unknown?: string }) {
  const [open, setOpen] = useState(false), can = b.lines.length > 0;
  return (
    <div>
      <button type="button" disabled={!can} aria-expanded={can ? open : undefined} onClick={() => setOpen((v) => !v)} className="flex min-h-14 w-full items-center gap-2 py-2.5 text-left">
        <span className="min-w-0 flex-1 text-[15px]">{minus && <span className="text-muted-foreground">− </span>}{b.label}</span>
        <span className="shrink-0"><span className={cn("block text-right text-[15px] font-semibold tabular-nums", unknown && "text-muted-foreground")}>{unknown ?? signed(b.total)}</span>{!unknown && <Was now={b.total} was={was} vsName={vsName} />}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180", !can && "opacity-0")} />
      </button>
      {open && <ul className="mb-3 space-y-1.5 rounded-2xl bg-muted/50 px-3 py-2.5">{b.lines.map((l) => (
        <li key={l.key} className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0">{l.label}</span><span className="shrink-0 tabular-nums">{signed(l.amount)}</span></li>
      ))}</ul>}
    </div>
  );
}
function Total({ label, v, was, vsName, sub, big }: { label: string; v: number | null; was?: number | null; vsName: string; sub: string; big?: boolean }) {
  return (
    <div className="flex min-h-14 items-center gap-2 bg-primary/[0.04] py-3 pr-6">
      <span className="min-w-0 flex-1 pl-2"><span className={cn("block font-bold", big && "text-lg")}>= {label}</span><span className="block text-xs text-muted-foreground">{sub}</span></span>
      <span className="shrink-0"><span className={cn("block text-right font-extrabold tabular-nums", big && "text-lg", v !== null && v < 0 && "text-rose-700 dark:text-rose-300")}>{v === null ? "모름" : signed(v)}</span><Was now={v} was={was} vsName={vsName} /></span>
    </div>
  );
}

