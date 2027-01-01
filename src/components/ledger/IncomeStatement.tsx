import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FreshLine } from "@/components/books/BooksParts";
import { useAccounts, useGlSums } from "@/components/books/booksData";
import { BookBar, BookShell, BookTable, Money, bookExcel, bookSheet, lastYear, printBook, useBalances, useBookPick, useChart, useFreshGl, useGlStatus, type BookCol } from "@/components/ledger/frame";
import { Segmented } from "@/components/page/PageParts";
import { monthsOf } from "@/lib/profitLoss";
import { buildIs, buildIsMonths, cellOf, costState, isMonthRows, isRows, monthCostUnknown, type FlatRow, type MonthRow } from "@/lib/statements";
import { AmountCell, canOpenRow, EmptyGuide, LabelCell, MissList, RatioToggle, rowIndent, rowKind, StatementCard, StatementGuide, statementCols, useStatementView } from "./statements/StatementParts";

type View = "sum" | "month";
const isKind = (r: FlatRow) => (r.kind === "group" ? "sub" as const : rowKind(r));
const isIndent = (r: FlatRow) => (r.kind === "line" ? 1 : 0);

/**
 * 손익계산서: 매출액 → 매출원가 → 매출총이익 → 판매비와관리비 → 영업이익 → 영업외 → 법인세 → 당기순이익.
 * 지난해 같은 기간과 나란히 보거나 달마다 본다. 원가를 모르는 기간은 0원으로 치지 않고 이익을 「모름」으로 둔다 (월 손익과 같은 규칙)
 */
