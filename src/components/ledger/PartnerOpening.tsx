import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Note, Warn } from "@/components/accounting/AccParts";
import { MoneyInput } from "@/components/bank/BankParts";
import { whenText } from "@/components/books/booksData";
import { Button } from "@/components/ui/button";
import { isHint } from "@/lib/callRpc";
import { poAccounts, poPayload, poProblems, type PoAccount, type PoRow } from "@/lib/closing";
import { BOOK_HINTS } from "@/lib/ledgerBooks";
import { dayText } from "@/lib/statements";
import { cn } from "@/lib/utils";
import { BookBar, BookTable, Money, PartnerPick, bookExcel, bookSheet, money, parseMoney, printBook, useBookPick, useChart, useOpening, type BookCol } from "./frame";
import { usePartnerOpenings, usePartnerOpeningSave } from "./statements/closeData";
import { EmptyGuide } from "./statements/StatementParts";

type Row = PoRow & { id: number };
const fmt = (n: number) => (n ? n.toLocaleString("ko-KR") : "");
let seq = 1;

/**
 * 거래처별 초기이월: 기초 잔액(전기분재무상태표)의 계정 금액을 거래처마다 나눠 적는다. 거래처 원장의 전기이월이 된다.
 * 왼쪽 = 기초 잔액의 계정과 금액, 오른쪽 = 고른 계정의 거래처와 금액, 아래에 합계와 차액. 차액이 있어도 저장은 되고(남은 만큼은 거래처 없는 줄), 넘치면 막는다.
 */
