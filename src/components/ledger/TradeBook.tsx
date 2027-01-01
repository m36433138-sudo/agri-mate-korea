import { useDeferredValue, useMemo, useState } from "react";
import { Note, Warn } from "@/components/accounting/AccParts";
import { FilterPick, SectionTabs } from "@/components/page/PageParts";
import { biznoText, tradeBook, tradeByPartner, tradeByType, tradeList, type Trade, type TradeGroup, type TradeLine } from "@/lib/journalViews";
import type { TradeRow } from "@/lib/ledgerBooks";
import { tradeType, vatType } from "@/lib/vatTypes";
import { BookBar, BookShell, BookTable, GuidePanel, SplitLines, bookExcel, bookSheet, money, printBook, useBookPick, useChart, useFreshGl, type BookCol } from "./frame";
import { useTrades } from "./frame/bookData";
import { JOURNAL_MAX, usePartnerCodes, ymd } from "./books/journalParts";
import { GUIDE } from "./books/guides";
import { useDrill, VoucherPop } from "./books/parts";

type Side = "sale" | "buy";
type View = "list" | "type" | "partner";
const SIDE: Record<Side, string> = { sale: "매출", buy: "매입" };
/** gl_trades 의 줄 → 매입매출장의 줄. 유형 번호는 증빙을 보고 정한다 (vatTypes.tradeType). 신고할 증빙이 없는 매입은 번호 없이 남긴다 */
const toTrade = (r: TradeRow): Trade => { const t = tradeType(r); return { id: r.id, d: r.d, side: r.side, code: t.code ?? "", partner: r.partner, bizno: r.bizno, item: r.item ?? r.memo, supply: r.supply, vat: r.vat, total: r.total, source: r.source, e: r.e, sure: t.sure, why: t.why }; };
const typeName = (code: string) => (code ? vatType(code)?.name ?? code : "증빙 없음");

/**
 * 매입매출장: 부가세가 있는 거래(매입매출 전표)를 날짜 순으로, 달이 끝날 때 [월계], 분기·반기가 끝날 때 누계, 맨 끝에 [누계].
 * 판매·매입·지출 화면이 만든 전표와 매입매출전표입력에서 손으로 친 전표가 함께 나온다. 기능모음: 유형별 전표집계, 거래처별 집계.
 */