export function IncomeStatement() {
  const pick = useBookPick("year"), nav = useNavigate(), [params, setParams] = useSearchParams();
  const view: View = params.get("view") === "month" ? "month" : "sum", sv = useStatementView([params, setParams]);
  const setView = (v: View) => setParams((p) => { const n = new URLSearchParams(p); if (v === "sum") n.delete("view"); else n.set("view", v); return n; }, { replace: true });
  const fresh = useFreshGl(), { data: status } = useGlStatus(fresh.ready), { chart, error: chartError, refetch: chartAgain } = useChart(), acc = useAccounts();
  const [wf, wt] = lastYear(pick.from, pick.to), scope = { ...(pick.args.company ? { company: pick.args.company } : {}), ...(pick.args.branch ? { branch: pick.args.branch } : {}) };
  const cur = useBalances({ ...pick.args, by: "account" }, fresh.ready), was = useBalances({ ...scope, from: wf, to: wt, by: "account" }, fresh.ready && view === "sum");
  const byMonth = useBalances({ ...pick.args, by: "month" }, fresh.ready && view === "month");
  const sums = useGlSums(pick.from, pick.to, pick.company, pick.branch, fresh.ready), wasSums = useGlSums(wf, wt, pick.company, pick.branch, fresh.ready && view === "sum");
  const who = useMemo(() => ({ company: !!pick.company && pick.company !== "none", branch: !!pick.branch }), [pick.company, pick.branch]);
  const is = useMemo(() => {
    if (!cur.data || !chart || !sums.data || !acc.data) return null;
    const cost = costState(sums.data, acc.data, cur.data, pick.today, who);
    const old = view === "sum" && was.data && wasSums.data ? costState(wasSums.data, acc.data, was.data, pick.today, who) : null;
    return buildIs(cur.data, chart, { was: view === "sum" ? was.data ?? null : null, costUnknown: cost.unknown, wasCostUnknown: !!old?.unknown, partial: cost.partial, branch: who.branch });
  }, [cur.data, was.data, chart, sums.data, wasSums.data, acc.data, pick.today, who, view]);
  const months = useMemo(() => monthsOf(pick.from, pick.to), [pick.from, pick.to]);
  const monthRows = useMemo(() => (view === "month" && is && byMonth.data && chart && sums.data && acc.data ? isMonthRows(is, buildIsMonths(byMonth.data, chart, months, monthCostUnknown(sums.data, acc.data))) : undefined), [view, is, byMonth.data, chart, sums.data, acc.data, months]);
  const rows = useMemo(() => (is ? isRows(is) : undefined), [is]);
  const hasWas = !!rows?.some((r) => r.was !== null);
  const cols = useMemo(() => statementCols("당기", view === "sum" && hasWas ? "전기 (지난해 같은 기간)" : null, { split: true, ...(sv.ratio ? { base: is?.blocks.sales.total ?? null, wasBase: is?.blocks.sales.was ?? null } : {}) }), [view, hasWas, sv.ratio, is]);
  const monthCols = useMemo((): BookCol<MonthRow>[] => [
    { key: "label", head: "과목", grow: true, width: "14rem", value: (r) => `${r.no ? `${r.no} ` : ""}${r.code ? `${r.code} ` : ""}${r.label}`, cell: (r) => <LabelCell r={{ ...r, hint: undefined }} /> },
    ...months.map((m, i): BookCol<MonthRow> => ({ key: m, head: `${Number(m.slice(5))}월`, num: true, width: "5.75rem", card: "value", value: (r) => r.m[i] ?? (r.kind === "line" ? 0 : "모름"), cell: (r) => (r.m[i] === null ? <span className="text-muted-foreground">모름</span> : <Money v={r.m[i]} tone="minus" />) })),
    { key: "sum", head: "합계", num: true, width: "8rem", card: "main", value: (r) => cellOf(r), cell: (r) => <AmountCell r={r} v={r.value} /> },
  ], [months]);
  const error = (cur.error ?? sums.error ?? chartError ?? (view === "month" ? byMonth.error : null)) as Error | null;
  const top = { title: "손익계산서", company: pick.companyName, period: pick.periodText };
  const notes = is?.misses.map((m) => m.text) ?? [];
  const table = { cols, rows: rows ?? [], kind: isKind, indent: isIndent }, mTable = { cols: monthCols, rows: monthRows ?? [], kind: isKind, indent: isIndent };
  const ready = view === "month" ? !!monthRows : !!rows;
  const again = () => { void cur.refetch(); void sums.refetch(); void byMonth.refetch(); chartAgain(); };
  const noteSheet = { name: "알아 둘 것", cells: [["알아 둘 것"], ...notes.map((n) => [n])], headRow: 0, numCols: [], widths: [90] };
  const step = (k: "gross" | "operating" | "pretax" | "net") => is?.steps[k].value ?? null;
  const guide = (
    <StatementGuide field={{ name: "손익계산서", help: "매출액에서 매출원가, 판매비와관리비, 영업외손익, 법인세를 차례로 빼 내려가요. 계정 줄을 누르면 그 계정의 원장으로 내려가요. 「모름」은 산 값을 다 알지 못한다는 뜻이에요." }}
      rows={is ? [{ label: "매출액", v: is.blocks.sales.total, strong: true }, { label: "매출총이익", v: step("gross") }, { label: "영업이익", v: step("operating") }, { label: "법인세차감전순이익", v: step("pretax") }, { label: is.final ? "당기순이익" : "당기순이익 (확정 아님)", v: step("net"), strong: true }] : []} />
  );
  return (
    <BookShell guide={guide} bar={
      <BookBar pick={pick}
        onExcel={ready ? () => bookExcel(`손익계산서_${pick.companyName}_${pick.from}_${pick.to}`, [view === "month" ? bookSheet("달마다", mTable, top) : bookSheet("손익계산서", table, top), noteSheet]) : undefined}
        onPrint={ready ? () => (view === "month" ? printBook({ ...mTable, ...top, sub: "달마다", notes, landscape: true }) : printBook({ ...table, ...top, notes })) : undefined}>
        <Segmented<View> label="보기" value={view} onChange={setView} options={[{ value: "sum", label: "지난해와" }, { value: "month", label: "달마다" }]} className="max-md:h-11 md:h-9" />
        {view === "sum" && <RatioToggle on={sv.ratio} set={(on) => sv.set("ratio", on ? "1" : null)} />}
      </BookBar>}
      notes={<>
      <FreshLine fresh={fresh} ranAt={status?.ran_at} />
      {is && <Headline net={is.steps.net.value} sales={is.blocks.sales.total ?? 0} final={is.final} period={pick.periodText} />}
      {is && <MissList list={is.misses} />}
      {is?.empty && !error && (
        <EmptyGuide title="이 기간에는 적힌 수익과 비용이 없어요">
          <p>양식은 아래에 그대로 있어요. 판매, 매입, 지출, 급여를 전산에 적으면 저절로 채워져요.</p>
          <p>전산을 쓰기 전의 손익은 세무사 시산표를 「기초 잔액」에 넣으면 1월 1일부터의 누계로 함께 보여요.</p>
        </EmptyGuide>
      )}
      </>}>
      {view === "month"
        ? <BookTable<MonthRow> label="손익계산서 달마다" {...mTable} rows={monthRows} rowKey={(r) => r.id} loading={!monthRows && !error} fetching={byMonth.isFetching} error={error} onRetry={again} canOpen={canOpenRow} onOpen={(r) => nav(pick.link("account", { acc: r.code }))} maxHeight="none" />
        : <BookTable<FlatRow> label="손익계산서" {...table} rows={rows} rowKey={(r) => r.id} loading={!rows && !error} fetching={cur.isFetching} error={error} onRetry={again} canOpen={canOpenRow} onOpen={(r) => nav(pick.link("account", { acc: r.code }))} maxHeight="none" renderCard={(r) => <StatementCard r={r} wasLabel="지난해" />} />}
      <p className="px-1 text-xs text-muted-foreground [word-break:keep-all]">부가세를 뺀 금액이에요. 계정 줄을 누르면 그 계정의 원장이 열려요. 쉬운 말로 된 달마다의 손익은 세무·마감의 「월 손익」에서 볼 수 있어요.</p>
    </BookShell>
  );
}

function Headline({ net, sales, final, period }: { net: number | null; sales: number; final: boolean; period: string }) {
  return (
    <section aria-label="당기순이익" className="grid grid-cols-2 gap-2 rounded-2xl border bg-card p-3 sm:p-4">
      <div className="min-w-0 rounded-xl bg-muted/50 px-3 py-2 [container-type:inline-size]"><p className="text-xs text-muted-foreground">{period} 매출액</p><p className="whitespace-nowrap text-[clamp(0.6875rem,12cqw,1.125rem)] font-bold"><Money v={sales} tone="minus" unit /></p></div>
      <div className="min-w-0 rounded-xl bg-muted/50 px-3 py-2 [container-type:inline-size]">
        <p className="text-xs text-muted-foreground">당기순이익{net !== null && !final ? " (확정 아님)" : ""}</p>
        <p className="whitespace-nowrap text-[clamp(0.6875rem,12cqw,1.125rem)] font-bold">{net === null ? <span className="text-muted-foreground">모름</span> : <Money v={net} tone="minus" unit />}</p>
        {net === null && <p className="text-[11px] text-muted-foreground">산 값을 다 알지 못해 셈하지 않았어요</p>}
      </div>
    </section>
  );
}
