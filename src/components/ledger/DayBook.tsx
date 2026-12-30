import { useMemo } from "react";
import { Retry } from "@/components/accounting/AccParts";
import { FilterPick } from "@/components/page/PageParts";
import { periodDays, periodLabel, periodView, type PeriodAccount } from "@/lib/bookViews";
import { BookBar, BookTable, bookExcel, bookSheet, printBook, useBalances, useBookPick, useChart, useFreshGl, type BookCol } from "./frame";
import { HiddenNotes, Proof, proofText, useDrill } from "./books/parts";

type Row = { id: string; kind: "period" | "account"; t: string; code: string; name: string; dr: number; cr: number; ok?: boolean };
const acc = (t: string, a: PeriodAccount): Row => ({ id: `${t}|${a.code || a.keys[0]}`, kind: "account", t, code: a.code, name: a.name, dr: a.dr, cr: a.cr });

/**
 * 일계표·월계표: 날(달)마다 어느 계정에 얼마가 적혔는지. 날마다 차변과 대변이 같은지도 보인다.
 * 계정 줄을 누르면 그 날(달)의 그 계정 원장으로 내려간다.
 */
export function DayBook() {
  const pick = useBookPick(), fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { params, swap, go } = useDrill();
  const by = params.get("by") === "month" ? "month" : "day", how = params.get("how") === "sum" ? "sum" : "each";
  const bal = useBalances({ ...pick.args, by }, fresh.ready);
  const v = useMemo(() => (chart && bal.data ? periodView(chart, bal.data.rows) : undefined), [chart, bal.data]);
  const rows: Row[] | undefined = useMemo(() => v && (how === "sum" ? v.accounts.map((a) => acc("", a))
    : v.periods.flatMap((p) => [{ id: p.t, kind: "period" as const, t: p.t, code: "", name: periodLabel(p.t), dr: p.dr, cr: p.cr, ok: p.ok }, ...p.accounts.map((a) => acc(p.t, a))])), [v, how]);
  const unit = by === "day" ? "날" : "달", title = by === "day" ? "일계표" : "월계표";
  const cols: BookCol<Row>[] = useMemo(() => [
    { key: "code", head: "번호", width: "4.5rem", value: (r) => (r.kind === "account" ? r.code || "없음" : ""), card: "sub" },
    { key: "name", head: how === "sum" ? "계정과목" : by === "day" ? "날짜와 계정과목" : "달과 계정과목", grow: true, value: (r) => r.name, cell: (r) => (r.kind === "period" && r.ok === false ? <>{r.name}<span className="ml-2 text-xs font-semibold text-rose-600 dark:text-rose-400">차변과 대변이 달라요</span></> : r.name) },
    { key: "dr", head: "차변", num: true, width: "10rem", value: (r) => r.dr, foot: v?.dr ?? null },
    { key: "cr", head: "대변", num: true, width: "10rem", value: (r) => r.cr, foot: v?.cr ?? null },
  ], [v, how, unit, by]);
  const kind = (r: Row) => (r.kind === "period" ? ("group" as const) : undefined), indent = (r: Row) => (how === "each" && r.kind === "account" ? 1 : 0);
  const pairs = v ? [{ label: `기간 합계 (${v.periods.length}${by === "day" ? "일" : "달"})`, dr: v.dr, cr: v.cr }] : [];
  const top = { title, company: pick.companyName, period: pick.periodText };
  const book = { cols, rows: rows ?? [], kind, indent };
  const notes = v ? [proofText(pairs), ...(v.bad.length ? [`차변과 대변이 다른 ${unit}: ${v.bad.map(periodLabel).join(", ")}`] : [])] : [];
  const can = !!rows?.length;
  const open = (r: Row) => {
    const [f, t] = r.t ? periodDays(r.t) : [pick.from, pick.to], n = new URLSearchParams(pick.link("account", { acc: r.code }).split("?")[1]);
    n.set("from", f); n.set("to", t);
    go(`/books?${n}`, title);
  };

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (
    <div className="space-y-3">
      <BookBar pick={pick} onExcel={can ? () => bookExcel(`${title}_${pick.from}_${pick.to}`, [bookSheet(title, book, top)]) : undefined} onPrint={can ? () => void printBook({ ...top, sub: how === "sum" ? "계정마다 합계" : `${unit}마다`, notes, ...book }) : undefined}>
        <FilterPick label="묶는 단위" value={by} onChange={(x) => swap({ by: x === "month" ? "month" : null })} options={[{ value: "day", label: "일계표" }, { value: "month", label: "월계표" }]} />
        <FilterPick label="보는 방법" value={how} onChange={(x) => swap({ how: x === "sum" ? "sum" : null })} options={[{ value: "each", label: `${unit}마다` }, { value: "sum", label: "계정 합계" }]} />
      </BookBar>
      {v && v.periods.length > 0 && <Proof pairs={pairs} okText={`${unit}마다 차변과 대변이 같아요`} badText={`${v.bad.length ? `${v.bad.map(periodLabel).join(", ")}에 ` : ""}차변과 대변이 다른 전표가 있어요. 있으면 안 되는 일이라 숫자를 그대로 관리자에게 알려 주세요.`} />}
      {bal.data && <HiddenNotes hidden={bal.data.hidden} noCompany={bal.data.no_company} company={pick.company} />}
      <BookTable<Row> label={title} {...book} rows={rows} rowKey={(r) => r.id} loading={bal.isLoading || !fresh.ready || !chart} fetching={bal.isFetching} error={bal.error as Error | null} onRetry={() => void bal.refetch()}
        canOpen={(r) => r.kind === "account" && !!r.code} onOpen={open}
        empty={pick.startOn && pick.to < pick.startOn ? "장부를 시작하기 전 기간이에요." : `이 기간에는 전표가 없어요. ${by === "month" ? "기간을 「올해」로 넓히면 달마다 볼 수 있어요." : "기간을 바꿔 보세요."}`} />
    </div>
  );
}
