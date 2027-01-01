import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Retry } from "@/components/accounting/AccParts";
import { byAccount, openingState } from "@/lib/bookViews";
import { cn } from "@/lib/utils";
import { AccountPick, BookBar, BookShell, GuidePanel, SplitLines, bookExcel, bookSheet, printBook, useBalances, useBookPick, useChart, useFreshGl, type BookRows } from "./frame";
import { AccountList } from "./books/AccountList";
import { usePartnerCodes } from "./books/journalParts";
import { GUIDE } from "./books/guides";
import { LedgerLines, type LedgerExport } from "./books/LedgerLines";
import { Crumb, forPaper, HiddenNotes, OpeningNote, VoucherPop, useDrill } from "./books/parts";

/**
 * 계정별원장: 왼쪽에서 계정을 고르면 오른쪽에 그 계정의 원장(전기이월, 줄, 월계·누계). 줄을 고르면 그 전표의 분개가 아래에 뜬다.
 * 다른 장부(시산표·일월계표·총계정원장)에서 내려오면 ?acc= 로 계정이 골라져 있다. ?pn= 은 그 거래처의 줄만.
 */
export function AccountBook() {
  const pick = useBookPick(), fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { params, up, swap, from } = useDrill(), codes = usePartnerCodes();
  const acc = params.get("acc") ?? "", partner = params.has("pn") ? params.get("pn")! : undefined;
  const [q, setQ] = useState(""), text = useDeferredValue(q.trim()), [at, setAt] = useState<string | null>(null);
  const bal = useBalances({ ...pick.args, by: "account" }, fresh.ready);
  const state = bal.data ? openingState(bal.data, pick.company, pick.branch) : null;
  const account = acc && chart ? chart.accountOf(`acc:${acc}`) : null;
  const exp = useRef<LedgerExport | null>(null);
  const list = useMemo(() => (chart && bal.data ? byAccount(chart, bal.data.rows).filter((a) => a.open || a.dr || a.cr) : undefined), [chart, bal.data]);
  const partial = state?.partial ?? true;

  const top = { title: "계정별원장", company: pick.companyName, period: pick.periodText };
  const sub = account ? `${account.code} ${account.name}${partner !== undefined ? ` · ${partner || "거래처 안 적힌 줄"}` : ""}${pick.branch ? ` · ${pick.branch === "none" ? "공통" : pick.branch}` : ""}` : "";
  const emit = <Row,>(how: "excel" | "print", b: BookRows<Row>) => (how === "excel"
    ? bookExcel(`계정별원장_${account!.code}${account!.name}_${pick.from}_${pick.to}`, [bookSheet(`${account!.code} ${account!.name}`, b, { ...top, period: `${top.period}  ${sub}` })])
    : printBook({ ...top, sub, notes: [...(exp.current?.notes ?? []), ...(state ? [state.text] : [])], ...forPaper(b) }));
  const out = account ? async (how: "excel" | "print") => emit(how, await exp.current!.rows()) : undefined;
  const choose = (code: string) => { setQ(""); setAt(null); swap({ acc: code || null, pn: null }); };

  // 넓은 화면에서는 목록의 첫 계정을 바로 보인다 (좁은 화면은 목록에서 고른다)
  const first = list?.find((a) => a.code)?.code;
  useEffect(() => { if (!acc && first && window.matchMedia?.("(min-width: 1024px)").matches) swap({ acc: first }); }, [acc, first]); // eslint-disable-line react-hooks/exhaustive-deps -- swap 은 주소가 바뀔 때마다 새 함수

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (
    <BookShell
      bar={<BookBar pick={pick} search={account ? { value: q, onChange: setQ, placeholder: "거래처, 적요, 금액" } : undefined} onExcel={out && (() => out("excel"))} onPrint={out && (() => void out("print"))}>
        <AccountPick chart={chart} value={acc} onChange={choose} className="md:w-56" placeholder="계정 번호나 이름" />
      </BookBar>}
      notes={<>{state?.partial && <OpeningNote state={state} pick={pick} />}{bal.data && <HiddenNotes hidden={bal.data.hidden} noCompany={bal.data.no_company} company={pick.company} />}</>}
      split={<SplitLines id={at} onClose={() => setAt(null)} onChanged={() => setAt(null)} />}
      guide={<GuidePanel field={GUIDE.account} chart={chart} partner={partner || null} />}>
      <div className="grid items-start gap-3 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className={cn(account && "max-lg:hidden")}>
          <AccountList lines={list} value={acc} onPick={choose} loading={bal.isLoading || !fresh.ready || !chart} fetching={bal.isFetching} error={bal.error as Error | null} onRetry={() => void bal.refetch()}
            empty={pick.startOn && pick.to < pick.startOn ? "장부를 시작하기 전 기간이에요." : "이 기간까지 움직인 계정이 없어요. 위에서 계정을 바로 골라도 돼요."} />
        </div>
        <div className={cn("min-w-0 space-y-3", !account && "max-lg:hidden")}>
          {account && chart ? <>
            <div className={cn(!(partner !== undefined || from) && "lg:hidden")}>
              <Crumb back={partner !== undefined ? "거래처 풀기" : from ? `${from}로` : "계정 목록"} onBack={() => { setQ(""); setAt(null); up(partner !== undefined ? ["pn"] : ["acc", "pn"]); }} title={<>{account.code} {account.name}{partner !== undefined && <span className="font-medium text-muted-foreground"> · {partner || "거래처 안 적힌 줄"}</span>}</>}
                sub={<>{account.group}{account.guess ? " (번호로 짐작한 묶음)" : ""} · {account.cls === "asset" || account.cls === "expense" ? "차변에 쌓이는 계정" : "대변에 쌓이는 계정이라 잔액을 대변 − 차변으로 적어요"}</>} />
            </div>
            <LedgerLines key={`${account.code}|${partner ?? ""}`} pick={pick} chart={chart} account={account} partner={partner} q={text} partial={partial} tag={state?.tag ?? ""} ready={fresh.ready} label={`${account.code} ${account.name} 원장`} onExport={(x) => { exp.current = x; }}
              partnerCode={codes.text} onPick={setAt} current={at}
              empty={text ? "찾는 말에 맞는 줄이 없어요." : "이 기간에는 이 계정에 적힌 줄이 없어요. 기간을 넓혀 보세요."} />
          </> : <div className="rounded-xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">왼쪽에서 계정을 고르면 원장이 나와요. 현금은 「현금출납장」에서 입금, 출금으로 볼 수 있어요.</div>}
        </div>
      </div>
      <VoucherPop pick={pick} />
    </BookShell>
  );
}
