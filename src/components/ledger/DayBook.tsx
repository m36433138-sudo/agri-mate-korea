import { useMemo } from "react";
import { Note, Retry, Warn } from "@/components/accounting/AccParts";
import { FilterPick, SectionTabs } from "@/components/page/PageParts";
import { openingState, periodDays, periodLabel, periodView, type PeriodAccount } from "@/lib/bookViews";
import { CASH, crSum, dayFoot, daySheet, drSum, movedOnly, wholeMonths, type DayLine } from "@/lib/journalViews";
import { BookBar, BookTable, bookExcel, bookSheet, money, periodText, printBook, useBalances, useBookPick, useChart, useFreshGl, type BookCol, type BookPick } from "./frame";
import { JournalNotes, useJournal } from "./books/journalParts";
import { HiddenNotes, OpeningNote, Proof, proofText, useDrill } from "./books/parts";

type Tab = "day" | "month" | "each";
const TABS: { value: Tab; label: string }[] = [{ value: "day", label: "일계표" }, { value: "month", label: "월계표" }, { value: "each", label: "날짜별 합계" }];

/**
 * 일월계표. 일계표·월계표: 차변(계·대체·현금) | 계정과목 | 대변(현금·대체·계), 아래에 소계와 현금 잔고, 합계.
 * 월계표는 고른 기간을 달 단위로 넓혀서 본다. 「날짜별 합계」는 날마다 계정별 차변·대변을 이어 보는 예전 모습.
 */
export function DayBook() {
  const pick = useBookPick(), { params, swap } = useDrill();
  const by = params.get("by"), tab: Tab = by === "month" ? "month" : by === "each" ? "each" : "day";
  return (
    <div className="space-y-3">
      <SectionTabs label="일월계표 보기" value={tab} onChange={(t) => swap({ by: t === "day" ? null : t, how: null, unit: null })} options={TABS} />
      {tab === "each" ? <EachDay pick={pick} /> : <Sheet pick={pick} month={tab === "month"} />}
    </div>
  );
}

type Row = { id: string; kind: DayLine["kind"] | "sub" | "cash" | "total"; name: string; code?: string; drSum: number | null; drTr: number | null; drCash: number | null; crCash: number | null; crTr: number | null; crSum: number | null };
const line = (l: DayLine): Row => ({ id: l.id, kind: l.kind, name: l.kind === "class" ? `[ ${l.name} ]` : l.kind === "group" ? `< ${l.name} >` : l.name, code: l.code, drSum: drSum(l), drTr: l.drTr, drCash: l.drCash, crCash: l.crCash, crTr: l.crTr, crSum: crSum(l) });

