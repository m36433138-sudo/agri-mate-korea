import { useDeferredValue, useMemo, useRef, useState } from "react";
import { Retry } from "@/components/accounting/AccParts";
import { byAccount, endOf, natural, openingState, type AccLine } from "@/lib/bookViews";
import { AccountPick, BookBar, BookTable, Money, bookExcel, bookSheet, printBook, useBalances, useBookPick, useChart, useFreshGl, type BookCol, type BookRows } from "./frame";
import { LedgerLines, type LedgerExport } from "./books/LedgerLines";
import { Crumb, forPaper, HiddenNotes, OpeningNote, VoucherPop, useDrill } from "./books/parts";

/** 계정별 원장: 계정을 고르기 전에는 움직인 계정의 목록, 고르면 그 계정의 줄과 잔액. 줄을 누르면 전표 상세 */
export function AccountBook() {
  const pick = useBookPick(), fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { params, down, up, swap, from } = useDrill();
  const acc = params.get("acc") ?? "", partner = params.has("pn") ? params.get("pn")! : undefined;
  const [q, setQ] = useState(""), text = useDeferredValue(q.trim());
  const bal = useBalances({ ...pick.args, by: "account" }, fresh.ready);
  const state = bal.data ? openingState(bal.data, pick.company, pick.branch) : null;
  const account = acc && chart ? chart.accountOf(`acc:${acc}`) : null;
  const exp = useRef<LedgerExport | null>(null);

  const list = useMemo(() => (chart && bal.data ? byAccount(chart, bal.data.rows) : undefined), [chart, bal.data]);
  const shown = useMemo(() => { const t = text.replace(/\s/g, "").toLowerCase(); return list?.filter((a) => !t || a.code.startsWith(t) || a.name.toLowerCase().includes(t)); }, [list, text]);
  const partial = state?.partial ?? true, tag = state?.tag ?? "";
  const cols: BookCol<AccLine>[] = useMemo(() => [
    { key: "code", head: "번호", width: "4.5rem", value: (a) => a.code || "없음", card: "sub" },
    { key: "name", head: "계정과목", grow: true, value: (a) => a.name },
    { key: "group", head: "묶음", width: "8rem", value: (a) => a.group, card: "sub" },
    { key: "open", head: partial ? `기간 전 (${tag})` : "전기이월", num: true, width: "11rem", value: (a) => natural(a.open, a.cls) },
    { key: "dr", head: "차변", num: true, value: (a) => a.dr, foot: shown?.reduce((s, a) => s + a.dr, 0) ?? null },
    { key: "cr", head: "대변", num: true, value: (a) => a.cr, foot: shown?.reduce((s, a) => s + a.cr, 0) ?? null },
    { key: "end", head: partial ? `잔액 (${tag})` : "잔액", num: true, width: "11rem", value: (a) => natural(endOf(a), a.cls), cell: (a) => <Money v={natural(endOf(a), a.cls)} tone="minus" zero="0" />, card: "main" },
  ], [partial, tag, shown]);

  const top = { title: "계정별 원장", company: pick.companyName, period: pick.periodText };
  const sub = account ? `${account.code} ${account.name}${partner !== undefined ? ` · ${partner || "거래처 안 적힌 줄"}` : ""}${pick.branch ? ` · ${pick.branch === "none" ? "공통" : pick.branch}` : ""}` : "움직인 계정";
  const notes = () => [...(account ? exp.current?.notes ?? [] : ["잔액은 그 계정이 늘어나는 쪽으로 적었어요 (자산·비용은 차변 − 대변, 부채·자본·수익은 대변 − 차변)."]), ...(state ? [state.text] : [])];
  const emit = <Row,>(how: "excel" | "print", b: BookRows<Row>) => (how === "excel"
    ? bookExcel(`계정별원장_${account ? `${account.code}${account.name}_` : ""}${pick.from}_${pick.to}`, [bookSheet(account ? `${account.code} ${account.name}` : "계정", b, { ...top, period: `${top.period}  ${sub}` })])
    : printBook({ ...top, sub, notes: notes(), landscape: !!account, ...forPaper(b) }));
  const out = async (how: "excel" | "print") => { if (account) await emit(how, await exp.current!.rows()); else await emit(how, { cols, rows: shown ?? [] }); };
  const can = account ? true : !!shown?.length;

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (
    <div className="space-y-3">
      <BookBar pick={pick} search={{ value: q, onChange: setQ, placeholder: account ? "거래처, 적요, 금액" : "계정 번호나 이름" }} onExcel={can ? () => out("excel") : undefined} onPrint={can ? () => void out("print") : undefined}>
        <AccountPick chart={chart} value={acc} onChange={(code) => { setQ(""); swap({ acc: code || null, pn: null }); }} className="md:w-56" placeholder="계정 번호나 이름" />
      </BookBar>
      {state && <OpeningNote state={state} pick={pick} />}
      {account && chart ? <>
        <Crumb back={partner !== undefined ? "거래처 풀기" : from ? `${from}로` : "모든 계정"} onBack={() => { setQ(""); up(partner !== undefined ? ["pn"] : ["acc", "pn"]); }} title={<>{account.code} {account.name}{partner !== undefined && <span className="font-medium text-muted-foreground"> · {partner || "거래처 안 적힌 줄"}</span>}</>}
          sub={<>{account.group}{account.guess ? " (번호로 짐작한 묶음)" : ""} · {account.cls === "asset" || account.cls === "expense" ? "차변에 쌓이는 계정" : "대변에 쌓이는 계정이라 잔액을 대변 − 차변으로 적어요"}</>} />
        <LedgerLines key={`${account.code}|${partner ?? ""}`} pick={pick} chart={chart} account={account} partner={partner} q={text} partial={partial} tag={state?.tag ?? ""} ready={fresh.ready} label={`${account.code} ${account.name} 원장`} onExport={(x) => { exp.current = x; }}
          empty={text ? "찾는 말에 맞는 줄이 없어요." : "이 기간에는 이 계정에 적힌 줄이 없어요. 기간을 넓혀 보세요."} />
      </> : <>
        {bal.data && <HiddenNotes hidden={bal.data.hidden} noCompany={bal.data.no_company} company={pick.company} />}
        <BookTable<AccLine> label="움직인 계정" cols={cols} rows={shown} rowKey={(a) => a.code || a.keys[0]} loading={bal.isLoading || !fresh.ready || !chart} fetching={bal.isFetching} error={bal.error as Error | null} onRetry={() => void bal.refetch()}
          canOpen={(a) => !!a.code} onOpen={(a) => { setQ(""); down({ acc: a.code }); }}
          empty={text ? "찾는 말에 맞는 계정이 없어요." : pick.startOn && pick.to < pick.startOn ? "장부를 시작하기 전 기간이에요." : "이 기간에는 움직인 계정이 없어요. 위에서 계정을 바로 골라도 돼요."} />
      </>}
      <VoucherPop pick={pick} />
    </div>
  );
}
