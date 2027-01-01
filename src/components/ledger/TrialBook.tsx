import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Segmented } from "@/components/page/PageParts";
import { submitTrial } from "@/lib/statements";
import { Note, Retry } from "@/components/accounting/AccParts";
import { RETAINED, openingState, trialBalance, yearStart, type TrialLine } from "@/lib/bookViews";
import { cn } from "@/lib/utils";
import { BookBar, BookShell, BookTable, GuidePanel, GuideSection, addDays, bookExcel, bookSheet, money, printBook, useBalances, useBookPick, useChart, useFreshGl, type BookCol } from "./frame";
import { forPaper, HiddenNotes, OpeningNote, Proof, proofText, useDrill } from "./books/parts";

/**
 * 합계잔액시산표: 계정마다 차변·대변의 합계와 잔액. 자산, 부채, 자본, 수익, 비용 차례로 묶고 맨 아래에서 차변과 대변이 같은지 보인다.
 * 계정을 누르면 그 계정의 원장으로 내려간다. 지난 해까지의 손익은 이월이익잉여금에 모아 보인다(화면에서만).
 */
export function TrialBook() {
  const pick = useBookPick(), fresh = useFreshGl(), { chart, error: chartError, refetch: chartAgain } = useChart();
  const { go } = useDrill(), [params, setParams] = useSearchParams(), submit = params.get("v") === "submit";
  const bal = useBalances({ ...pick.args, by: "account" }, fresh.ready);
  const y0 = yearStart(pick.from), needYear = pick.from !== y0;
  const year = useBalances({ ...pick.args, from: y0, to: addDays(pick.from, -1), by: "account" }, fresh.ready && needYear);
  const t = useMemo(() => {
    if (!chart || !bal.data || (needYear && !year.data)) return undefined;
    const x = trialBalance(chart, bal.data.rows, { yearOpen: needYear ? year.data!.rows : bal.data.rows });
    return submit ? { ...x, lines: submitTrial(x.lines) } : x;
  }, [chart, bal.data, year.data, needYear, submit]);
  const state = bal.data ? openingState(bal.data, pick.company, pick.branch) : null, partial = state?.partial ?? true;
  const pairs = t ? [{ label: "합계", dr: t.total.drSum, cr: t.total.crSum }, { label: "잔액", dr: t.total.drBal, cr: t.total.crBal }] : [];
  const balHead = partial ? `잔액 (${state?.tag ?? ""})` : "잔액";
  const cols: BookCol<TrialLine>[] = useMemo(() => [
    { key: "drBal", head: balHead, group: "차변", num: true, width: "10.5rem", value: (l) => l.drBal, foot: t?.total.drBal ?? null },
    { key: "drSum", head: "합계", group: "차변", num: true, width: "9rem", value: (l) => l.drSum, foot: t?.total.drSum ?? null },
    { key: "code", head: "번호", group: "계정과목", width: "4.25rem", align: "center", value: (l) => (l.kind === "account" ? l.code || (l.id.startsWith("m:") ? "" : "없음") : "") },
    { key: "name", head: "이름", group: "계정과목", grow: true, value: (l) => l.name, cell: (l) => <>{l.name}{l.guess && <span className="ml-1.5 text-[11px] text-amber-700 dark:text-amber-300">묶음 짐작</span>}</> },
    { key: "crSum", head: "합계", group: "대변", num: true, width: "9rem", value: (l) => l.crSum, foot: t?.total.crSum ?? null },
    { key: "crBal", head: balHead, group: "대변", num: true, width: "10.5rem", value: (l) => l.crBal, foot: t?.total.crBal ?? null },
  ], [t, balHead]);
  const kind = (l: TrialLine) => (l.kind === "class" ? ("group" as const) : l.kind === "group" ? ("sub" as const) : undefined);
  const carried = t && t.carried ? `지난 해까지의 손익 ${money(Math.abs(t.carried))}원(${t.carried < 0 ? "이익" : "손실"})은 이월이익잉여금(${RETAINED})에 모아 적었어요. 저장한 값이 아니라 이 화면에서만 옮긴 거예요.` : null;
  const rows = { cols, rows: t?.lines ?? [], kind, indent: () => 1 };
  const top = { title: submit ? "합계잔액시산표 (제출용)" : "합계잔액시산표", company: pick.companyName, period: pick.periodText };
  const notes = [...(t ? [proofText(pairs)] : []), ...(state ? [state.text] : []), ...(carried ? [carried] : [])];
  const can = !!t?.lines.length;

  if (chartError) return <Retry busy={false} onRetry={chartAgain}>계정과목표를 읽지 못했어요. {chartError.message}</Retry>;
  const error = (bal.error ?? year.error) as Error | null;
  const guide = (
    <GuidePanel field={{ name: "합계잔액시산표", help: "계정마다 차변과 대변의 합계, 그리고 잔액이에요. 맨 아래에서 차변과 대변이 같아야 해요. 계정을 누르면 그 계정의 원장으로 내려가요. 제출용은 현금과 예금, 매출채권, 매입채무를 한 줄로 묶어요." }}>
      {t && <GuideSection title="차변과 대변"><dl className="space-y-1.5 text-[13px] tabular-nums">
        {pairs.map((x) => <div key={x.label} className={cn(x.dr !== x.cr && "font-semibold text-rose-600 dark:text-rose-400")}><dt className="font-normal text-muted-foreground">{x.label}</dt>
          <dd className="flex justify-between gap-2"><span className="text-muted-foreground">차변</span><span className="whitespace-nowrap">{money(x.dr)}</span></dd><dd className="flex justify-between gap-2"><span className="text-muted-foreground">대변</span><span className="whitespace-nowrap">{money(x.cr)}</span></dd></div>)}
        <div className="flex justify-between gap-2"><dt className="text-muted-foreground">계정 수</dt><dd>{t.accounts}</dd></div>
      </dl></GuideSection>}
    </GuidePanel>
  );
  return (
    <BookShell guide={guide} bar={
      <BookBar pick={pick} onExcel={can ? () => bookExcel(`합계잔액시산표_${pick.from}_${pick.to}`, [bookSheet("시산표", rows, top)]) : undefined}
        onPrint={can ? () => void printBook({ ...top, sub: pick.branch ? (pick.branch === "none" ? "공통" : pick.branch) : undefined, notes, landscape: true, ...forPaper(rows) }) : undefined}>
        <Segmented<"own" | "submit"> label="양식" value={submit ? "submit" : "own"} onChange={(v) => setParams((p) => { const n = new URLSearchParams(p); if (v === "submit") n.set("v", "submit"); else n.delete("v"); return n; }, { replace: true })} options={[{ value: "own", label: "과목별" }, { value: "submit", label: "제출용" }]} className="max-md:h-11 md:h-9" />
      </BookBar>}
      notes={<>
      {state && <OpeningNote state={state} pick={pick} />}
      {t && t.lines.length > 0 && <Proof pairs={pairs} okText="차변과 대변이 같아요" badText="전표마다 차변과 대변이 같아야 하므로 이 차이는 있으면 안 돼요. 기초 잔액의 차변과 대변이 다르게 들어갔거나 전표가 깨졌을 수 있어요. 숫자를 그대로 관리자에게 알려 주세요." />}
      {carried && <Note>{carried}</Note>}
      {bal.data && <HiddenNotes hidden={bal.data.hidden} noCompany={bal.data.no_company} company={pick.company} />}
      </>}>
      <BookTable<TrialLine> label="합계잔액시산표" {...rows} rows={t?.lines} rowKey={(l) => l.id} loading={!t && !error} fetching={bal.isFetching || year.isFetching} error={error} onRetry={() => { void bal.refetch(); void year.refetch(); }}
        canOpen={(l) => l.kind === "account" && !!l.code} onOpen={(l) => go(pick.link("account", { acc: l.code }), "시산표")}
        empty={pick.startOn && pick.to < pick.startOn ? "장부를 시작하기 전 기간이에요." : "이 기간까지 적힌 전표도 기초 잔액도 없어요. 기간을 바꾸거나 기초 잔액을 넣어 보세요."}
        renderCard={(l) => {
          const bal = l.drBal - l.crBal, head = l.kind !== "account";
          return <>
            <span className={cn("min-w-0 flex-1", !head && "pl-3")}>
              <span className={cn("block [overflow-wrap:anywhere]", head ? "font-bold" : "font-medium")}>{l.kind === "account" && <span className="mr-1.5 text-xs text-muted-foreground tabular-nums">{l.code || (l.id.startsWith("m:") ? "묶음" : "번호 없음")}</span>}{l.name}</span>
              <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground"><span className="whitespace-nowrap">차변 합계 <span className="font-medium text-foreground tabular-nums">{money(l.drSum)}</span></span><span className="whitespace-nowrap">대변 합계 <span className="font-medium text-foreground tabular-nums">{money(l.crSum)}</span></span></span>
            </span>
            <span className={cn("shrink-0 text-right tabular-nums", head ? "font-bold" : "font-semibold")}><span className="block text-[11px] font-normal text-muted-foreground">{head ? "잔액 차변 / 대변" : bal < 0 ? "대변 잔액" : "차변 잔액"}</span>{head ? `${money(l.drBal)} / ${money(l.crBal)}` : money(Math.abs(bal))}</span>
          </>;
        }} />
    </BookShell>
  );
}