export function TradeBook() {
  const pick = useBookPick(), fresh = useFreshGl(), { chart } = useChart();
  const { params, swap } = useDrill(), codes = usePartnerCodes();
  const side: Side = params.get("ts") === "buy" ? "buy" : "sale", view: View = params.get("view") === "type" ? "type" : params.get("view") === "partner" ? "partner" : "list", code = params.get("vt") ?? "", eOnly = params.get("e") ?? "";
  const [q, setQ] = useState(""), text = useDeferredValue(q.trim()), [at, setAt] = useState<string | null>(null);
  const tr = useTrades({ ...pick.args, side: "all", limit: JOURNAL_MAX }, fresh.ready);
  const all = useMemo(() => tr.data?.rows.map(toTrade).sort((a, b) => a.d.localeCompare(b.d) || a.id.localeCompare(b.id)), [tr.data]);
  const mine = useMemo(() => (all ? tradeList(all, side) : undefined), [all, side]);
  const shown = useMemo(() => mine && tradeList(mine, side, code === "none" ? "" : code, text).filter((t) => (code !== "none" || !t.code) && (!eOnly || (eOnly === "1" ? t.e === true : t.e !== true))), [mine, side, code, text, eOnly]);
  const book = useMemo(() => (shown ? tradeBook(shown) : undefined), [shown]);
  const groups = useMemo(() => (shown && view !== "list" ? (view === "type" ? tradeByType(shown) : tradeByPartner(shown)) : undefined), [shown, view]);
  const types = useMemo(() => [...new Set((mine ?? []).map((t) => t.code))].sort(), [mine]);
  const unsure = shown?.filter((t) => t.sure === false).length ?? 0, knowsE = !!mine?.some((t) => t.e !== null && t.e !== undefined);
  const cut = !!tr.data && tr.data.rows.length < tr.data.n;
  const cols: BookCol<TradeLine>[] = useMemo(() => [
    { key: "type", head: "구분", width: "4.75rem", value: (r) => (r.kind === "line" ? `${typeName(r.code)}${r.sure === false ? " (확인 전)" : ""}` : SIDE[side]), cell: (r) => (r.kind === "line" ? <span title={r.why}>{typeName(r.code)}{r.sure === false && <span className="ml-1 text-[11px] text-amber-700 dark:text-amber-300">확인 전</span>}</span> : SIDE[side]), card: "sub" },
    { key: "d", head: "전표일자", width: "6rem", value: (r) => (r.kind === "line" ? ymd(r.d) : ""), card: "sub" },
    { key: "pc", head: "Code", width: "4rem", value: (r) => (r.kind === "line" ? codes.text(r.partner) : ""), card: "hide" },
    { key: "p", head: "거래처", width: "9rem", value: (r) => (r.kind === "line" ? r.partner ?? "" : r.label), card: "title" },
    { key: "biz", head: "사업자번호", width: "7.5rem", value: (r) => (r.kind === "line" ? biznoText(r.bizno) : ""), card: "sub" },
    { key: "item", head: "품명", grow: true, value: (r) => (r.kind === "line" ? r.item ?? r.source : `${r.n}건`), card: "sub" },
    { key: "supply", head: "공급가액", num: true, width: "8rem", value: (r) => r.supply, foot: book?.total.supply ?? null },
    { key: "vat", head: "부가세", num: true, width: "7rem", value: (r) => r.vat, foot: book?.total.vat ?? null },
    { key: "total", head: "합계", num: true, width: "8rem", value: (r) => r.total, foot: book?.total.total ?? null, card: "main" },
  ], [book, codes, side]);
  const gcols: BookCol<TradeGroup>[] = useMemo(() => [
    ...(view === "type" ? [{ key: "code", head: "유형", width: "3.5rem", value: (g: TradeGroup) => g.code || "-", card: "sub" as const }, { key: "name", head: "이름", grow: true, value: (g: TradeGroup) => `${typeName(g.code)}${vatType(g.code) ? ` (${vatType(g.code)!.say})` : ""}` }]
      : [{ key: "pc", head: "Code", width: "4rem", value: (g: TradeGroup) => codes.text(g.name), card: "hide" as const }, { key: "name", head: "거래처", grow: true, value: (g: TradeGroup) => g.name || "거래처 안 적힘" }, { key: "biz", head: "사업자번호", width: "7.5rem", value: (g: TradeGroup) => biznoText(g.code), card: "sub" as const }]),
    { key: "n", head: "건수", width: "4rem", align: "right", value: (g) => `${g.n}건`, card: "sub" },
    { key: "supply", head: "공급가액", num: true, width: "8.5rem", value: (g) => g.supply, foot: book?.total.supply ?? null },
    { key: "vat", head: "부가세", num: true, width: "7.5rem", value: (g) => g.vat, foot: book?.total.vat ?? null },
    { key: "total", head: "합계", num: true, width: "8.5rem", value: (g) => g.total, foot: book?.total.total ?? null, card: "main" },
  ], [view, book, codes]);
  const kind = (r: TradeLine) => (r.kind === "line" ? undefined : r.kind === "cum" ? ("total" as const) : ("sub" as const));
  const title = `매입매출장 (${SIDE[side]})`, top = { title, company: pick.companyName, period: pick.periodText };
  const sub = [view === "type" ? "유형별 전표집계" : view === "partner" ? "거래처별 집계" : "", code ? `유형 ${code === "none" ? "증빙 없음" : `${code} ${typeName(code)}`}` : "", eOnly ? (eOnly === "1" ? "전자 발급분" : "전자 아닌 것") : "", text ? `찾는 말 「${text}」` : ""].filter(Boolean).join(" · ");
  const notes = ["누계는 조회 기간 안에서 센 값이에요.", "부가세 신고는 세무사나 홈택스에서 해요. 이 장부는 신고 전에 맞춰 보는 자료예요.", ...(unsure ? [`유형이 「확인 전」인 거래 ${unsure}건: 세금계산서와 아직 맞춰 보지 않아 짐작한 유형이에요.`] : [])];
  const can = !!shown?.length;
  const out = (how: "excel" | "print") => {
    const b = view === "list" ? { cols, rows: book?.rows ?? [], kind, footLabel: `합계 (${book?.total.n ?? 0}건)` } : { cols: gcols, rows: groups ?? [], footLabel: `합계 (${book?.total.n ?? 0}건)` };
    return how === "excel" ? bookExcel(`매입매출장_${SIDE[side]}_${pick.from}_${pick.to}`, [bookSheet(title, b as never, { ...top, period: `${top.period}  ${sub}` })]) : printBook({ ...top, sub, notes, landscape: view === "list", ...(b as { cols: BookCol<unknown>[]; rows: unknown[] }) });
  };
  const empty = text || code || eOnly ? "조건에 맞는 거래가 없어요. 유형과 찾는 말을 지워 보세요." : pick.startOn && pick.to < pick.startOn ? "장부를 시작하기 전 기간이에요." : `이 기간에는 부가세가 있는 ${SIDE[side]} 거래가 없어요.`;

  return (<div className="space-y-2">
    <SectionTabs label="매입매출장 보기" value={side} onChange={(s) => { setAt(null); swap({ ts: s === "buy" ? "buy" : null, vt: null }); }} options={[{ value: "sale", label: "매출" }, { value: "buy", label: "매입" }]} />
    <BookShell
      more={[
        { key: "list", label: "전표마다 보기", onClick: () => swap({ view: null }), disabled: view === "list" },
        { key: "type", label: "유형별 전표집계", onClick: () => swap({ view: "type" }), disabled: view === "type" },
        { key: "partner", label: "거래처별 집계", onClick: () => swap({ view: "partner" }), disabled: view === "partner" },
        ...(knowsE ? [{ key: "e1", label: eOnly === "1" ? "전자세금: 모두 보기" : "전자세금: 전자 발급분만", onClick: () => swap({ e: eOnly === "1" ? null : "1" }) }, { key: "e0", label: eOnly === "0" ? "종이발행: 모두 보기" : "종이발행: 전자 아닌 것만", onClick: () => swap({ e: eOnly === "0" ? null : "0" }) }] : []),
      ]}
      bar={<BookBar pick={pick} search={{ value: q, onChange: setQ, placeholder: "거래처, 품명, 사업자번호, 금액" }} onExcel={can ? () => out("excel") : undefined} onPrint={can ? () => void out("print") : undefined}>
        <FilterPick label="유형" many value={code || "all"} onChange={(x) => swap({ vt: x === "all" ? null : x })} options={[{ value: "all", label: "유형 전체" }, ...types.map((c) => ({ value: c || "none", label: c ? `${c} ${typeName(c)}` : "증빙 없음" }))]} />
      </BookBar>}
      notes={<>
        {cut && <Warn>이 기간에는 거래가 {money(tr.data!.n)}건이라 앞의 {money(JOURNAL_MAX)}건만 읽었어요. 합계가 다가 아니니 기간을 줄여 주세요.</Warn>}
        {view !== "list" && <Note>{view === "type" ? "과세유형마다 건수와 금액을 모았어요." : "거래처마다 건수와 금액을 모았어요. 사업자번호가 같으면 한 거래처로 봐요."} 「기능모음 › 전표마다 보기」로 돌아가요.</Note>}
        {unsure > 0 && <Note>유형 옆에 「확인 전」이 붙은 거래가 {unsure}건 있어요. 홈택스 세금계산서와 아직 맞춰 보지 않아 짐작한 유형이에요. 세무·마감의 「세금계산서」에서 맞추면 정해져요.</Note>}
        {!!tr.data?.hidden && <Note>적은 사람의 급여 합계라 감춘 전표가 {tr.data.hidden}장 있어요.</Note>}
      </>}
      split={view === "list" ? <SplitLines id={at} onClose={() => setAt(null)} onChanged={() => setAt(null)} /> : undefined}
      guide={<GuidePanel field={GUIDE.tradebook} chart={chart} partner={(at && shown?.find((t) => t.id === at)?.partner) || null} />}>
      {view === "list"
        ? <BookTable<TradeLine> label={title} cols={cols} rows={book?.rows} rowKey={(r) => r.id} kind={kind} current={at} footLabel={`합계 (${book?.total.n ?? 0}건)`} loading={tr.isLoading || !fresh.ready} fetching={tr.isFetching} error={tr.error as Error | null} onRetry={() => void tr.refetch()}
          canOpen={(r) => r.kind === "line"} onOpen={(r) => setAt(r.id)} onCursor={(r) => { if (r?.kind === "line") setAt(r.id); }} empty={empty} />
        : <BookTable<TradeGroup> label={view === "type" ? "유형별 전표집계" : "거래처별 집계"} cols={gcols} rows={groups} rowKey={(g) => g.id} footLabel={`합계 (${book?.total.n ?? 0}건)`} loading={tr.isLoading || !fresh.ready} fetching={tr.isFetching} error={tr.error as Error | null} onRetry={() => void tr.refetch()}
          onOpen={(g) => (view === "type" ? swap({ view: null, vt: g.code || "none" }) : (setQ(g.name), swap({ view: null })))} empty={empty} />}
      <VoucherPop pick={pick} />
    </BookShell>
  </div>);
}