function Sheet({ pick, month }: { pick: BookPick; month: boolean }) {
  const fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart(), { params, swap, go } = useDrill();
  const codesOn = params.get("codes") !== "0";
  const [from, to] = month ? wholeMonths(pick.from, pick.to) : [pick.from, pick.to], range = useMemo(() => ({ from, to }), [from, to]);
  const j = useJournal(pick, chart, fresh.ready, range);
  const cashKeys = useMemo(() => chart?.keysOf(CASH) ?? [], [chart]);
  const bal = useBalances({ ...pick.args, from, to, by: "account", keys: cashKeys }, fresh.ready && !!chart);
  const state = bal.data ? openingState(bal.data, pick.company, pick.branch) : null;
  const moved = useMemo(() => (j.list && bal.data ? movedOnly(j.list, bal.data.openings) : undefined), [j.list, bal.data]);
  const sheet = useMemo(() => (chart && moved ? daySheet(chart, moved) : undefined), [chart, moved]);
  const cash = useMemo(() => (bal.data ? bal.data.rows.reduce((s, r) => ({ open: s.open + r.open, dr: s.dr + r.dr, cr: s.cr + r.cr }), { open: 0, dr: 0, cr: 0 }) : null), [bal.data]);
  const foot = sheet && cash ? dayFoot(sheet, cash.open) : null;
  const word = month ? "금월" : "금일", prevWord = month ? "전월" : "전일", title = month ? "월계표" : "일계표";
  const rows: Row[] | undefined = useMemo(() => sheet && foot ? [
    ...sheet.lines.map(line),
    { id: "sub", kind: "sub" as const, name: `${word}소계`, drSum: drSum(sheet.sub), drTr: sheet.sub.drTr, drCash: sheet.sub.drCash, crCash: sheet.sub.crCash, crTr: sheet.sub.crTr, crSum: crSum(sheet.sub) },
    { id: "cash", kind: "cash" as const, name: `${word}잔고 / ${prevWord}잔고${state?.partial ? ` (${state.tag})` : ""}`, drSum: foot.now, drTr: null, drCash: null, crCash: null, crTr: null, crSum: foot.prev },
    { id: "total", kind: "total" as const, name: "합계", drSum: foot.dr, drTr: null, drCash: null, crCash: null, crTr: null, crSum: foot.cr },
  ] : undefined, [sheet, foot, word, prevWord, state]);
  const cols: BookCol<Row>[] = useMemo(() => [
    { key: "drSum", head: "계", group: "차변", num: true, width: "8rem", value: (r) => r.drSum },
    { key: "drTr", head: "대체", group: "차변", num: true, width: "8rem", value: (r) => r.drTr },
    { key: "drCash", head: "현금", group: "차변", num: true, width: "7.5rem", value: (r) => r.drCash },
    { key: "name", head: "계정과목", grow: true, align: "center", value: (r) => (codesOn && r.code ? `${r.code} ${r.name}` : r.name), card: "title" },
    { key: "crCash", head: "현금", group: "대변", num: true, width: "7.5rem", value: (r) => r.crCash },
    { key: "crTr", head: "대체", group: "대변", num: true, width: "8rem", value: (r) => r.crTr },
    { key: "crSum", head: "계", group: "대변", num: true, width: "8rem", value: (r) => r.crSum, card: "value" },
  ], [codesOn]);
  const kind = (r: Row) => (r.kind === "class" ? ("group" as const) : r.kind === "group" || r.kind === "sub" || r.kind === "cash" ? ("sub" as const) : r.kind === "total" ? ("total" as const) : undefined);
  const pairs = sheet && foot && cash ? [
    { label: "대체 (차변 대체 = 대변 대체)", dr: sheet.sub.drTr, cr: sheet.sub.crTr },
    { label: `합계 (소계 + ${word}잔고 = 소계 + ${prevWord}잔고)`, dr: foot.dr, cr: foot.cr },
  ] : [];
  // 현금 칸의 합은 현금 계정 원장(현금출납장)의 입금·출금과 같아야 한다
  const cashBad = !!sheet && !!cash && !j.cut && (sheet.cashIn !== cash.dr || sheet.cashOut !== cash.cr);
  const top = { title, company: pick.companyName, period: periodText(from, to) };
  const book = { cols, rows: rows ?? [], kind };
  const notes = [...(pairs.length ? [proofText(pairs)] : []), "현금 칸은 현금으로 주고받은 만큼, 대체 칸은 그 밖의 거래예요. 현금 계정은 줄로 나오지 않고 아래 잔고로 보여요.", ...(state?.partial ? [state.text] : [])];
  const can = !!sheet?.lines.length;
  const open = (r: Row) => { const n = new URLSearchParams(pick.link("account", { acc: r.code }).split("?")[1]); n.set("from", from); n.set("to", to); go(`/books?${n}`, title); };

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (
    <>
      <BookBar pick={pick} onExcel={can ? () => bookExcel(`${title}_${from}_${to}`, [bookSheet(title, book, top)]) : undefined} onPrint={can ? () => void printBook({ ...top, notes, landscape: true, ...book }) : undefined}>
        <FilterPick label="계정과목 코드" many value={codesOn ? "1" : "0"} onChange={(x) => swap({ codes: x === "0" ? "0" : null })} options={[{ value: "1", label: "코드 보기" }, { value: "0", label: "코드 감추기" }]} />
      </BookBar>
      {month && (from !== pick.from || to !== pick.to) && <Note>월계표는 달 단위로 봐요. 고른 기간을 {periodText(from, to)}로 넓혔어요.</Note>}
      {pairs.length > 0 && can && <Proof pairs={pairs} okText={`${title}의 차변과 대변이 맞아요`} badText="있으면 안 되는 일이에요. 화면을 새로 고쳐도 같으면 숫자를 그대로 관리자에게 알려 주세요." />}
      {cashBad && <Warn>현금 칸의 합(들어온 {money(sheet!.cashIn, "0")}, 나간 {money(sheet!.cashOut, "0")})이 현금출납장(입금 {money(cash!.dr, "0")}, 출금 {money(cash!.cr, "0")})과 달라요. 화면을 새로 고쳐도 같으면 관리자에게 알려 주세요.</Warn>}
      {state?.partial && <OpeningNote state={state} pick={pick} />}
      <JournalNotes j={j} pick={pick} />
      <BookTable<Row> label={title} {...book} rows={rows && can ? rows : rows && []} rowKey={(r) => r.id} loading={j.isLoading || bal.isLoading || !fresh.ready || !chart} fetching={j.isFetching || bal.isFetching} error={(j.error ?? bal.error) as Error | null} onRetry={() => { void j.refetch(); void bal.refetch(); }}
        canOpen={(r) => r.kind === "account" && !!r.code} onOpen={open}
        empty={pick.startOn && to < pick.startOn ? "장부를 시작하기 전 기간이에요." : "이 기간에는 전표가 없어요. 기간을 바꿔 보세요."} />
    </>
  );
}

type Each = { id: string; kind: "period" | "account"; t: string; code: string; name: string; dr: number; cr: number; ok?: boolean };
const acc = (t: string, a: PeriodAccount): Each => ({ id: `${t}|${a.code || a.keys[0]}`, kind: "account", t, code: a.code, name: a.name, dr: a.dr, cr: a.cr });

