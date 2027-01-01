import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { Note, Retry, Tile, Warn } from "@/components/accounting/AccParts";
import { FilterPick } from "@/components/page/PageParts";
import { SRC_LABEL, addDays, dailyView, flowLink, md, missingText, moveSummary, moveTime, staleText, weekOut, weekday, type FundFlow, type FundMove, type MoveSum } from "@/lib/funds";
import { BookBar, BookShell, BookTable, GuidePanel, GuideSection, Money, bookExcel, bookSheet, money, useBookPick, type BookCol, type RowKind } from "./frame";
import { useFundDaily, useFundOutlook } from "./fund/fundData";
import { dailyHtml } from "./fund/fundPaper";
import { DayPick, fundError, useFundDay } from "./fund/parts";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";

type Item = "all" | "cash" | "bank" | "bill" | "loan";
const ITEMS: { value: Item; label: string }[] = [{ value: "all", label: "0. 전체" }, { value: "cash", label: "1. 현금" }, { value: "bank", label: "2. 보통예금" }, { value: "bill", label: "4. 지급어음" }, { value: "loan", label: "5. 차입금" }];
/** 자금항목 표의 한 줄. 어음·차입금은 그날 남은 금액만 안다 (전일·증감은 빈칸) */
type Row = { id: string; kind?: RowKind; sec: Exclude<Item, "all">; name: string; prev: number | null; in: number | null; out: number | null; bal: number | null; note: string; to?: string; unknown?: boolean };
const won = (v: number | null) => (v === null ? "모름" : `${money(v, "0")}원`);

/**
 * 일일자금명세(경리일보): 그날 현금·예금의 전일잔액·입금·출금·당일잔액, 어음·차입금 잔액, 들고 난 줄, 앞으로 7일 나갈 돈.
 * 통장 잔액은 통장·자금 화면과 같은 값이고, 인쇄하면 결재 칸이 있는 A4 한 장이 된다. 앞날의 돈은 모두 예상이다.
 */
