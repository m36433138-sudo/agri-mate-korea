import { useDeferredValue, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Note, Retry } from "@/components/accounting/AccParts";
import { FilterChips, SectionTabs } from "@/components/page/PageParts";
import { Button } from "@/components/ui/button";
import { isDebit } from "@/lib/chart";
import { endOf, natural, NO_PARTNER, openingState, partnerAccounts, partnerLines, partnerNames, type AccLine, type PartnerLine } from "@/lib/bookViews";
import { cn } from "@/lib/utils";
import { AccountPick, BookBar, BookShell, BookTable, CodeRangeBox, GuidePanel, Money, SplitLines, bookExcel, bookSheet, inCodeRange, parseCodeRange, codeRangeText, printBook, useBalances, useBookPick, useChart, useFreshGl, type BookCol, type BookRows } from "./frame";
import { usePartnerCodes } from "./books/journalParts";
import { GUIDE } from "./books/guides";
import { LedgerLines, type LedgerExport } from "./books/LedgerLines";
import { Crumb, forPaper, HiddenNotes, OpeningNote, VoucherPop, useDrill } from "./books/parts";

/** 거래처가 붙는 계정들. 처음에는 외상매출금 */
const QUICK = ["108", "251", "120", "253", "131", "259"];
type Tab = "bal" | "detail" | "all" | "alldetail";
const TABS: { value: Tab; label: string }[] = [{ value: "bal", label: "잔액" }, { value: "detail", label: "내용" }, { value: "all", label: "총괄잔액" }, { value: "alldetail", label: "총괄내용" }];
const nameOf = (p: string) => p || NO_PARTNER;

/**
 * 거래처원장. 잔액: 계정 하나의 거래처마다 전기이월·차변·대변·잔액 → 거래처를 누르면 내용. 내용: 그 거래처의 줄, 앞뒤 거래처로 넘기기.
 * 총괄잔액: 거래처 하나의 계정마다 잔액 → 계정을 누르면 총괄내용. 총괄내용: 그 거래처의 모든 계정 줄을 거래가 일어난 차례로.
 */
