import { useDeferredValue, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Note, Retry } from "@/components/accounting/AccParts";
import { openingState } from "@/lib/bookViews";
import { CASH } from "@/lib/journalViews";
import { BookBar, BookShell, GuidePanel, SplitLines, bookExcel, bookSheet, printBook, useBalances, useBookPick, useChart, useFreshGl } from "./frame";
import { usePartnerCodes } from "./books/journalParts";
import { GUIDE } from "./books/guides";
import { LedgerLines, type LedgerExport } from "./books/LedgerLines";
import { forPaper, OpeningNote, useDrill, VoucherPop } from "./books/parts";

/**
 * 현금출납장: 현금 계정(101)에 들고 난 돈. 차변의 현금은 입금 칸, 대변의 현금은 출금 칸, 잔액 = 전기이월 + 입금 − 출금.
 * 잔액은 줄마다(건별) 또는 그날의 마지막 줄에만(일자별) 보인다. 줄을 고르면 그 전표의 분개가 아래에 뜬다.
 */
export function CashLedger() {
  const pick = useBookPick(), fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { params, swap } = useDrill(), codes = usePartnerCodes();
  const byDay = params.get("bal") === "day";
  const [q, setQ] = useState(""), text = useDeferredValue(q.trim()), [at, setAt] = useState<string | null>(null);
  const account = chart?.accountOf(`acc:${CASH}`);
  const bal = useBalances({ ...pick.args, by: "account", keys: chart?.keysOf(CASH) ?? [] }, fresh.ready && !!chart);
  const state = bal.data ? openingState(bal.data, pick.company, pick.branch) : null, partial = state?.partial ?? true;
  const exp = useRef<LedgerExport | null>(null);
  const top = { title: "현금출납장", company: pick.companyName, period: pick.periodText }, sub = `${byDay ? "일자별 잔액" : "건별 잔액"}${pick.branch ? ` · ${pick.branch === "none" ? "공통" : pick.branch}` : ""}`;
  const out = async (how: "excel" | "print") => {
    const b = await exp.current!.rows(), notes = ["잔액 = 전기이월 + 입금 − 출금", ...(partial ? ["기초 잔액이 빠져 있어 잔액은 움직인 만큼만이에요."] : []), ...(text ? [`찾는 말 「${text}」에 걸린 줄만 담았어요.`] : [])];
    if (how === "excel") await bookExcel(`현금출납장_${pick.from}_${pick.to}`, [bookSheet("현금출납장", b, { ...top, period: `${top.period}  ${sub}` })]); else printBook({ ...top, sub, notes, ...forPaper(b) });
  };

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  return (
    <BookShell
      more={[{ key: "bal", label: byDay ? "잔액표시: 건별(전표별)로" : "잔액표시: 일자별로", onClick: () => swap({ bal: byDay ? null : "day" }) }]}
      bar={<BookBar pick={pick} search={{ value: q, onChange: setQ, placeholder: "거래처, 적요, 금액" }} onExcel={() => out("excel")} onPrint={() => void out("print")} />}
      notes={<>
        {state?.partial && <OpeningNote state={state} pick={pick} />}
        <Note>전표에 현금 계정(101)으로 적힌 돈이에요. 지점 금고에서 날마다 적는 현금 출납부는 <Link to="/bank?tab=cash" className="font-medium text-primary underline-offset-2 hover:underline">통장·자금의 현금 출납부</Link>에 있어요.</Note>
      </>}
      split={<SplitLines id={at} onClose={() => setAt(null)} onChanged={() => setAt(null)} />}
      guide={<GuidePanel field={GUIDE.cash} chart={chart} />}>
      {chart && account && <LedgerLines key={byDay ? "d" : "e"} pick={pick} chart={chart} account={account} q={text} partial={partial} tag={state?.tag ?? ""} ready={fresh.ready} label="현금출납장" onExport={(x) => { exp.current = x; }}
        heads={{ dr: "입금", cr: "출금" }} dayBalance={byDay} partnerCode={codes.text} onPick={setAt} current={at}
        empty={text ? "찾는 말에 맞는 줄이 없어요." : "이 기간에는 현금으로 주고받은 전표가 없어요. 기간을 넓혀 보세요."} />}
      <VoucherPop pick={pick} />
    </BookShell>
  );
}
