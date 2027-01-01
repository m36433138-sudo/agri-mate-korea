import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Note } from "@/components/accounting/AccParts";
import { FreshLine } from "@/components/books/BooksParts";
import { useAccounts, useGlSums } from "@/components/books/booksData";
import { Segmented } from "@/components/page/PageParts";
import { monthsOf } from "@/lib/profitLoss";
import { bucketsOf, buildIs, buildIsBuckets, cellOf, costState, isMonthRows, monthCostUnknown, monthYearAgo, openPlUse, yoyRows, type BucketUnit, type YoyRow } from "@/lib/statements";
import { BookBar, BookShell, BookTable, Money, bookExcel, bookSheet, lastYear, printBook, useBalances, useBookPick, useChart, useFreshGl, useGlStatus, type BookCol } from "./frame";
import { AmountCell, canOpenRow, EmptyGuide, LabelCell, MissList, rowKind, StatementGuide } from "./statements/StatementParts";

const TABS: { value: string; label: string; unit: BucketUnit; yoy: boolean }[] = [
  { value: "month", label: "월별", unit: "month", yoy: false }, { value: "quarter", label: "분기별", unit: "quarter", yoy: false }, { value: "half", label: "반기별", unit: "half", yoy: false },
  { value: "month_yoy", label: "월별 전년대비", unit: "month", yoy: true }, { value: "quarter_yoy", label: "분기 전년대비", unit: "quarter", yoy: true }, { value: "half_yoy", label: "반기 전년대비", unit: "half", yoy: true },
];
const kindOf = (r: YoyRow) => (r.kind === "group" ? ("sub" as const) : rowKind(r));
const cellV = (r: YoyRow, v: number | null) => (v === null ? (r.kind === "line" ? "" : "모름") : v);
const Cell = ({ r, v, known = true }: { r: YoyRow; v: number | null; known?: boolean }) => (!known ? null : v === null ? <span className="text-muted-foreground">모름</span> : <Money v={v} tone="minus" />);

/**
 * 기간별손익계산서: 달·분기·반기마다 손익계산서를 나란히, 또는 지난해 같은 때와 나란히 본다.
 * 원가를 모르는 달이 든 칸은 이익을 「모름」으로 둔다. 기초 잔액에 든 누계는 달로 나눌 수 없어 넣지 않는다 (src/lib/statements.ts)
 */
