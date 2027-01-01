import { useEffect, useMemo } from "react";
import { Note, Retry } from "@/components/accounting/AccParts";
import { SectionTabs } from "@/components/page/PageParts";
import { byAccount, openingState, periodDays } from "@/lib/bookViews";
import { generalLedger, wholeMonths, type GeneralRow } from "@/lib/journalViews";
import { cn } from "@/lib/utils";
import { AccountPick, BookBar, BookShell, BookTable, Money, bookExcel, bookSheet, periodText, printBook, useBalances, useBookPick, useChart, useFreshGl, type BookCol } from "./frame";
import { AccountList } from "./books/AccountList";
import { ymd } from "./books/journalParts";
import { Crumb, forPaper, HiddenNotes, OpeningNote, useDrill } from "./books/parts";

const ymText = (t: string) => `${t.slice(0, 4)}년 ${t.slice(5, 7)}월`;

/**
 * 총계정원장: 왼쪽에서 계정을 고르면 오른쪽에 달마다(월별) 또는 날마다(일별)의 차변·대변·잔액.
 * 월별은 고른 기간을 달 단위로 넓혀 보고, 달을 누르면 그 달의 일별로, 날을 누르면 그날의 계정별원장으로 간다(원장조회).
 */
export function GeneralBook() {
  const pick = useBookPick("year"), fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { params, swap, go } = useDrill();
  const by = params.get("by") === "day" ? "day" : "month", acc = params.get("acc") ?? "";
  const [from, to] = by === "month" ? wholeMonths(pick.from, pick.to) : [pick.from, pick.to];
  const all = useBalances({ ...pick.args, from, to, by: "account" }, fresh.ready);
  const list = useMemo(() => (chart && all.data ? byAccount(chart, all.data.rows).filter((a) => a.open || a.dr || a.cr) : undefined), [chart, all.data]);
  const account = acc && chart ? chart.accountOf(`acc:${acc}`) : null, keys = useMemo(() => (acc && chart ? chart.keysOf(acc) : []), [chart, acc]);
  const one = useBalances({ ...pick.args, from, to, by, keys }, fresh.ready && !!account);
  const state = all.data ? openingState(all.data, pick.company, pick.branch) : null, partial = state?.partial ?? true;
  const rows = useMemo(() => (one.data && account ? generalLedger(one.data.rows, account.cls, by, from, to) : undefined), [one.data, account, by, from, to]);
  const cols: BookCol<GeneralRow>[] = useMemo(() => [
    { key: "t", head: "일자", grow: true, value: (r) => (r.kind === "open" ? (partial ? `[기간 전 (${state?.tag ?? ""})]` : "[전 기 이 월]") : r.kind === "month" ? `[월 계] ${ymText(r.t)}` : r.kind === "cum" ? "[누 계]" : r.kind === "total" ? "합 계" : by === "month" ? ymText(r.t) : ymd(r.t)) },
    { key: "dr", head: "차변", num: true, width: "9.5rem", value: (r) => (r.kind === "open" ? null : r.dr) },
    { key: "cr", head: "대변", num: true, width: "9.5rem", value: (r) => (r.kind === "open" ? null : r.cr) },
    { key: "bal", head: "잔액", num: true, width: "9.5rem", value: (r) => (r.kind === "open" && partial && !r.bal ? null : r.bal), cell: (r) => (r.kind === "open" && partial && !r.bal ? <span className="text-xs text-amber-700 dark:text-amber-300">모름</span> : r.bal === null ? "" : <Money v={r.bal} tone="minus" zero="0" />), card: "main" },
  ], [by, partial, state]);
  const kind = (r: GeneralRow) => (r.kind === "total" ? ("total" as const) : r.kind === "line" ? undefined : ("sub" as const));
  const title = `총계정원장 (${by === "month" ? "월별" : "일별"})`, top = { title, company: pick.companyName, period: periodText(from, to) };
  const sub = account ? `${account.code} ${account.name}` : "", book = { cols, rows: rows ?? [], kind };
  const notes = account ? [account.cls === "asset" || account.cls === "expense" ? "잔액 = 차변 − 대변" : "이 계정은 대변에 쌓여서 잔액 = 대변 − 차변", ...(state?.partial ? [state.text] : [])] : [];
  const can = !!account && !!rows;
  const open = (r: GeneralRow) => {
    if (by === "month") { const [f, t] = periodDays(r.t); swap({ by: "day", from: f, to: t }); return; }
    const n = new URLSearchParams(pick.link("account", { acc }).split("?")[1]); n.set("from", r.t); n.set("to", r.t);
    go(`/books?${n}`, "총계정원장");
  };

  // 넓은 화면에서는 목록의 첫 계정을 바로 보인다 (좁은 화면은 목록에서 고른다)
  const first = list?.find((a) => a.code)?.code;
  useEffect(() => { if (!acc && first && window.matchMedia?.("(min-width: 1024px)").matches) swap({ acc: first }); }, [acc, first]); // eslint-disable-line react-hooks/exhaustive-deps -- swap 은 주소가 바뀔 때마다 새 함수

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (<div className="space-y-2">
    <SectionTabs label="총계정원장 보기" value={by} onChange={(t) => swap({ by: t === "day" ? "day" : null })} options={[{ value: "month", label: "월별" }, { value: "day", label: "일별" }]} />
    <BookShell
      bar={<BookBar pick={pick} onExcel={can ? () => bookExcel(`총계정원장_${acc}_${from}_${to}`, [bookSheet(sub, book, { ...top, period: `${top.period}  ${sub}` })]) : undefined} onPrint={can ? () => void printBook({ ...top, sub, notes, ...forPaper(book) }) : undefined}>
        <AccountPick chart={chart} value={acc} onChange={(code) => swap({ acc: code || null })} className="md:w-56" placeholder="계정 번호나 이름" />
      </BookBar>}
      notes={<>
        {by === "month" && (from !== pick.from || to !== pick.to) && <Note>월별은 달 단위로 봐요. 고른 기간을 {periodText(from, to)}로 넓혔어요.</Note>}
        {state?.partial && <OpeningNote state={state} pick={pick} />}
        {all.data && <HiddenNotes hidden={all.data.hidden} noCompany={all.data.no_company} company={pick.company} />}
      </>}>
      <div className="grid items-start gap-3 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className={cn(account && "max-lg:hidden")}>
          <AccountList lines={list} value={acc} onPick={(code) => swap({ acc: code })} loading={all.isLoading || !fresh.ready || !chart} fetching={all.isFetching} error={all.error as Error | null} onRetry={() => void all.refetch()}
            empty={pick.startOn && to < pick.startOn ? "장부를 시작하기 전 기간이에요." : "이 기간까지 움직인 계정이 없어요."} />
        </div>
        <div className={cn("min-w-0 space-y-3", !account && "max-lg:hidden")}>
          {account ? <>
            <div className="lg:hidden"><Crumb back="계정 목록" onBack={() => swap({ acc: null })} title={<>{account.code} {account.name}</>} sub={account.group} /></div>
            <p className="hidden text-sm font-semibold lg:block"><span className="tabular-nums text-muted-foreground">{account.code}</span> {account.name} <span className="font-normal text-muted-foreground">· {account.group}{account.cls === "asset" || account.cls === "expense" ? "" : " · 대변에 쌓이는 계정이라 잔액을 대변 − 차변으로 적어요"}</span></p>
            <BookTable<GeneralRow> label={`${account.code} ${account.name} 총계정원장`} {...book} rows={rows} rowKey={(r) => r.id} loading={one.isLoading} fetching={one.isFetching} error={one.error as Error | null} onRetry={() => void one.refetch()}
              canOpen={(r) => r.kind === "line" && (r.dr !== 0 || r.cr !== 0)} onOpen={open} empty="이 기간에는 이 계정에 적힌 줄이 없어요." />
          </> : <div className="rounded-xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">왼쪽에서 계정을 고르면 달마다 차변, 대변, 잔액이 나와요.</div>}
        </div>
      </div>
    </BookShell>
  </div>);
}