export function FundDaily() {
  const pick = useBookPick(), day = useFundDay(pick.today), nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const item = (ITEMS.find((i) => i.value === params.get("item"))?.value ?? "all") as Item, brief = params.get("how") === "sum";
  const swap = (k: string, v: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (v === null) n.delete(k); else n.set(k, v); return n; }, { replace: true });
  const q = useFundDaily(day.on);
  const v = useMemo(() => (q.data ? dailyView(q.data, { company: pick.company, branch: pick.branch }) : undefined), [q.data, pick.company, pick.branch]);
  // 오늘 것은 기한이 지난 것과 오늘 나갈 것까지 (자금계획과 같은 줄). 지난 날짜는 그날 다음 날부터 7일
  const soon = useFundOutlook(day.on, addDays(day.on, 7), day.isToday);
  const week = useMemo(() => weekOut((day.isToday ? soon.data?.rows : undefined) ?? q.data?.next7 ?? [], day.on), [q.data, soon.data, day.on, day.isToday]);

  const rows: Row[] | undefined = useMemo(() => {
    if (!v) return undefined;
    const out: Row[] = [], want = (s: Row["sec"]) => item === "all" || item === s;
    if (want("cash") && v.cash) {
      out.push({ id: "g-cash", kind: "group", sec: "cash", name: "현금 (지점 금고)", prev: null, in: null, out: null, bal: null, note: "" });
      for (const c of v.cash) out.push({ id: `c-${c.branch}`, sec: "cash", name: `${c.branch} 금고`, prev: c.prev, in: c.in, out: c.out, bal: c.bal, note: "현금 출납부", to: "/bank?tab=cash" });
      if (v.cashSum && v.cash.length > 1) out.push({ id: "s-cash", kind: "sub", sec: "cash", name: "현금 계", prev: v.cashSum.prev, in: v.cashSum.in, out: v.cashSum.out, bal: v.cashSum.balance, note: "" });
    }
    if (want("bank")) {
      out.push({ id: "g-bank", kind: "group", sec: "bank", name: "보통예금 (통장)", prev: null, in: null, out: null, bal: null, note: "" });
      for (const a of v.accounts) out.push({ id: `a-${a.id}`, sec: "bank", name: `${a.name}${a.masked ? ` ${a.masked}` : ""}`, prev: a.prev, in: a.in, out: a.out, bal: a.bal, unknown: a.bal === null, note: a.last_on ? `${md(a.last_on)} 거래까지` : "거래 없음", to: "/bank?tab=tx" });
      if (v.accounts.length > 1) out.push({ id: "s-bank", kind: "sub", sec: "bank", name: "예금 계", prev: v.bank.prev, in: v.bank.in, out: v.bank.out, bal: v.bank.balance, note: v.bankUnknown.length ? "모르는 통장 빼고" : "" });
    }
    if (item === "all") out.push({ id: "t-money", kind: "total", sec: "bank", name: v.cashSum ? "현금과 예금 합계" : "예금 합계", prev: v.total.prev, in: v.total.in, out: v.total.out, bal: v.total.balance, note: "" });
    if (want("bill") && v.bills) {
      out.push({ id: "g-bill", kind: "group", sec: "bill", name: "지급어음 (얀마 어음, 남은 금액)", prev: null, in: null, out: null, bal: null, note: "" });
      for (const b of v.bills) out.push({ id: `b-${b.id}`, sec: "bill", name: `얀마 ${b.branch}`, prev: null, in: null, out: null, bal: b.left, note: b.due_on ? `만기 ${md(b.due_on)}${b.late ? " 지남" : ""}` : "만기 모름", to: "/purchases?tab=settle" });
      out.push({ id: "s-bill", kind: "sub", sec: "bill", name: `지급어음 계 (${v.bills.length}장)`, prev: null, in: null, out: null, bal: v.billSum, note: "" });
    }
    if (want("loan") && v.loans) {
      out.push({ id: "g-loan", kind: "group", sec: "loan", name: "차입금 (대출, 남은 원금)", prev: null, in: null, out: null, bal: null, note: "" });
      for (const l of v.loans) out.push({ id: `l-${l.id}`, sec: "loan", name: l.name, prev: null, in: null, out: null, bal: l.bal, note: l.maturity ? `만기 ${l.maturity.slice(2, 7).replace("-", ".")}` : "", to: `/bank?tab=loan&loan=${l.id}` });
      out.push({ id: "s-loan", kind: "sub", sec: "loan", name: `차입금 계 (${v.loans.length}건)`, prev: null, in: null, out: null, bal: v.loanSum, note: "" });
    }
    return out;
  }, [v, item]);
  const cols: BookCol<Row>[] = useMemo(() => [
    { key: "name", head: "자금항목과 계좌", grow: true, value: (r) => r.name },
    { key: "prev", head: "전일잔액", num: true, width: "8rem", value: (r) => r.prev, card: "value" },
    { key: "in", head: "당일증가", num: true, width: "7rem", value: (r) => r.in, card: "value" },
    { key: "out", head: "당일감소", num: true, width: "7rem", value: (r) => r.out, card: "value" },
    { key: "bal", head: "당일잔액", num: true, width: "8rem", value: (r) => (r.unknown ? "모름" : r.bal), cell: (r) => (r.kind === "group" ? null : <Money v={r.bal} unknown={r.unknown ? "모름" : ""} tone="minus" />), card: "main" },
    { key: "note", head: "비고", width: "7.5rem", value: (r) => r.note, card: "sub" },
  ], []);

  const moveCols: BookCol<FundMove & { i: number }>[] = useMemo(() => [
    { key: "at", head: "시각", width: "4rem", value: (m) => moveTime(m.at), card: "sub" },
    { key: "account", head: "통장·현금", width: "7rem", value: (m) => m.account, card: "sub" },
    { key: "party", head: "거래처(상대)", width: "9rem", value: (m) => m.party ?? "", card: "title" },
    { key: "memo", head: "적요", grow: true, value: (m) => m.memo ?? "", cell: (m) => <>{m.memo}{m.src === "bank" && !m.sorted && <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">정리 전</span>}</>, card: "sub" },
    { key: "in", head: "입금", num: true, width: "7.5rem", value: (m) => (m.dir === "in" ? m.amount : null), foot: v?.moveIn ?? null, card: "value" },
    { key: "out", head: "출금", num: true, width: "7.5rem", value: (m) => (m.dir === "out" ? m.amount : null), foot: v?.moveOut ?? null, card: "value" },
  ], [v]);
  const sums = useMemo(() => (v ? moveSummary(v.moves) : []), [v]);
  const sumCols: BookCol<MoveSum>[] = useMemo(() => [
    { key: "account", head: "통장·현금", width: "10rem", value: (s) => s.account, card: "sub" },
    { key: "party", head: "거래처(상대)", grow: true, value: (s) => s.party },
    { key: "n", head: "건수", width: "4.5rem", align: "right", value: (s) => `${s.n}건`, card: "sub" },
    { key: "in", head: "입금", num: true, value: (s) => (s.dir === "in" ? s.amount : null), foot: v?.moveIn ?? null, card: "value" },
    { key: "out", head: "출금", num: true, value: (s) => (s.dir === "out" ? s.amount : null), foot: v?.moveOut ?? null, card: "value" },
  ], [v]);
  const weekCols: BookCol<FundFlow & { late: boolean }>[] = useMemo(() => [
    { key: "on", head: "날짜", width: "7rem", value: (r) => `${md(r.on)}(${weekday(r.on)})${r.late ? " 지남" : ""}`, cell: (r) => <>{md(r.on)}({weekday(r.on)}){r.late && <span className="ml-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">지남</span>}</>, card: "sub" },
    { key: "src", head: "구분", width: "8rem", value: (r) => SRC_LABEL[r.src], card: "sub" },
    { key: "title", head: "내용", grow: true, value: (r) => r.title },
    { key: "amount", head: "나갈 돈", num: true, width: "9.5rem", value: (r) => r.amount, foot: week.total },
  ], [week.total]);

  const moveRows = useMemo(() => v?.moves.map((m, i) => ({ ...m, i })), [v]);
  const top = { title: "일일자금명세", company: pick.companyName, period: `${day.on.replace(/-/g, ".")} (${weekday(day.on)})` };
  const print = v && (() => printHtmlDocument(dailyHtml({ view: v, past: !day.isToday, company: pick.companyName, branch: pick.branch && pick.branch !== "none" ? pick.branch : undefined, sums: brief ? sums : undefined, week })));
  const excel = v && rows && (() => bookExcel(`경리일보_${day.on}`, [bookSheet("자금", { cols, rows, kind: (r) => r.kind }, top), brief ? bookSheet("들고 난 돈", { cols: sumCols, rows: sums }, top) : bookSheet("들고 난 돈", { cols: moveCols, rows: moveRows ?? [] }, top), bookSheet("7일 안 나갈 돈", { cols: weekCols, rows: week.rows }, top)]));
  const stale = v ? staleText(v) : null, missing = v ? missingText(v.missing) : null;

  if (q.error && !q.data) return <div className="space-y-3"><BookBar pick={pick} period="none"><DayPick day={day} today={pick.today} /></BookBar><Retry busy={q.isFetching} onRetry={() => void q.refetch()}>경리일보를 읽지 못했어요. {fundError(q.error as Error)}</Retry></div>;
  return (
    <BookShell
      actions={[{ key: "paper", label: "경리일보", icon: Printer, tone: "primary", onClick: () => print && print(), disabled: !print, why: "읽는 중이에요", hint: "F9" }]}
      more={[{ key: "plan", label: "자금계획 보기", onClick: () => nav(pick.link("plan")) }, { key: "deposits", label: "예적금·차입금·어음 보기", onClick: () => nav(pick.link("deposits")) }, { key: "bank", label: "통장 거래 내역 열기", onClick: () => nav("/bank?tab=tx") }, { key: "cash", label: "현금 출납부 열기", onClick: () => nav("/bank?tab=cash") }]}
      bar={<>
      <BookBar pick={pick} period="none" onExcel={excel || undefined} onPrint={print || undefined}>
        <DayPick day={day} today={pick.today} />
        <FilterPick<Item> many label="자금항목" value={item} onChange={(x) => swap("item", x === "all" ? null : x)} options={ITEMS} />
        <FilterPick label="일일거래구분" value={brief ? "sum" : "each"} onChange={(x) => swap("how", x === "sum" ? "sum" : null)} options={[{ value: "each", label: "0. 전체용" }, { value: "sum", label: "1. 요약용" }]} />
      </BookBar>
      </>}
      notes={<div className="space-y-2">
      {v && v.broken.length > 0 && <Warn>{v.broken.join(", ")}: 전일잔액에 입금을 더하고 출금을 뺀 값이 당일잔액과 달라요. 있으면 안 되는 일이라 숫자를 그대로 관리자에게 알려 주세요.</Warn>}
      {stale && <Warn>{stale}</Warn>}
      {v && v.gaps.length > 0 && <Warn>{v.gaps.join(", ")}: 은행이 찍어 준 잔액과 이어지지 않는 줄이 있어요. 통장·자금 화면에서 빠진 거래가 없는지 봐 주세요.</Warn>}
      {v && v.bankUnknown.length > 0 && <Note>{v.bankUnknown.join(", ")}은 이날 잔액을 몰라서(통장 기준일 전) 합계에 넣지 않았어요.</Note>}
      {missing && <Note>{missing}</Note>}
      {v && !day.isToday && (v.bills?.length || v.loans?.length) ? <Note>지난 날짜를 보고 있어요. 통장과 현금은 그날 잔액이고, 지급어음과 차입금은 그날이 아니라 지금 남은 금액이에요.</Note> : null}
      </div>}
      guide={<GuidePanel date={day.on} onDate={day.set}>
        <GuideSection title="경리일보 보는 법">
          <ul className="space-y-1.5 text-xs text-muted-foreground">
            <li>전일잔액에 당일증가를 더하고 당일감소를 빼면 당일잔액이에요.</li>
            <li>통장 잔액은 통장·자금 화면과 같은 값이에요. 문자나 엑셀로 거래가 들어와야 바뀌어요.</li>
            <li>「경리일보」를 누르면 결재 칸이 있는 A4 한 장으로 찍혀요.</li>
            <li>자금항목은 현금, 보통예금, 지급어음, 차입금이에요. 당좌예금, 받을어음, 정기예적금은 적는 화면이 없어 빠져 있어요.</li>
          </ul>
        </GuideSection>
      </GuidePanel>}>
      <div className="space-y-3">
      {v && (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Tile label={`${day.isToday ? "오늘" : md(day.on)} 가진 돈 (${v.cashSum ? "현금 + 예금" : "예금"})`} value={won(v.total.balance)} sub={`전날 ${won(v.total.prev)}`} />
          <Tile label="들어온 돈" value={won(v.total.in)} sub={`${v.moves.filter((m) => m.dir === "in").length}건`} valueTone="text-sky-700 dark:text-sky-300" />
          <Tile label="나간 돈" value={won(v.total.out)} sub={`${v.moves.filter((m) => m.dir === "out").length}건`} valueTone="text-rose-600 dark:text-rose-400" />
          <Tile label="7일 안에 나갈 돈 (예상)" value={won(week.total)} sub={`${week.rows.length}건${week.rows.some((r) => r.late) ? ", 기한 지난 것 있음" : ""}`} />
        </div>
      )}
      <BookTable<Row> label="일일자금명세" cols={cols} rows={rows} rowKey={(r) => r.id} kind={(r) => r.kind} indent={(r) => (r.kind ? 0 : 1)} loading={q.isLoading} fetching={q.isFetching} error={q.error as Error | null} onRetry={() => void q.refetch()}
        canOpen={(r) => !!r.to} onOpen={(r) => r.to && nav(r.to)} maxHeight="none" empty="이 자금항목에는 줄이 없어요." />
      <h2 className="pt-1 text-sm font-bold">일일거래 <span className="font-normal text-muted-foreground">{day.isToday ? "오늘" : md(day.on)} 들고 난 돈{v ? ` ${v.moves.length}건` : ""}</span></h2>
      {v && v.unsorted > 0 && <Note>통장 줄 {v.unsorted}건은 아직 무슨 돈인지 정리하지 않았어요. 통장·자금 화면에서 정리하면 장부에도 들어가요.</Note>}
      {v && v.hidden > 0 && <Note>급여라서 가린 통장 줄이 {v.hidden}건 있어요. 목록에는 없고 잔액에는 들어 있어요.</Note>}
      {brief
        ? <BookTable<MoveSum> label="일일거래 요약" cols={sumCols} rows={v ? sums : undefined} rowKey={(s) => s.key} loading={q.isLoading} maxHeight="none" empty="이날 들고 난 돈이 없어요." />
        : <BookTable<FundMove & { i: number }> label="일일거래" cols={moveCols} rows={moveRows} rowKey={(m) => String(m.i)} loading={q.isLoading} maxHeight="none" empty={`이날 들고 난 돈이 없어요.${v && v.stale.length ? " 통장 거래가 아직 안 들어온 것일 수도 있어요." : ""}`} />}
      <h2 className="pt-1 text-sm font-bold">앞으로 7일 안에 나갈 돈 <span className="font-normal text-muted-foreground">예상</span></h2>
      <BookTable<FundFlow & { late: boolean }> label="7일 안에 나갈 돈" cols={weekCols} rows={v ? week.rows : undefined} rowKey={(r) => `${r.src}|${r.id}|${r.on}|${r.title}`} loading={q.isLoading} maxHeight="none"
        canOpen={() => true} onOpen={(r) => nav(flowLink(r) ?? pick.link("plan"))} empty="7일 안에 나가기로 적힌 돈이 없어요. 자금계획에 나갈 돈을 적어 두면 여기에 보여요." />
      <Note>나갈 돈은 적혀 있는 약속·기한·계획만 더한 예상이에요. 월급, 세금, 대출 만기 원금은 들어 있지 않아요.{week.inTotal > 0 ? ` 같은 7일에 들어오기로 한 돈은 ${money(week.inTotal)}원이에요.` : ""} 자세히는 「자금계획」에서 봐요.</Note>
      </div>
    </BookShell>
  );
}