export function PeriodProfit() {
  const pick = useBookPick("year"), nav = useNavigate(), [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.value === params.get("pv")) ?? TABS[0];
  const fresh = useFreshGl(), { data: status } = useGlStatus(fresh.ready), { chart, error: chartError, refetch: chartAgain } = useChart(), acc = useAccounts();
  const [wf, wt] = lastYear(pick.from, pick.to), scope = { ...(pick.args.company ? { company: pick.args.company } : {}), ...(pick.args.branch ? { branch: pick.args.branch } : {}) };
  const cur = useBalances({ ...pick.args, by: "month" }, fresh.ready), was = useBalances({ ...scope, from: wf, to: wt, by: "month" }, fresh.ready && tab.yoy);
  const sums = useGlSums(pick.from, pick.to, pick.company, pick.branch, fresh.ready), wasSums = useGlSums(wf, wt, pick.company, pick.branch, fresh.ready && tab.yoy);
  const who = useMemo(() => ({ company: !!pick.company && pick.company !== "none", branch: !!pick.branch }), [pick.company, pick.branch]);
  const months = useMemo(() => monthsOf(pick.from, pick.to), [pick.from, pick.to]), buckets = useMemo(() => bucketsOf(months, tab.unit), [months, tab.unit]);
  const made = useMemo(() => {
    if (!cur.data || !chart || !sums.data || !acc.data) return null;
    const moves = { ...cur.data, rows: cur.data.rows.filter((r) => !!r.t) }, cost = costState(sums.data, acc.data, cur.data, pick.today, who);
    const total = buildIs(moves, chart, { moveOnly: true, costUnknown: cost.unknown, partial: cost.partial, branch: who.branch });
    return { total, rows: isMonthRows(total, buildIsBuckets(cur.data, chart, buckets, monthCostUnknown(sums.data, acc.data))), openPl: openPlUse(cur.data) !== "none" };
  }, [cur.data, chart, sums.data, acc.data, pick.today, who, buckets]);
  const old = useMemo(() => {
    if (!tab.yoy || !was.data || !chart || !wasSums.data || !acc.data) return null;
    const moves = { ...was.data, rows: was.data.rows.filter((r) => !!r.t) }, cost = costState(wasSums.data, acc.data, was.data, pick.today, who);
    const total = buildIs(moves, chart, { moveOnly: true, costUnknown: cost.unknown });
    const has = moves.rows.length > 0;
    return { has, rows: isMonthRows(total, buildIsBuckets(was.data, chart, buckets.map((b) => ({ ...b, months: b.months.map(monthYearAgo) })), monthCostUnknown(wasSums.data, acc.data))) };
  }, [tab.yoy, was.data, chart, wasSums.data, acc.data, pick.today, who, buckets]);
  const rows = useMemo(() => (made && (!tab.yoy || old) ? yoyRows(made.rows, tab.yoy && old?.has ? old.rows : null) : undefined), [made, old, tab.yoy]);
  const yoy = tab.yoy && !!old?.has;
  const cols = useMemo((): BookCol<YoyRow>[] => {
    const label: BookCol<YoyRow> = { key: "label", head: "과목", grow: true, width: "14rem", value: (r) => `${r.no ? `${r.no} ` : ""}${r.code ? `${r.code} ` : ""}${r.label}`, cell: (r) => <LabelCell r={{ ...r, hint: undefined }} /> };
    const sum: BookCol<YoyRow> = { key: "sum", head: yoy ? "당기" : "합계", group: yoy ? "합계" : undefined, num: true, width: "8rem", card: "main", value: (r) => cellOf(r), cell: (r) => <AmountCell r={r} v={r.value} /> };
    const wasSum: BookCol<YoyRow> = { key: "wsum", head: "전기", group: "합계", num: true, width: "8rem", card: "value", value: (r) => cellV(r, r.wasSum), cell: (r) => <Cell r={r} v={r.wasSum} /> };
    const per = buckets.flatMap((b, i): BookCol<YoyRow>[] => [
      ...(yoy ? [{ key: `w${b.id}`, head: "전기", group: b.label, num: true, width: "6.5rem", card: "hide" as const, value: (r: YoyRow) => cellV(r, r.w[i]), cell: (r: YoyRow) => <Cell r={r} v={r.w[i]} /> }] : []),
      { key: b.id, head: yoy ? "당기" : b.label, group: yoy ? b.label : undefined, num: true, width: yoy ? "6.5rem" : "6.25rem", card: "value", value: (r) => cellV(r, r.m[i]), cell: (r) => <Cell r={r} v={r.m[i]} /> },
    ]);
    return [label, ...(yoy ? [wasSum] : []), sum, ...per];
  }, [buckets, yoy]);
  const table = { cols, rows: rows ?? [], kind: kindOf, indent: (r: YoyRow) => (r.kind === "line" ? 1 : 0) };
  const top = { title: `기간별손익계산서 (${tab.label})`, company: pick.companyName, period: pick.periodText };
  const notes = [...(made?.total.misses.map((m) => m.text) ?? []), ...(made?.openPl ? ["기초 잔액에 든 수익과 비용은 1월부터의 누계라 달로 나눌 수 없어 이 표에는 넣지 않았어요. 손익계산서에서는 함께 보여요."] : []), ...(tab.yoy && old && !old.has ? ["지난해 같은 기간은 자료가 없어 견주지 못해요."] : [])];
  const error = (cur.error ?? sums.error ?? chartError ?? (tab.yoy ? was.error : null)) as Error | null;
  const t = made?.total;
  const guide = (
    <StatementGuide title="기간 합계" field={{ name: "기간별손익계산서", help: "달, 분기, 반기마다 손익을 나란히 봐요. 전년대비 탭은 지난해 같은 때를 옆에 붙여요. 계정 줄을 누르면 그 계정의 원장으로 내려가요." }}
      rows={t ? [{ label: "매출액", v: t.blocks.sales.total, strong: true }, { label: "매출총이익", v: t.steps.gross.value }, { label: "영업이익", v: t.steps.operating.value }, { label: "당기순이익", v: t.steps.net.value, strong: true }] : []} />
  );
  return (
    <BookShell guide={guide} bar={
      <BookBar pick={pick} onExcel={rows ? () => bookExcel(`기간별손익_${tab.label}_${pick.from}_${pick.to}`, [bookSheet(tab.label, table, top)]) : undefined} onPrint={rows ? () => printBook({ ...table, ...top, notes, landscape: true }) : undefined}>
        <Segmented label="보기" value={tab.value} onChange={(v) => setParams((p) => { const n = new URLSearchParams(p); if (v === "month") n.delete("pv"); else n.set("pv", v); return n; }, { replace: true })} options={TABS.map((t) => ({ value: t.value, label: t.label }))} className="max-md:h-11 md:h-9" />
      </BookBar>}
      notes={<>
      <FreshLine fresh={fresh} ranAt={status?.ran_at} />
      {made && <MissList list={made.total.misses} />}
      {notes.slice(made?.total.misses.length ?? 0).map((n) => <Note key={n}>{n}</Note>)}
      {made?.total.empty && !error && <EmptyGuide title="이 기간에는 적힌 수익과 비용이 없어요"><p>양식은 아래에 그대로 있어요. 판매, 매입, 지출을 전산에 적으면 달마다 저절로 채워져요.</p></EmptyGuide>}
      </>}>
      <BookTable<YoyRow> label="기간별손익계산서" {...table} rows={rows} rowKey={(r) => r.id} loading={!rows && !error} fetching={cur.isFetching || was.isFetching} error={error} onRetry={() => { void cur.refetch(); void sums.refetch(); void was.refetch(); chartAgain(); }}
        canOpen={canOpenRow} onOpen={(r) => nav(pick.link("account", { acc: r.code }))} maxHeight="none" />
      <p className="px-1 text-xs text-muted-foreground [word-break:keep-all]">부가세를 뺀 금액이에요. 「모름」은 그 칸에 산 값을 다 알지 못하는 달이 들어 있다는 뜻이에요. 계정 줄을 누르면 그 계정의 원장이 열려요.</p>
    </BookShell>
  );
}
