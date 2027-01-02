import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Note, Retry, Tile, Warn } from "@/components/accounting/AccParts";
import { FilterPick } from "@/components/page/PageParts";
import { dailyView, md, missingText, staleText, weekday } from "@/lib/funds";
import { BookBar, BookShell, BookTable, GuidePanel, GuideSection, Money, bookExcel, bookSheet, money, printBook, printSection, useBalances, useBookPick, useChart, useFreshGl, type BookCol, type RowKind } from "./frame";
import { useFundDaily } from "./fund/fundData";
import { DayPick, fundError, useFundDay } from "./fund/parts";

type View = "bank" | "bill" | "loan" | "book";
const VIEWS: { value: View; label: string }[] = [{ value: "bank", label: "예금현황" }, { value: "bill", label: "어음현황" }, { value: "loan", label: "차입금현황" }, { value: "book", label: "장부와 견주기" }];
type BankRow = { id: string; kind?: RowKind; code: string; name: string; no: string; prev: number | null; in: number | null; out: number | null; bal: number | null; unknown?: boolean; note: string; to?: string };
type LeftRow = { id: string; kind?: RowKind; name: string; due: string; bal: number | null; note: string; to?: string };
/** 자금 화면의 기록과 견줄 장부 계정 (더존 기본 번호). ours = 이 화면이 아는 잔액, null = 적는 화면이 없어 장부로만 안다 */
type BookRow = { code: string; name: string; ours: number | null; ledger: number | null; none?: boolean; hint: string };
const won = (v: number | null) => (v === null ? "모름" : `${money(v, "0")}원`);

/**
 * 예적금·차입금·어음 현황: 기준일에 통장마다 전일잔액·증가·감소·당일잔액, 남은 지급어음(얀마), 차입금 잔액.
 * 「장부와 견주기」는 같은 날 회계 장부(전표)의 계정 잔액을 옆에 놓는다. 정기예적금·받을어음은 적는 화면이 없어 장부 잔액만 보인다.
 */