export function PartnerOpening() {
  const pick = useBookPick(), company = pick.company && pick.company !== "none" ? pick.company : "", { chart } = useChart();
  const opening = useOpening(company), po = usePartnerOpenings(company), save = usePartnerOpeningSave();
  const [rows, setRows] = useState<Row[]>([]), [at, setAt] = useState(""), [saved, setSaved] = useState("[]");
  useEffect(() => {
    if (!po.data || !chart) return;
    const r = po.data.rows.map((x): Row => ({ id: seq++, code: chart.codeOf(x.k), partner: x.partner, amount: x.dr || x.cr }));
    setRows(r); setSaved(JSON.stringify(r.map((x) => [x.code, x.partner, x.amount])));
  }, [po.data, chart]);
  const accounts = useMemo(() => (opening.data && chart ? poAccounts(opening.data.lines, rows, chart) : undefined), [opening.data, rows, chart]);
  const cur = accounts?.find((a) => a.code === at) ?? null, mine = rows.filter((r) => r.code === at);
  const locked = cur?.locked ? (opening.data?.lines ?? []).filter((l) => chart?.codeOf(l.k) === at && (l.p ?? "").trim()) : [];
  const dirty = JSON.stringify(rows.filter((r) => r.partner.trim() || r.amount).map((x) => [x.code, x.partner, x.amount])) !== saved;
  const problems = accounts ? poProblems(rows, accounts) : [], canWrite = !!po.data?.can_write && !!po.data.as_of;
  const up = (id: number, p: Partial<Row>) => setRows((l) => l.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const run = async () => {
    if (!po.data || !accounts) return;
    try { await save.mutateAsync({ p: { company_id: company, rev: po.data.rev, rows: poPayload(rows, accounts) } }); toast.success("저장했어요. 거래처 원장의 전기이월에 들어가요."); }
    catch (e) { toast.error(isHint(e, BOOK_HINTS.stale) ? "다른 사람이 먼저 고쳤어요. 다시 읽은 뒤 적어 주세요." : (e as Error).message); if (isHint(e, BOOK_HINTS.stale)) void po.refetch(); }
  };
  const cols: BookCol<PoAccount>[] = [
    { key: "code", head: "Code", width: "4.25rem", align: "center", value: (a) => a.code, className: "tabular-nums" },
    { key: "name", head: "계정과목", grow: true, value: (a) => a.name, cell: (a) => <>{a.name}{a.locked && <span className="ml-1.5 text-[11px] text-muted-foreground">기초 잔액에서 나눔</span>}</> },
    { key: "amt", head: "금액", num: true, width: "8.5rem", card: "main", value: (a) => Math.abs(a.opening), foot: null },
    { key: "gap", head: "차액", num: true, width: "7.5rem", card: "value", value: (a) => (a.locked || !a.n ? "" : Math.abs(a.gap)), cell: (a) => (a.locked || !a.n ? null : a.gap === 0 ? <span className="text-emerald-700 dark:text-emerald-400">맞아요</span> : <span className="text-amber-700 dark:text-amber-300">{money(Math.abs(a.gap))}</span>) },
  ];
  const table = { cols, rows: accounts ?? [] }, top = { title: "거래처별 초기이월", company: pick.companyName, period: po.data?.as_of ? `${dayText(po.data.as_of)} 기준` : "" };
  const all = accounts ? rows.filter((r) => r.partner.trim() && r.amount).map((r) => ({ ...r, name: accounts.find((a) => a.code === r.code)?.name ?? "" })) : [];
  const flatCols: BookCol<(typeof all)[number]>[] = [{ key: "code", head: "Code", width: "4.25rem", value: (r) => r.code }, { key: "name", head: "계정과목", width: "10rem", value: (r) => r.name }, { key: "p", head: "거래처", grow: true, value: (r) => r.partner }, { key: "a", head: "금액", num: true, value: (r) => r.amount }];
  const error = (opening.error ?? po.error) as Error | null;
  if (!company) return <div className="space-y-3"><BookBar pick={pick} period="none" branch={false} needCompany /><EmptyGuide title="사업자를 하나 골라 주세요"><p>거래처별 초기이월은 사업자마다 따로 넣어요.</p></EmptyGuide></div>;
  return (
    <div className="space-y-3">
      <BookBar pick={pick} period="none" branch={false} needCompany onExcel={all.length ? () => bookExcel(`거래처별초기이월_${pick.companyName}`, [bookSheet("거래처별", { cols: flatCols, rows: all }, top), bookSheet("계정", table, top)]) : undefined} onPrint={all.length ? () => printBook({ cols: flatCols, rows: all, ...top }) : undefined}
        actions={canWrite ? <Button type="button" className="h-9" disabled={!dirty || save.isPending || problems.length > 0} onClick={run}>{save.isPending ? "저장 중" : "저장"}</Button> : undefined} />
      {po.data && !po.data.as_of && !error && <EmptyGuide title="먼저 기초 잔액을 넣어 주세요" to={pick.link("opening")} action="전기이월(기초 잔액)로 가기"><p>거래처별 초기이월은 기초 잔액의 계정 금액을 거래처로 나누는 화면이에요. 기초 잔액이 있어야 적을 수 있어요.</p></EmptyGuide>}
      {po.data?.as_of && <Note>{dayText(po.data.as_of)} 기준 기초 잔액을 거래처로 나눠요. 외상매출금, 외상매입금, 미수금, 미지급금처럼 상대가 있는 계정만 적으면 돼요. 나누지 않은 만큼은 거래처 없는 잔액으로 남고, 계정 합계는 기초 잔액과 늘 같아요.{po.data.saved_at && ` 마지막 저장 ${whenText(po.data.saved_at)} ${po.data.saved_by_name ?? ""}`}</Note>}
      {problems.length > 0 && <Warn>{problems.join(" ")}</Warn>}
      <div className="grid gap-3 lg:grid-cols-2">
        <BookTable<PoAccount> label="기초 잔액의 계정" {...table} rows={po.data && !po.data.as_of ? [] : accounts} rowKey={(a) => a.code} loading={!accounts && !error} error={error} onRetry={() => { void opening.refetch(); void po.refetch(); }} current={at || null} onOpen={(a) => setAt(a.code)} empty="기초 잔액에 넣은 자산, 부채, 자본 계정이 없어요." maxHeight="28rem" />
        <section aria-label="거래처별 금액" className="rounded-2xl border bg-card p-3 text-sm">
          {!cur ? <p className="py-6 text-center text-muted-foreground">왼쪽에서 계정을 고르면 거래처별 금액을 적을 수 있어요.</p> : (
            <>
              <h3 className="font-semibold"><span className="mr-1.5 tabular-nums text-muted-foreground">{cur.code}</span>{cur.name}<span className="ml-2 text-xs font-normal text-muted-foreground">{cur.opening < 0 ? "대변 잔액" : "차변 잔액"}</span></h3>
              {cur.locked ? (
                <>
                  <p className="mt-1.5 text-muted-foreground">이 계정은 기초 잔액에서 이미 거래처를 적었어요. 두 곳에 적으면 겹치므로 여기서는 보기만 해요. 고치려면 <Link className="underline" to={pick.link("opening")}>전기이월</Link>에서 고쳐 주세요.</p>
                  <ul className="mt-2 divide-y rounded-xl border">{locked.map((l, i) => <li key={i} className="flex justify-between gap-2 px-3 py-1.5"><span className="min-w-0 truncate">{l.p}</span><Money v={l.dr || l.cr} /></li>)}</ul>
                </>
              ) : (
                <>
                  <div className="mt-2 space-y-1.5">
                    {mine.length === 0 && <p className="text-muted-foreground">아직 나눈 거래처가 없어요.</p>}
                    {mine.map((r, i) => (
                      <div key={r.id} className="grid grid-cols-[1fr_8.5rem_auto] items-center gap-1.5 max-sm:grid-cols-[1fr_7rem_auto]">
                        <PartnerPick value={r.partner} onChange={(name) => up(r.id, { partner: name })} label={`${i + 1}째 거래처`} disabled={!canWrite} dense />
                        <MoneyInput label={`${i + 1}째 금액`} value={fmt(r.amount)} onChange={(s) => up(r.id, { amount: parseMoney(s) ?? 0 })} disabled={!canWrite} className="h-9" />
                        <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label={`${i + 1}째 줄 지우기`} disabled={!canWrite} onClick={() => setRows((l) => l.filter((x) => x.id !== r.id))}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    ))}
                  </div>
                  {canWrite && <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setRows((l) => [...l, { id: seq++, code: at, partner: "", amount: mine.length ? 0 : 0 }])}><Plus className="mr-1 h-4 w-4" />거래처 더하기</Button>}
                  <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 rounded-xl bg-primary/5 px-3 py-2 tabular-nums">
                    <dt>계정 금액</dt><dd className="text-right">{money(Math.abs(cur.opening))}</dd>
                    <dt>거래처 합계</dt><dd className="text-right">{money(Math.abs(cur.sum))}</dd>
                    <dt className="font-semibold">차액</dt><dd className={cn("text-right font-semibold", cur.gap === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-300")}>{cur.gap === 0 ? "맞아요" : money(Math.abs(cur.gap))}</dd>
                  </dl>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