/** 날(달)마다 어느 계정에 얼마가 적혔는지 이어서 본다. 날마다 차변과 대변이 같은지도 보인다 */
function EachDay({ pick }: { pick: BookPick }) {
  const fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { params, swap, go } = useDrill();
  const by = params.get("unit") === "month" ? "month" : "day", how = params.get("how") === "sum" ? "sum" : "each";
  const bal = useBalances({ ...pick.args, by }, fresh.ready);
  const v = useMemo(() => (chart && bal.data ? periodView(chart, bal.data.rows) : undefined), [chart, bal.data]);
  const rows: Each[] | undefined = useMemo(() => v && (how === "sum" ? v.accounts.map((a) => acc("", a))
    : v.periods.flatMap((p) => [{ id: p.t, kind: "period" as const, t: p.t, code: "", name: periodLabel(p.t), dr: p.dr, cr: p.cr, ok: p.ok }, ...p.accounts.map((a) => acc(p.t, a))])), [v, how]);
  const unit = by === "day" ? "날" : "달", title = by === "day" ? "날짜별 합계" : "달별 합계";
  const cols: BookCol<Each>[] = useMemo(() => [
    { key: "code", head: "번호", width: "4.5rem", value: (r) => (r.kind === "account" ? r.code || "없음" : ""), card: "sub" },
    { key: "name", head: how === "sum" ? "계정과목" : by === "day" ? "날짜와 계정과목" : "달과 계정과목", grow: true, value: (r) => r.name, cell: (r) => (r.kind === "period" && r.ok === false ? <>{r.name}<span className="ml-2 text-xs font-semibold text-rose-600 dark:text-rose-400">차변과 대변이 달라요</span></> : r.name) },
    { key: "dr", head: "차변", num: true, width: "10rem", value: (r) => r.dr, foot: v?.dr ?? null },
    { key: "cr", head: "대변", num: true, width: "10rem", value: (r) => r.cr, foot: v?.cr ?? null },
  ], [v, how, by]);
  const kind = (r: Each) => (r.kind === "period" ? ("group" as const) : undefined), indent = (r: Each) => (how === "each" && r.kind === "account" ? 1 : 0);
  const pairs = v ? [{ label: `기간 합계 (${v.periods.length}${by === "day" ? "일" : "달"})`, dr: v.dr, cr: v.cr }] : [];
  const top = { title, company: pick.companyName, period: pick.periodText };
  const book = { cols, rows: rows ?? [], kind, indent };
  const notes = v ? [proofText(pairs), ...(v.bad.length ? [`차변과 대변이 다른 ${unit}: ${v.bad.map(periodLabel).join(", ")}`] : [])] : [];
  const can = !!rows?.length;
  const open = (r: Each) => {
    const [f, t] = r.t ? periodDays(r.t) : [pick.from, pick.to], n = new URLSearchParams(pick.link("account", { acc: r.code }).split("?")[1]);
    n.set("from", f); n.set("to", t);
    go(`/books?${n}`, "일월계표");
  };

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (
    <>
      <BookBar pick={pick} onExcel={can ? () => bookExcel(`${title}_${pick.from}_${pick.to}`, [bookSheet(title, book, top)]) : undefined} onPrint={can ? () => void printBook({ ...top, sub: how === "sum" ? "계정마다 합계" : `${unit}마다`, notes, ...book }) : undefined}>
        <FilterPick label="묶는 단위" value={by} onChange={(x) => swap({ unit: x === "month" ? "month" : null })} options={[{ value: "day", label: "날마다" }, { value: "month", label: "달마다" }]} />
        <FilterPick label="보는 방법" value={how} onChange={(x) => swap({ how: x === "sum" ? "sum" : null })} options={[{ value: "each", label: `${unit}마다 나눠` }, { value: "sum", label: "계정 합계" }]} />
      </BookBar>
      {v && v.periods.length > 0 && <Proof pairs={pairs} okText={`${unit}마다 차변과 대변이 같아요`} badText={`${v.bad.length ? `${v.bad.map(periodLabel).join(", ")}에 ` : ""}차변과 대변이 다른 전표가 있어요. 있으면 안 되는 일이라 숫자를 그대로 관리자에게 알려 주세요.`} />}
      {bal.data && <HiddenNotes hidden={bal.data.hidden} noCompany={bal.data.no_company} company={pick.company} />}
      <BookTable<Each> label={title} {...book} rows={rows} rowKey={(r) => r.id} loading={bal.isLoading || !fresh.ready || !chart} fetching={bal.isFetching} error={bal.error as Error | null} onRetry={() => void bal.refetch()}
        canOpen={(r) => r.kind === "account" && !!r.code} onOpen={open}
        empty={pick.startOn && pick.to < pick.startOn ? "장부를 시작하기 전 기간이에요." : `이 기간에는 전표가 없어요. ${by === "month" ? "기간을 「올해」로 넓히면 달마다 볼 수 있어요." : "기간을 바꿔 보세요."}`} />
    </>
  );
}