export function PartnerBook() {
  const pick = useBookPick(), fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { params, swap } = useDrill(), codes = usePartnerCodes();
  const partner = params.has("pn") ? params.get("pn")! : undefined;
  // 예전 주소(?tab=partner&acc=108&pn=고객가)는 「내용」으로 연다
  const tab: Tab = (TABS.find((t) => t.value === params.get("pt"))?.value) ?? (partner !== undefined ? "detail" : "bal"), whole = tab === "all" || tab === "alldetail";
  const acc = params.get("acc") || "108", range = parseCodeRange(params.get("ar") ?? "");
  const [q, setQ] = useState(""), text = useDeferredValue(q.trim()), [at, setAt] = useState<string | null>(null);
  const account = chart?.accountOf(`acc:${acc}`), keys = useMemo(() => chart?.keysOf(acc) ?? [], [chart, acc]);
  const bal = useBalances({ ...pick.args, by: "partner", ...(whole ? {} : { keys }) }, fresh.ready && !!chart);
  const state = bal.data ? openingState(bal.data, pick.company, pick.branch) : null, partial = state?.partial ?? true, tag = state?.tag ?? "";
  const cls = account?.cls ?? "asset";
  const listing = tab === "bal" || (tab === "detail" && partner === undefined);
  const view = useMemo(() => (bal.data && !whole ? partnerLines(bal.data.rows, cls, { q: listing ? text : "" }) : undefined), [bal.data, cls, text, listing, whole]);
  const names = useMemo(() => (bal.data && whole ? partnerNames(bal.data.rows, tab === "all" ? text : "") : undefined), [bal.data, whole, tab, text]);
  const inRange = useMemo(() => (range ? (code: string) => inCodeRange(code, range) : undefined), [range]);
  const accs = useMemo(() => (chart && bal.data && whole && partner !== undefined ? partnerAccounts(chart, bal.data.rows, partner || null, inRange) : undefined), [chart, bal.data, whole, partner, inRange]);
  const exp = useRef<LedgerExport | null>(null);
  const filtered = !!text && listing;
  const openHead = partial ? `전기(월)이월 (${tag})` : "전기(월)이월", endHead = partial ? `잔액 (${tag})` : "잔액";
  const cols: BookCol<PartnerLine>[] = useMemo(() => [
    { key: "code", head: "Code", width: "4rem", value: (l) => codes.text(l.p), card: "hide" },
    { key: "name", head: "거래처", grow: true, value: (l) => l.name, cell: (l) => (l.p ? l.name : <span className="text-muted-foreground">{l.name}</span>) },
    { key: "open", head: openHead, num: true, width: "11rem", value: (l) => l.open, foot: filtered ? undefined : view?.total.open ?? null },
    { key: "dr", head: "차변", num: true, value: (l) => l.dr, foot: filtered ? undefined : view?.total.dr ?? null },
    { key: "cr", head: "대변", num: true, value: (l) => l.cr, foot: filtered ? undefined : view?.total.cr ?? null },
    { key: "end", head: endHead, num: true, width: "11rem", value: (l) => l.end, cell: (l) => <Money v={l.end} tone="minus" zero="0" />, foot: filtered ? undefined : view?.total.end ?? null, card: "main" },
  ], [openHead, endHead, view, filtered, codes]);
  const accCols: BookCol<AccLine>[] = useMemo(() => [
    { key: "code", head: "Code", width: "3.75rem", value: (a) => a.code || "없음", card: "sub" },
    { key: "name", head: "계정과목", grow: true, value: (a) => a.name },
    { key: "open", head: openHead, num: true, width: "10rem", value: (a) => natural(a.open, a.cls) },
    { key: "dr", head: "차변", num: true, value: (a) => a.dr, foot: accs?.reduce((s, a) => s + a.dr, 0) ?? null },
    { key: "cr", head: "대변", num: true, value: (a) => a.cr, foot: accs?.reduce((s, a) => s + a.cr, 0) ?? null },
    { key: "end", head: endHead, num: true, width: "10rem", value: (a) => natural(endOf(a), a.cls), cell: (a) => <Money v={natural(endOf(a), a.cls)} tone="minus" zero="0" />, card: "main" },
  ], [openHead, endHead, accs]);
  const nameCols: BookCol<{ p: string | null; name: string }>[] = useMemo(() => [
    { key: "code", head: "Code", width: "4rem", value: (l) => codes.text(l.p), card: "hide" },
    { key: "name", head: "거래처", grow: true, value: (l) => l.name },
  ], [codes]);
  const chips = useMemo(() => (chart ? [...new Set([...QUICK, acc])].map((c) => ({ value: c, label: chart.byCode.get(c)?.name ?? c })) : []), [chart, acc]);
  // 내용에서 앞뒤 거래처로
  const order = view?.lines.map((l) => l.p ?? "") ?? [], idx = partner !== undefined ? order.indexOf(partner) : -1;
  const move = (n: number) => { const next = order[idx + n]; if (next !== undefined) { setAt(null); swap({ pn: next }); } };
  const setTab = (t: Tab) => { setQ(""); setAt(null); swap({ pt: t === "bal" ? null : t, ...(t === "bal" ? { pn: null } : {}) }); };

  const title = `거래처원장 (${TABS.find((t) => t.value === tab)!.label})`, top = { title, company: pick.companyName, period: pick.periodText };
  const side = isDebit(cls) ? "잔액 = 차변 − 대변 (받을 돈·가진 것)" : "잔액 = 대변 − 차변 (줄 돈·맡은 것)";
  const sub = [whole ? (range ? `계정 ${codeRangeText(range)}` : "모든 계정") : `${acc} ${account?.name ?? ""}`, partner !== undefined && !listing ? nameOf(partner) : "", pick.branch ? (pick.branch === "none" ? "공통" : pick.branch) : ""].filter(Boolean).join(" · ");
  const emit = <Row,>(how: "excel" | "print", b: BookRows<Row>, notes: string[]) => (how === "excel"
    ? bookExcel(`거래처원장_${TABS.find((t) => t.value === tab)!.label}_${pick.from}_${pick.to}`, [bookSheet(title.slice(0, 28), b, { ...top, period: `${top.period}  ${sub}` })])
    : printBook({ ...top, sub, notes: [...notes, ...(state ? [state.text] : [])], ...forPaper(b) }));
  const lines = (tab === "detail" || tab === "alldetail") && partner !== undefined;
  const out = async (how: "excel" | "print") => {
    if (lines) await emit(how, await exp.current!.rows(), exp.current!.notes);
    else if (tab === "all") await emit(how, { cols: accCols, rows: accs ?? [] }, ["잔액은 그 계정이 늘어나는 쪽으로 적었어요 (자산·비용은 차변 − 대변, 부채·자본·수익은 대변 − 차변)."]);
    else await emit(how, { cols, rows: view?.lines ?? [], footLabel: `합계 (거래처 ${view?.all ?? 0}곳)` }, [side, ...(filtered ? [`찾는 말 「${text}」에 걸린 거래처만 담았어요.`] : [])]);
  };
  const can = lines || (tab === "all" ? !!accs?.length : !!view?.lines.length);
  const loading = bal.isLoading || !fresh.ready || !chart;

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (<div className="space-y-2">
    <SectionTabs label="거래처원장 보기" value={tab} onChange={setTab} options={TABS} />
    <BookShell
      bar={<BookBar pick={pick} search={{ value: q, onChange: setQ, placeholder: lines ? "적요, 금액" : "거래처 이름" }} onExcel={can ? () => out("excel") : undefined} onPrint={can ? () => void out("print") : undefined}>
        {whole ? <CodeRangeBox kind="account" chart={chart} value={range} onChange={(r) => swap({ ar: r ? codeRangeText(r) : null })} />
          : <AccountPick chart={chart} value={acc} onChange={(code) => { if (code) { setQ(""); setAt(null); swap({ acc: code, ...(tab === "bal" ? { pn: null } : {}) }); } }} className="md:w-56" label="계정과목" />}
      </BookBar>}
      notes={<>
        {!whole && listing && <FilterChips label="자주 보는 계정" value={acc} onChange={(v) => { setQ(""); swap({ acc: v }); }} options={chips} />}
        {state?.partial && <OpeningNote state={state} pick={pick} />}
        {bal.data && <HiddenNotes hidden={bal.data.hidden} company={pick.company} />}
      </>}
      split={lines ? <SplitLines id={at} onClose={() => setAt(null)} onChanged={() => setAt(null)} /> : undefined}
      guide={<GuidePanel field={GUIDE.partner} chart={chart} partner={partner || null} />}>
      {!whole && listing && <>
        <Note>{tab === "detail" ? "거래처를 누르면 그 거래처의 줄이 나와요. " : ""}{acc} {account?.name} 계정에 적힌 돈을 거래처마다 모았어요. {side}. 통장처럼 거래처가 없는 줄은 「{NO_PARTNER}」에 모여요.</Note>
        <BookTable<PartnerLine> label="거래처마다 잔액" cols={cols} rows={view?.lines} rowKey={(l) => l.p ?? ""} loading={loading} fetching={bal.isFetching} error={bal.error as Error | null} onRetry={() => void bal.refetch()}
          onOpen={(l) => { setQ(""); swap({ pt: "detail", acc, pn: l.p ?? "" }); }} footLabel={`합계 (거래처 ${view?.all ?? 0}곳)`}
          empty={filtered ? "찾는 말에 맞는 거래처가 없어요." : "이 기간까지 이 계정에 적힌 돈이 없어요. 위에서 다른 계정을 골라 보세요."} />
      </>}
      {tab === "detail" && partner !== undefined && chart && account && <>
        <Crumb back="거래처 목록" onBack={() => { setQ(""); setAt(null); swap({ pn: null }); }} title={nameOf(partner)} sub={<>{codes.text(partner) ? `${codes.text(partner)} · ` : ""}{acc} {account.name} · {side}</>}>
          <div className="flex items-center gap-1">
            <Button type="button" variant="outline" size="icon" aria-label="앞 거래처" disabled={idx <= 0} onClick={() => move(-1)} className="h-9 w-9 bg-card"><ChevronLeft className="h-4 w-4" /></Button>
            <span className="min-w-12 text-center text-xs tabular-nums text-muted-foreground">{idx >= 0 ? `${idx + 1} / ${order.length}` : ""}</span>
            <Button type="button" variant="outline" size="icon" aria-label="다음 거래처" disabled={idx < 0 || idx >= order.length - 1} onClick={() => move(1)} className="h-9 w-9 bg-card"><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </Crumb>
        <LedgerLines key={`${acc}|${partner}`} pick={pick} chart={chart} account={account} partner={partner} q={text} partial={partial} tag={tag} ready={fresh.ready} label={`${nameOf(partner)} ${account.name} 원장`} onExport={(x) => { exp.current = x; }}
          onPick={setAt} current={at} empty={text ? "찾는 말에 맞는 줄이 없어요." : "이 기간에는 이 거래처의 줄이 없어요. 기간을 넓혀 보세요."} />
      </>}
      {whole && <div className="grid items-start gap-3 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className={cn(partner !== undefined && "max-lg:hidden")}>
          <BookTable<{ p: string | null; name: string }> label="거래처 목록" cols={nameCols} rows={names} rowKey={(l) => l.p ?? ""} current={partner ?? null} loading={loading} fetching={bal.isFetching} error={bal.error as Error | null} onRetry={() => void bal.refetch()}
            onOpen={(l) => { setAt(null); swap({ pn: l.p ?? "" }); }} empty={text ? "찾는 말에 맞는 거래처가 없어요." : "이 기간까지 거래처가 적힌 줄이 없어요."} />
        </div>
        <div className={cn("min-w-0 space-y-3", partner === undefined && "max-lg:hidden")}>
          {partner === undefined ? <div className="rounded-xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">왼쪽에서 거래처를 고르면 {tab === "all" ? "계정마다 잔액이" : "모든 계정의 줄이 거래 차례로"} 나와요.</div> : <>
            <div className="lg:hidden"><Crumb back="거래처 목록" onBack={() => { setAt(null); swap({ pn: null }); }} title={nameOf(partner)} /></div>
            <p className="hidden text-sm font-semibold lg:block">{codes.text(partner) && <span className="tabular-nums text-muted-foreground">{codes.text(partner)} </span>}{nameOf(partner)}</p>
            {tab === "all" ? <BookTable<AccLine> label={`${nameOf(partner)} 계정마다 잔액`} cols={accCols} rows={accs} rowKey={(a) => a.code || a.keys[0]} loading={loading} fetching={bal.isFetching}
              canOpen={(a) => !!a.code} onOpen={(a) => swap({ pt: "alldetail", ar: a.code })} empty="이 거래처는 이 기간까지 적힌 줄이 없어요. 계정 구간을 지워 보세요." />
              : chart && <LedgerLines key={`all|${partner}|${codeRangeText(range)}`} pick={pick} chart={chart} partner={partner} q={text} partial={partial} tag={tag} ready={fresh.ready} label={`${nameOf(partner)} 총괄내용`} onExport={(x) => { exp.current = x; }}
                stats={false} onPick={setAt} current={at} keysOnly={inRange} empty={text ? "찾는 말에 맞는 줄이 없어요." : "이 기간에는 이 거래처의 줄이 없어요. 기간을 넓혀 보세요."} />}
          </>}
        </div>
      </div>}
      <VoucherPop pick={pick} />
    </BookShell>
  </div>);
}
