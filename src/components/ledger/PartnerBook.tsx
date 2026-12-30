import { useDeferredValue, useMemo, useRef, useState } from "react";
import { Note, Retry } from "@/components/accounting/AccParts";
import { FilterChips } from "@/components/page/PageParts";
import { isDebit } from "@/lib/chart";
import { openingState, partnerLines, type PartnerLine } from "@/lib/bookViews";
import { AccountPick, BookBar, BookTable, Money, bookExcel, bookSheet, printBook, useBalances, useBookPick, useChart, useFreshGl, type BookCol, type BookRows } from "./frame";
import { LedgerLines, type LedgerExport } from "./books/LedgerLines";
import { Crumb, forPaper, HiddenNotes, OpeningNote, VoucherPop, useDrill } from "./books/parts";

/** 거래처가 붙는 계정들. 처음에는 외상매출금 */
const QUICK = ["108", "251", "120", "253", "131", "259"];

/** 거래처별 원장: 계정 하나를 골라 거래처마다 남은 잔액을 보고, 거래처를 누르면 그 줄, 줄을 누르면 전표 상세 */
export function PartnerBook() {
  const pick = useBookPick(), fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { params, down, up, swap } = useDrill();
  const acc = params.get("acc") || "108", partner = params.has("pn") ? params.get("pn")! : undefined;
  const [q, setQ] = useState(""), text = useDeferredValue(q.trim());
  const account = chart?.accountOf(`acc:${acc}`), keys = useMemo(() => chart?.keysOf(acc) ?? [], [chart, acc]);
  const bal = useBalances({ ...pick.args, by: "partner", keys }, fresh.ready && !!chart);
  const state = bal.data ? openingState(bal.data, pick.company, pick.branch) : null, partial = state?.partial ?? true, tag = state?.tag ?? "";
  const cls = account?.cls ?? "asset";
  const view = useMemo(() => (bal.data ? partnerLines(bal.data.rows, cls, { q: partner === undefined ? text : "" }) : undefined), [bal.data, cls, text, partner]);
  const exp = useRef<LedgerExport | null>(null);
  const filtered = !!text && partner === undefined;
  const cols: BookCol<PartnerLine>[] = useMemo(() => [
    { key: "name", head: "거래처", grow: true, value: (l) => l.name, cell: (l) => (l.p ? l.name : <span className="text-muted-foreground">{l.name}</span>) },
    { key: "open", head: partial ? `기간 전 (${tag})` : "전기이월", num: true, width: "11rem", value: (l) => l.open, foot: filtered ? undefined : view?.total.open ?? null },
    { key: "dr", head: "차변", num: true, value: (l) => l.dr, foot: filtered ? undefined : view?.total.dr ?? null },
    { key: "cr", head: "대변", num: true, value: (l) => l.cr, foot: filtered ? undefined : view?.total.cr ?? null },
    { key: "end", head: partial ? `잔액 (${tag})` : "잔액", num: true, width: "11rem", value: (l) => l.end, cell: (l) => <Money v={l.end} tone="minus" zero="0" />, foot: filtered ? undefined : view?.total.end ?? null, card: "main" },
  ], [partial, tag, view, filtered]);
  const chips = useMemo(() => (chart ? [...new Set([...QUICK, acc])].map((c) => ({ value: c, label: chart.byCode.get(c)?.name ?? c })) : []), [chart, acc]);

  const top = { title: "거래처별 원장", company: pick.companyName, period: pick.periodText };
  const sub = `${acc} ${account?.name ?? ""}${partner !== undefined ? ` · ${partner || "거래처 안 적힌 줄"}` : ""}${pick.branch ? ` · ${pick.branch === "none" ? "공통" : pick.branch}` : ""}`;
  const side = isDebit(cls) ? "잔액 = 차변 − 대변 (받을 돈·가진 것)" : "잔액 = 대변 − 차변 (줄 돈·맡은 것)";
  const emit = <Row,>(how: "excel" | "print", b: BookRows<Row>, notes: string[]) => (how === "excel"
    ? bookExcel(`거래처별원장_${acc}${account?.name ?? ""}_${pick.from}_${pick.to}`, [bookSheet(partner !== undefined ? partner || "거래처 없음" : "거래처", b, { ...top, period: `${top.period}  ${sub}` })])
    : printBook({ ...top, sub, notes: [...notes, ...(state ? [state.text] : [])], landscape: partner !== undefined, ...forPaper(b) }));
  const out = async (how: "excel" | "print") => { if (partner !== undefined) await emit(how, await exp.current!.rows(), exp.current!.notes); else await emit(how, { cols, rows: view?.lines ?? [] }, [side, ...(filtered ? [`찾는 말 「${text}」에 걸린 거래처만 담았어요.`] : [])]); };
  const can = partner !== undefined || !!view?.lines.length;

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (
    <div className="space-y-3">
      <BookBar pick={pick} search={{ value: q, onChange: setQ, placeholder: partner !== undefined ? "적요, 금액" : "거래처 이름" }} onExcel={can ? () => out("excel") : undefined} onPrint={can ? () => void out("print") : undefined}>
        <AccountPick chart={chart} value={acc} onChange={(code) => { if (code) { setQ(""); swap({ acc: code, pn: null }); } }} className="md:w-56" label="계정과목" />
      </BookBar>
      {partner === undefined && <FilterChips label="자주 보는 계정" value={acc} onChange={(v) => { setQ(""); swap({ acc: v }); }} options={chips} />}
      {state && <OpeningNote state={state} pick={pick} />}
      {partner !== undefined && chart && account ? <>
        <Crumb back="모든 거래처" onBack={() => { setQ(""); up(["pn"]); }} title={partner || "거래처 안 적힌 줄"} sub={<>{acc} {account.name} · {side}</>} />
        <LedgerLines key={`${acc}|${partner}`} pick={pick} chart={chart} account={account} partner={partner} q={text} partial={partial} tag={state?.tag ?? ""} ready={fresh.ready} label={`${partner || "거래처 없음"} ${account.name} 원장`} onExport={(x) => { exp.current = x; }}
          empty={text ? "찾는 말에 맞는 줄이 없어요." : "이 기간에는 이 거래처의 줄이 없어요. 기간을 넓혀 보세요."} />
      </> : <>
        <Note>{acc} {account?.name} 계정에 적힌 돈을 거래처마다 모았어요. {side}. 전산이 만든 전표는 거래처가 전표에 하나라서, 통장처럼 거래처가 없는 줄은 「거래처 안 적힘」에 모여요.</Note>
        {bal.data && <HiddenNotes hidden={bal.data.hidden} company={pick.company} />}
        <BookTable<PartnerLine> label="거래처마다 잔액" cols={cols} rows={view?.lines} rowKey={(l) => l.p ?? ""} loading={bal.isLoading || !fresh.ready || !chart} fetching={bal.isFetching} error={bal.error as Error | null} onRetry={() => void bal.refetch()}
          onOpen={(l) => { setQ(""); down({ acc, pn: l.p ?? "" }); }} footLabel={`합계 (거래처 ${view?.all ?? 0}곳)`}
          empty={filtered ? "찾는 말에 맞는 거래처가 없어요." : "이 기간까지 이 계정에 적힌 돈이 없어요. 위에서 다른 계정을 골라 보세요."} />
      </>}
      <VoucherPop pick={pick} />
    </div>
  );
}