export function DepositsBoard() {
  const pick = useBookPick(), day = useFundDay(pick.today), nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.find((x) => x.value === params.get("view"))?.value ?? "bank") as View;
  const q = useFundDaily(day.on);
  const v = useMemo(() => (q.data ? dailyView(q.data, { company: pick.company, branch: pick.branch }) : undefined), [q.data, pick.company, pick.branch]);
  const fresh = useFreshGl(), { chart } = useChart();
  const bal = useBalances({ from: `${day.on.slice(0, 4)}-01-01`, to: day.on, ...(pick.company ? { company: pick.company } : {}), by: "account" }, view === "book" && fresh.ready);

  const bank: BankRow[] | undefined = useMemo(() => v && [
    ...(v.cash ?? []).map((c, i): BankRow => ({ id: `c-${c.branch}`, code: `현금${i + 1}`, name: `${c.branch} 금고`, no: "현금 출납부", prev: c.prev, in: c.in, out: c.out, bal: c.bal, note: "", to: "/bank?tab=cash" })),
    ...v.accounts.map((a, i): BankRow => ({ id: a.id, code: String(i + 1).padStart(3, "0"), name: `${a.name}${a.bank ? ` (${a.bank})` : ""}`, no: a.masked ?? "", prev: a.prev, in: a.in, out: a.out, bal: a.bal, unknown: a.bal === null, note: a.last_on ? `${md(a.last_on)} 거래까지` : "거래 없음", to: "/bank?tab=tx" })),
  ], [v]);
  const bankCols: BookCol<BankRow>[] = useMemo(() => [
    { key: "code", head: "Code", width: "3.5rem", value: (r) => r.code, card: "hide" },
    { key: "name", head: "계좌명", grow: true, value: (r) => r.name },
    { key: "no", head: "계좌번호", width: "9rem", value: (r) => r.no, card: "sub" },
    { key: "prev", head: "전일잔액", num: true, width: "8rem", value: (r) => r.prev, foot: v?.total.prev ?? null, card: "value" },
    { key: "in", head: "증가", num: true, width: "7rem", value: (r) => r.in, foot: v?.total.in ?? null, card: "value" },
    { key: "out", head: "감소", num: true, width: "7rem", value: (r) => r.out, foot: v?.total.out ?? null, card: "value" },
    { key: "bal", head: "당일잔액", num: true, width: "8rem", value: (r) => (r.unknown ? "모름" : r.bal), cell: (r) => <Money v={r.bal} unknown="모름" tone="minus" />, foot: v?.total.balance ?? null, card: "main" },
    { key: "note", head: "비고", width: "7rem", value: (r) => r.note, card: "sub" },
  ], [v]);
  const bills: LeftRow[] | undefined = useMemo(() => v?.bills?.map((b) => ({ id: b.id, name: `얀마 ${b.branch}`, due: b.due_on ?? "", bal: b.left, note: b.late ? "만기 지남" : b.due_on ? `${Math.round((Date.parse(b.due_on) - Date.parse(day.on)) / 86_400_000)}일 남음` : "만기 모름", to: "/purchases?tab=settle" })), [v, day.on]);
  const loans: LeftRow[] | undefined = useMemo(() => v?.loans?.map((l) => ({ id: l.id, name: l.name, due: l.maturity ?? "", bal: l.bal, note: l.maturity ? (l.maturity < day.on ? "만기 지남" : `${Math.round((Date.parse(l.maturity) - Date.parse(day.on)) / 86_400_000)}일 남음`) : "", to: `/bank?tab=loan&loan=${l.id}` })), [v, day.on]);
  const leftCols = (name: string, foot: number | null): BookCol<LeftRow>[] => [
    { key: "name", head: name, grow: true, value: (r) => r.name },
    { key: "due", head: "만기일", width: "7.5rem", value: (r) => r.due, card: "sub" },
    { key: "bal", head: "당일잔액", num: true, width: "10rem", value: (r) => r.bal, foot },
    { key: "note", head: "비고", width: "8rem", value: (r) => r.note, cell: (r) => (r.note === "만기 지남" ? <span className="font-semibold text-rose-600 dark:text-rose-400">{r.note}</span> : r.note), card: "sub" },
  ];
  const billCols = useMemo(() => leftCols("지급어음", v?.billSum ?? null), [v]), loanCols = useMemo(() => leftCols("차입금", v?.loanSum ?? null), [v]);

  // 장부 잔액: 자산(현금·예금·받을어음)은 차변 − 대변, 부채(지급어음·차입금)는 대변 − 차변
  const book: BookRow[] | undefined = useMemo(() => {
    if (!v || !chart || !bal.data) return undefined;
    const of = (code: string, debit: boolean) => { const keys = new Set(chart.keysOf(code)); const rows = bal.data!.rows.filter((r) => keys.has(r.k)); const n = rows.reduce((s, r) => s + r.open + r.dr - r.cr, 0); return debit ? n : -n; };
    return [
      { code: "101", name: "현금", ours: v.cashSum?.balance ?? null, ledger: of("101", true), hint: "현금 출납부" },
      { code: "103", name: "보통예금", ours: v.bank.balance, ledger: of("103", true), hint: "통장·자금" },
      { code: "105", name: "정기예금", ours: null, none: true, ledger: of("105", true), hint: "적는 화면 없음" },
      { code: "110", name: "받을어음", ours: null, none: true, ledger: of("110", true), hint: "적는 화면 없음" },
      { code: "252", name: "지급어음", ours: v.billSum, ledger: of("252", false), hint: "얀마 어음" },
      { code: "260", name: "단기차입금", ours: null, none: true, ledger: of("260", false), hint: "합계 줄 참고" },
      { code: "293", name: "장기차입금", ours: null, none: true, ledger: of("293", false), hint: "합계 줄 참고" },
      { code: "", name: "차입금 합계 (260 + 293)", ours: v.loanSum, ledger: of("260", false) + of("293", false), hint: "대출" },
    ];
  }, [v, chart, bal.data]);
  const bookCols: BookCol<BookRow>[] = useMemo(() => [
    { key: "code", head: "번호", width: "4.5rem", value: (r) => r.code, card: "sub" },
    { key: "name", head: "계정과목", grow: true, value: (r) => r.name },
    { key: "ours", head: "자금 화면의 잔액", num: true, width: "9rem", value: (r) => (r.none ? "" : r.ours === null ? "모름" : r.ours), cell: (r) => (r.none ? <span className="text-muted-foreground">-</span> : <Money v={r.ours} unknown="모름" zero="0" />), card: "value" },
    { key: "ledger", head: "장부(전표) 잔액", num: true, width: "9rem", value: (r) => r.ledger, cell: (r) => <Money v={r.ledger} zero="0" tone="minus" />, card: "value" },
    { key: "diff", head: "차이", num: true, width: "8.5rem", value: (r) => (r.none || r.ours === null || r.ledger === null ? null : r.ours - r.ledger), cell: (r) => (r.none || r.ours === null || r.ledger === null ? null : <Money v={r.ours - r.ledger} tone="minus" />), card: "main" },
    { key: "hint", head: "어디 기록", width: "7.5rem", value: (r) => r.hint, card: "sub" },
  ], []);

  const when = `${day.on.replace(/-/g, ".")} (${weekday(day.on)}) 현재`, top = { company: pick.companyName, period: when };
  const can = !!v;
  const print = can ? () => void printBook({ ...top, title: "예적금·차입금·어음 현황", sub: "예금현황", cols: bankCols, rows: bank ?? [], notes: [staleText(v!) ?? "", missingText(v!.missing) ?? ""].filter(Boolean) },
    [printSection({ heading: "어음현황 (지급어음, 남은 금액)", cols: billCols, rows: bills ?? [] }), printSection({ heading: "차입금현황 (남은 원금)", cols: loanCols, rows: loans ?? [] })]) : undefined;
  const excel = can ? () => bookExcel(`자금현황_${day.on}`, [bookSheet("예금현황", { cols: bankCols, rows: bank ?? [] }, { ...top, title: "예금현황" }), bookSheet("어음현황", { cols: billCols, rows: bills ?? [] }, { ...top, title: "어음현황" }), bookSheet("차입금현황", { cols: loanCols, rows: loans ?? [] }, { ...top, title: "차입금현황" })]) : undefined;
  const stale = v ? staleText(v) : null, missing = v ? missingText(v.missing) : null;
  const common = { loading: q.isLoading, fetching: q.isFetching, error: q.error as Error | null, onRetry: () => void q.refetch() };

  if (q.error && !q.data) return <div className="space-y-3"><BookBar pick={pick} period="none"><DayPick day={day} today={pick.today} /></BookBar><Retry busy={q.isFetching} onRetry={() => void q.refetch()}>자금 현황을 읽지 못했어요. {fundError(q.error as Error)}</Retry></div>;
  return (
    <BookShell
      more={[{ key: "daily", label: "일일자금명세 보기", onClick: () => nav(pick.link("fund")) }, { key: "loan", label: "대출 화면 열기", onClick: () => nav("/bank?tab=loan") }, { key: "bill", label: "얀마 어음 화면 열기", onClick: () => nav("/purchases?tab=settle") }, { key: "bank", label: "통장 거래 내역 열기", onClick: () => nav("/bank?tab=tx") }]}
      bar={<>
      <BookBar pick={pick} period="none" onExcel={excel} onPrint={print}>
        <DayPick day={day} today={pick.today} />
        <FilterPick<View> many label="구분" value={view} onChange={(x) => setParams((p) => { const n = new URLSearchParams(p); if (x === "bank") n.delete("view"); else n.set("view", x); return n; }, { replace: true })} options={VIEWS} />
      </BookBar>
      </>}
      guide={<GuidePanel date={day.on} onDate={day.set}>
        <GuideSection title="구분">
          <ul className="space-y-1.5 text-xs text-muted-foreground">
            <li>예금현황: 통장과 금고마다 전일잔액, 증가, 감소, 당일잔액.</li>
            <li>어음현황: 남은 지급어음(얀마). 받을어음은 적는 화면이 없어요.</li>
            <li>차입금현황: 대출마다 남은 원금과 만기.</li>
            <li>장부와 견주기: 같은 날 회계 장부의 101 현금, 103 보통예금, 252 지급어음, 260·293 차입금 잔액과 나란히.</li>
          </ul>
        </GuideSection>
      </GuidePanel>}>
    <div className="space-y-3">
      {v && (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Tile label={v.cashSum ? "현금과 예금" : "예금"} value={won(v.total.balance)} sub={`통장 ${v.accounts.length}개${v.cash?.length ? `, 금고 ${v.cash.length}곳` : ""}`} />
          <Tile label="지급어음 (남은 금액)" value={v.bills ? won(v.billSum) : "볼 권한 없음"} sub={v.bills ? `${v.bills.length}장${v.bills.some((b) => b.late) ? ", 만기 지난 것 있음" : ""}` : "세무·마감 권한이 있어야 해요"} />
          <Tile label="차입금 (남은 원금)" value={v.loans ? won(v.loanSum) : "볼 권한 없음"} sub={v.loans ? `${v.loans.length}건` : ""} />
          <Tile label="예금 − 어음 − 차입금" value={v.bills && v.loans ? won(v.total.balance - (v.billSum ?? 0) - (v.loanSum ?? 0)) : "모름"} sub="갚을 것을 뺀 돈 (참고)" valueTone={v.bills && v.loans && v.total.balance - (v.billSum ?? 0) - (v.loanSum ?? 0) < 0 ? "text-rose-600 dark:text-rose-400" : undefined} />
        </div>
      )}
      {stale && <Warn>{stale}</Warn>}
      {missing && <Note>{missing}</Note>}
      {v && !day.isToday && <Note>지난 날짜를 보고 있어요. 통장과 현금은 그날 잔액이고, 지급어음과 차입금은 그날이 아니라 지금 남은 금액이에요.</Note>}
      {view === "bank" && <BookTable<BankRow> compact="bank" label="예금현황" cols={bankCols} rows={bank} rowKey={(r) => r.id} {...common} canOpen={(r) => !!r.to} onOpen={(r) => r.to && nav(r.to)} footLabel="합계" empty="등록한 통장이 없어요. 통장·자금 화면에서 통장을 등록해 주세요." />}
      {view === "bill" && (v && v.bills === null ? <Note>얀마 어음은 세무·마감을 볼 수 있는 사람에게만 보여요.</Note> : <>
        <BookTable<LeftRow> label="어음현황" cols={billCols} rows={bills} rowKey={(r) => r.id} {...common} onOpen={(r) => r.to && nav(r.to)} footLabel="지급어음 계" empty="남은 지급어음이 없어요. 얀마 어음은 매입 관리 → 얀마 정산 → 어음·조기결제에서 적어요." />
        <Note>지급어음은 얀마 어음에서 조기결제·수정어음을 뺀 남은 금액이에요. 받을어음은 적는 화면이 없어 여기에는 없어요(우리가 어음을 받는 일이 생기면 「장부와 견주기」의 110 받을어음에 전표로 적은 잔액이 보여요).</Note>
      </>)}
      {view === "loan" && (v && v.loans === null ? <Note>대출은 통장·자금 권한이 있어야 보여요.</Note> : <>
        <BookTable<LeftRow> label="차입금현황" cols={loanCols} rows={loans} rowKey={(r) => r.id} {...common} onOpen={(r) => r.to && nav(r.to)} footLabel="차입금 계" empty="적어 둔 대출이 없어요. 통장·자금 → 대출에서 적어요." />
        <Note>잔액은 대출 화면에 적은 상환·추가대출을 셈한 남은 원금이에요. 금리와 이자 낸 기록은 줄을 눌러 대출 화면에서 봐요. 정기예금·적금은 적는 화면이 없어요.</Note>
      </>)}
      {view === "book" && <>
        <BookTable<BookRow> label="장부와 견주기" cols={bookCols} rows={book} rowKey={(r) => r.code || "loans"} loading={q.isLoading || bal.isLoading || !chart || !fresh.ready} fetching={bal.isFetching} error={bal.error as Error | null} onRetry={() => void bal.refetch()}
          canOpen={(r) => !!r.code} onOpen={(r) => nav(pick.link("account", { acc: r.code }))} empty="견줄 것이 없어요." />
        <Note>왼쪽은 통장·현금 출납부·어음·대출 화면이 아는 잔액, 오른쪽은 같은 날 회계 장부(전표와 전기이월)의 계정 잔액이에요. 전기이월을 아직 넣지 않았거나 통장 줄을 정리하지 않았으면 차이가 나요. 차이가 있다고 어느 쪽이 틀렸다는 뜻은 아니고, 결산 전에 세무사와 맞춰 볼 곳이에요. 지점은 가리지 않고 사업자만 가려요.</Note>
      </>}
    </div>
    </BookShell>
  );
}
