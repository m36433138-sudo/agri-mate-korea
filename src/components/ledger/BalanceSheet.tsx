import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FreshLine } from "@/components/books/BooksParts";
import { useAccounts, useGlSums } from "@/components/books/booksData";
import { BookBar, BookShell, BookTable, bookExcel, bookSheet, printBook, useBalances, useBookPick, useChart, useFreshGl, useGlStatus } from "@/components/ledger/frame";
import { Segmented } from "@/components/page/PageParts";
import { bsRows, buildBs, costState, dayText, prevYearEnd, submitBs, yearStart, type FlatRow } from "@/lib/statements";
import { canOpenRow, CheckPanel, EmptyGuide, MissList, RatioToggle, rowIndent, rowKind, StatementCard, StatementGuide, statementCols, useStatementView } from "./statements/StatementParts";

const dot = (d: string) => d.replace(/-/g, ".");

/**
 * 재무상태표: 기준일에 가진 것(자산)과 갚을 것(부채), 내 몫(자본). 지난해 말과 나란히 본다.
 * 자산 = 부채 + 자본 확인은 늘 보이고, 기초 잔액이 없거나 원가를 모르면 무엇이 빠졌는지 말한다 (src/lib/statements.ts)
 */
export function BalanceSheet() {
  const pick = useBookPick("year"), nav = useNavigate(), view = useStatementView(useSearchParams());
  const fresh = useFreshGl(), { data: status } = useGlStatus(fresh.ready), { chart, error: chartError, refetch: chartAgain } = useChart(), acc = useAccounts();
  const on = pick.to, from = yearStart(on), wasOn = prevYearEnd(on), scope = { ...(pick.args.company ? { company: pick.args.company } : {}), ...(pick.args.branch ? { branch: pick.args.branch } : {}) };
  const cur = useBalances({ ...scope, from, to: on, by: "account" }, fresh.ready), was = useBalances({ ...scope, from: yearStart(wasOn), to: wasOn, by: "account" }, fresh.ready);
  const sums = useGlSums(from, on, pick.company, pick.branch, fresh.ready);
  const bs = useMemo(() => {
    if (!cur.data || !chart) return null;
    const cost = sums.data && acc.data ? costState(sums.data, acc.data, cur.data, pick.today, { company: !!pick.company && pick.company !== "none", branch: !!pick.branch }) : null;
    return buildBs(cur.data, chart, { was: was.data ?? null, costUnknown: !!cost && (cost.unknown || cost.partial), branch: !!pick.branch && pick.branch !== "none" });
  }, [cur.data, was.data, chart, sums.data, acc.data, pick.today, pick.company, pick.branch]);
  const rows = useMemo(() => (bs ? bsRows(view.submit ? submitBs(bs) : bs) : undefined), [bs, view.submit]);
  const cols = useMemo(() => statementCols(`당기 (${dot(on)} 현재)`, bs?.wasOn ? `전기 (${dot(bs.wasOn)})` : null, { split: true, ...(view.ratio ? { base: bs?.totals.assets ?? null, wasBase: bs?.totals.wasAssets ?? null } : {}) }), [on, bs?.wasOn, bs?.totals.assets, bs?.totals.wasAssets, view.ratio]);
  const table = { cols, rows: rows ?? [], kind: rowKind, indent: rowIndent };
  const notes = bs ? [bs.check.ok ? "자산 = 부채 + 자본이 맞아요." : `자산과 부채·자본의 합이 ${Math.abs(bs.check.diff).toLocaleString("ko-KR")}원 맞지 않아요.`, ...bs.misses.map((m) => m.text)] : [];
  const top = { title: view.submit ? "재무상태표 (제출용)" : "재무상태표", company: pick.companyName, period: `${dot(on)} 현재` };
  const error = (cur.error ?? chartError) as Error | null;
  const guide = (
    <StatementGuide field={{ name: "재무상태표", help: "기준일에 가진 것(자산)과 갚을 것(부채), 내 몫(자본)이에요. 계정 줄을 누르면 그 계정의 원장으로 내려가요. 왼쪽 금액은 계정, 오른쪽 금액은 묶음의 합계예요." }}
      rows={bs ? [{ label: "자산 합계", v: bs.totals.assets, strong: true }, { label: "부채 합계", v: bs.totals.liabilities }, { label: "자본 합계", v: bs.totals.equity }, { label: bs.costUnknown ? "당기순이익 (장부에 적힌 만큼)" : "당기순이익", v: bs.net }, { label: "자산 − (부채 + 자본)", v: bs.check.diff === 0 ? null : bs.check.diff, word: "맞아요", strong: true }] : []} />
  );
  return (
    <BookShell bar={
        <BookBar pick={pick} period="day"
          onExcel={rows ? () => bookExcel(`재무상태표_${pick.companyName}_${on}`, [bookSheet("재무상태표", table, top), { name: "알아 둘 것", cells: [["알아 둘 것"], ...notes.map((n) => [n])], headRow: 0, numCols: [], widths: [90] }]) : undefined}
          onPrint={rows ? () => printBook({ ...table, ...top, sub: pick.branch ? (pick.branch === "none" ? "공통" : pick.branch) : undefined, notes, landscape: view.ratio }) : undefined}>
          <Segmented<"own" | "submit"> label="양식" value={view.submit ? "submit" : "own"} onChange={(v) => view.set("v", v === "submit" ? "submit" : null)} options={[{ value: "own", label: "관리용" }, { value: "submit", label: "제출용" }]} className="max-md:h-11 md:h-9" />
          <RatioToggle on={view.ratio} set={(on) => view.set("ratio", on ? "1" : null)} />
        </BookBar>}
      guide={guide}
      notes={<>
        <FreshLine fresh={fresh} ranAt={status?.ran_at} />
        {bs && <CheckPanel check={bs.check} final={bs.final} on={dayText(on)} />}
        {bs && <MissList list={bs.misses} />}
        {bs?.empty && !error && (
          <EmptyGuide title="아직 넣은 자료가 없어요" to={pick.link("opening")} action="기초 잔액 넣으러 가기">
            <p>양식은 아래에 그대로 있어요. 세무사에게 받은 시산표의 잔액을 「전기이월」에 넣으면 예금, 재고, 외상, 대출, 자본금이 채워져요.</p>
            <p>그 뒤의 판매, 매입, 지출, 통장 거래는 전산이 저절로 더해요.</p>
          </EmptyGuide>
        )}
      </>}>
      <BookTable<FlatRow> label="재무상태표" {...table} rows={rows} rowKey={(r) => r.id} loading={!rows && !error} fetching={cur.isFetching} error={error} onRetry={() => { void cur.refetch(); chartAgain(); }}
        canOpen={canOpenRow} onOpen={(r) => nav(pick.link("account", { acc: r.code, from, to: on }))} maxHeight="none" renderCard={(r) => <StatementCard r={r} wasLabel={bs?.wasOn ? "지난해 말" : null} />} />
      <p className="px-1 text-xs text-muted-foreground [word-break:keep-all]">계정 줄을 누르면 그 계정의 원장이 열려요. (빼기)는 감가상각누계액처럼 그 묶음에서 빼는 계정이에요. 당기순이익은 올해 1월 1일부터 기준일까지의 손익이고 손익계산서와 같아요. 제출용은 현금과 예금, 매출채권, 매입채무를 한 줄로 묶어요. 구성비는 자산 합계에 견준 비율이에요.</p>
    </BookShell>
  );
}
