import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronRight, CircleAlert, Eye, EyeOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page/PageParts";
import { MoreMenu } from "@/components/page/MoreMenu";
import { FlowChart } from "@/components/management/FlowChart";
import { SalesChart } from "@/components/management/SalesChart";
import { Fold, Go, Row, Section, SectionsProvider, Tile, VersusText } from "@/components/management/ManagementParts";
import { callRpc } from "@/lib/callRpc";
import { dayLabel, whenLabel } from "@/lib/due";
import { FLOW_LABEL, bankQuiet, blockedList, boardSummary, flowView, notices, payableTotal, peopleLoad, salesRows, salesTotal, lateVisits, type Overview } from "@/lib/management";
import { manwon, toYmd } from "@/lib/performanceStats";
import { cn } from "@/lib/utils";

const HIDE = "management.hide", EXACT = "management.won";
const read = (k: string) => { try { return localStorage.getItem(k) === "1"; } catch { return false; } };
function useRemembered(key: string): [boolean, () => void] {
  const [on, set] = useState(() => read(key));
  return [on, () => set((v) => { try { localStorage.setItem(key, v ? "0" : "1"); } catch { /* 기억 못 해도 지금은 바뀐다 */ } return !v; })];
}

/** 경영 현황: 아침에 휴대폰으로 한 번 보는 화면. 볼 것 → 돈 → 일 → 재고, 자세한 것은 접어 둔다 */
export default function ManagementPage() {
  const [hide, toggleHide] = useRemembered(HIDE);
  const [exact, toggleExact] = useRemembered(EXACT);
  const { data: o, isLoading, isFetching, error, refetch, dataUpdatedAt } = useQuery({ queryKey: ["management"], staleTime: 5 * 60_000, queryFn: () => callRpc<Overview>("management_overview") });
  const won = (n: number) => (hide ? "●●●" : n === 0 ? "0원" : exact ? `${Math.round(n).toLocaleString("ko-KR")}원` : Math.abs(n) < 10_000 ? `${Math.round(n).toLocaleString("ko-KR")}원` : manwon(n));
  const today = o?.today ?? "";
  const view = useMemo(() => (o?.bank ? flowView(o.bank.balance, o.flow, o.today) : null), [o]);
  const [allNotices, setAllNotices] = useState(false);

  const head = (
    <PageHeader title="경영 현황" sub={o ? `${dayLabel(today)} ${new Date(dataUpdatedAt).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })}에 센 숫자` : "이번 달 매출과 들어오고 나갈 돈, 밀린 일을 한눈에 봐요"}
      actions={<>
        <Button variant="outline" className="h-11 gap-1.5 rounded-xl bg-card" onClick={toggleHide} aria-pressed={hide}>{hide ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}{hide ? "숫자 보기" : "숫자 가리기"}</Button>
        <Button variant="outline" className="h-11 w-11 shrink-0 rounded-xl bg-card p-0" aria-label="다시 세기" title="다시 세기" disabled={isFetching} onClick={() => refetch()}><RefreshCw className={cn("h-4 w-4", isFetching && "animate-spin")} /></Button>
        <MoreMenu actions={[{ label: exact ? "만원 단위로 보기" : "원 단위로 보기", onSelect: toggleExact }, { label: "실적 현황 (지점·사람별)", to: "/dashboard/stats" }]} />
      </>} />
  );
  if (isLoading) return <div className="mx-auto max-w-5xl space-y-4">{head}<Skeleton className="h-32 rounded-3xl" /><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24 rounded-3xl" />)}</div><Skeleton className="h-64 rounded-3xl" /></div>;
  if (error || !o) return <div className="mx-auto max-w-5xl space-y-4">{head}<div className="space-y-3 rounded-3xl border bg-card p-6 text-center"><p className="text-sm text-muted-foreground">{(error as Error | null)?.message ?? "불러오지 못했어요"}</p><Button variant="outline" onClick={() => refetch()}>다시 불러오기</Button></div></div>;

  const list = notices(o, won), blocked = blockedList(o), sales = o.sales ? salesTotal(o.sales) : null, pay = payableTotal(o), quiet = bankQuiet(o);
  const board = o.board ? boardSummary(o.board, today) : null, people = peopleLoad(o), late = lateVisits(o), openVisits = (o.visits?.open ?? []).filter((v) => v.status !== "보류").length;
  const r = o.receivable, shown = allNotices ? list : list.slice(0, 4);
  const out30 = view?.sums[0];
  const upcoming = o.flow.filter((f) => f.kind !== "maturity");

  return (
    <SectionsProvider>
    <div className="mx-auto max-w-5xl space-y-3 break-keep sm:space-y-4">
      {head}

      <section aria-label="볼 것" className="overflow-hidden rounded-3xl border border-border/70 bg-card card-shadow">
        {list.length === 0 ? (
          <p className="flex min-h-14 items-center gap-2.5 px-5 py-4 text-[15px] font-semibold"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />오늘 급하게 볼 것은 없어요</p>
        ) : (
          <>
            <h2 className="px-5 pb-1 pt-4 text-[17px] font-bold tracking-tight">볼 것 <span className="font-semibold tabular-nums text-muted-foreground">{list.length}</span></h2>
            <ul className="px-2 pb-2">
              {shown.map((n) => {
                const cls = "flex min-h-[52px] items-center gap-3 rounded-2xl px-3 py-2 hover:bg-foreground/[0.04]";
                const body = <>{n.tone === "bad" ? <CircleAlert className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" aria-label="급함" /> : <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-label="확인" />}<span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold leading-snug">{n.text}</span>{n.sub && <span className="block truncate text-[13px] text-muted-foreground">{n.sub}</span>}</span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></>;
                return <li key={n.key}><Go to={n.to} className={cls}>{body}</Go></li>;
              })}
            </ul>
            {list.length > 4 && <button type="button" onClick={() => setAllNotices((v) => !v)} className="flex min-h-11 w-full items-center justify-center border-t text-[13px] font-medium text-muted-foreground hover:text-foreground">{allNotices ? "접기" : `${list.length - 4}가지 더 보기`}</button>}
          </>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {sales && <Tile label="이번 달 매출" value={won(sales.amt)} to="#sales" sub={<VersusText label="지난달" v={sales.prev} before={won(sales.prevAmt)} />} />}
        {o.bank && (o.bank.n > 0 ? <Tile label="지금 통장" value={won(o.bank.balance)} to="/bank?tab=tx" warn={quiet != null} sub={quiet != null ? `${quiet}일째 새 거래가 없어요` : `통장 ${o.bank.n}개 합`} /> : <Tile label="지금 통장" value="–" to="/bank" sub="통장을 등록하면 보여요" />)}
        {r && <Tile label="받을 돈" value={won(r.total)} to="/receivables?tab=app" sub={`이번 달 ${won(r.month_in)} 들어옴`} />}
        {pay != null && <Tile label="줄 돈" value={won(pay)} to="#pay" sub={out30 ? `30일 안에 ${won(out30.out)}` : "거래처·얀마"} />}
      </div>

      <div className="grid items-start gap-2.5 sm:gap-4 lg:grid-cols-2">
        <div className="contents lg:block lg:min-w-0 lg:space-y-4">
          {o.sales && sales && (
            <Section id="sales" title="이번 달 매출" brief={won(sales.amt)} to="/dashboard/stats" linkLabel="실적 현황">
              <p className="hidden text-2xl font-bold lg:block">{won(sales.amt)}</p>
              <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground"><VersusText label="지난달 같은 날까지" v={sales.prev} before={won(sales.prevAmt)} /><VersusText label="작년 같은 날까지" v={sales.year} before={won(sales.yearAmt)} /></p>
              <div className="mt-2 divide-y">
                {salesRows(o.sales).map((k) => <Row key={k.key} label={k.label} to={k.to} value={won(k.amt)} sub={<span className="flex flex-wrap gap-x-2">{k.n.toLocaleString("ko-KR")}{k.unit} <VersusText label="지난달" v={k.prev} before={won(k.prevAmt)} /><VersusText label="작년" v={k.year} before={won(k.yearAmt)} /></span>} />)}
              </div>
              {o.sales.slip.n > 0 && <p className="mt-1 text-xs text-muted-foreground">미수금 관리 「거래 입력」으로 적은 {o.sales.slip.n}건 {won(o.sales.slip.amt)}은 여기 합계에 안 들어 있어요.</p>}
              <Fold label="달마다 보기"><SalesChart months={o.sales.months} won={won} /></Fold>
            </Section>
          )}

          {view && o.bank && o.bank.n > 0 && (
            <Section id="flow" title="앞으로 60일 통장 (예상)" brief={won(view.sums[1].end)} bad={view.low.balance < 0} to="/bank" linkLabel="통장·자금">
              <FlowChart view={view} rows={o.flow} today={today} won={won} />
              <table className="mt-2 w-full text-right text-[13px] tabular-nums">
                <thead><tr className="text-xs text-muted-foreground"><th className="text-left font-medium"> </th><th className="font-medium">들어올 돈</th><th className="font-medium">나갈 돈</th><th className="font-medium">그때 통장</th></tr></thead>
                <tbody>{view.sums.map((s) => <tr key={s.days} className="border-t"><td className="py-2 text-left">{s.days}일 안</td><td>{won(s.in)}</td><td>{won(s.out)}</td><td className={cn("font-semibold", s.end < 0 && "text-red-700 dark:text-red-300")}>{won(s.end)}</td></tr>)}</tbody>
              </table>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">전산에 적힌 입금 약속·외상 갚는 날·얀마 어음과 정산서·대출 이자만 셌어요. 앞으로 생길 매출, 월급, 세금, 카드값은 안 들어 있어요. 지난 나갈 돈은 오늘 나가는 것으로 봤어요.</p>
              {view.maturities.map((m) => <Row key={m.url} label={m.title} sub={`${dayLabel(m.on, today)} · 연장하지 않으면 갚을 돈이에요`} value={won(-m.amt)} to={m.url} />)}
              {upcoming.length > 0 && <Fold label={`들고 날 돈 ${upcoming.length}가지`}><div className="divide-y">{upcoming.map((f, i) => <Row key={i} label={f.title} sub={`${f.on < today ? `${dayLabel(f.on)} 지남` : dayLabel(f.on, today)} · ${FLOW_LABEL[f.kind]}`} value={`${f.amt > 0 ? "+" : "−"}${won(Math.abs(f.amt))}`} to={f.url} />)}</div></Fold>}
            </Section>
          )}

          {r && (
            <Section id="receive" title="받을 돈" brief={won(r.total)} to="/receivables?tab=app" linkLabel="미수금 관리">
              <div className="divide-y">
                <Row label="미수금 모두" sub={`${r.n.toLocaleString("ko-KR")}명`} value={won(r.total)} to="/receivables?tab=app" />
                {r.overdue_n > 0 && <Row label="받을 날이 지난 것" sub={`${r.overdue_n}건`} value={won(r.overdue)} to="/receivables?tab=app" tone="bad" />}
                <Row label="이번 달 입금 약속" sub={r.promise.n ? `${r.promise.n}건 · ${won(r.promise.received)} 들어옴` : "적힌 약속이 없어요"} value={won(r.promise.promised)} to="/receivables?tab=promise" />
                {r.promise.late_n > 0 && <Row label="약속한 날이 지난 것" sub={`${r.promise.late_n}건${r.promise.unknown_n ? ` · ${r.promise.unknown_n}건은 천년경영 원장을 올려야 알 수 있어요` : ""}`} value={won(r.promise.late_amt)} to="/receivables?tab=promise" tone="bad" />}
                <Row label="반년 넘게 거래도 입금도 없는 미수" sub={`${r.old.n.toLocaleString("ko-KR")}명`} value={won(r.old.amt)} to="/receivables?tab=app" />
              </div>
              {(r.promise.late.length > 0 || r.old.top.length > 0) && (
                <Fold label="누구인지 보기">
                  {r.promise.late.length > 0 && <><p className="pt-1 text-xs font-semibold text-muted-foreground">약속한 날이 지난 분</p><div className="divide-y">{r.promise.late.map((x, i) => <Row key={i} label={x.name} sub={`${dayLabel(x.on)}까지였어요`} value={won(x.amt)} to={`/customers/${x.id}`} />)}</div></>}
                  {r.old.top.length > 0 && <><p className="pt-2 text-xs font-semibold text-muted-foreground">오래된 미수 (금액 큰 순)</p><div className="divide-y">{r.old.top.map((x) => <Row key={x.id} label={x.name} sub={x.last ? `마지막 거래 ${x.last.replace(/-/g, ".")}` : "거래 줄이 없어요"} value={won(x.amt)} to={`/customers/${x.id}`} />)}</div></>}
                </Fold>
              )}
            </Section>
          )}

          {(o.payable || o.yanmar || o.loans || o.cards) && (
            <Section id="pay" title="줄 돈" brief={pay != null ? won(pay) : ""}>
              <div className="divide-y">
                {o.payable && <Row label="거래처 외상" sub={`${o.payable.n}곳${o.payable.late_n ? ` · 날짜 지난 것 ${won(o.payable.late)}` : ""}${o.payable.nodate_n ? ` · 갚을 날 안 적은 것 ${o.payable.nodate_n}건` : ""}`} value={won(o.payable.total)} to="/purchases?tab=payable" />}
                {o.yanmar && <Row label="얀마 어음" sub={o.yanmar.bills_n ? `${o.yanmar.bills_n}장` : "남은 어음이 없어요"} value={won(o.yanmar.bills)} to="/purchases?tab=settle" />}
                {o.yanmar?.cash.map((c) => <Row key={`${c.branch}${c.month}`} label={`얀마 정산서 현금 · ${c.branch}`} sub={`${Number(c.month.slice(5, 7))}월분 · ${dayLabel(c.on, today)}까지`} value={won(c.amt)} to="/purchases?tab=settle" />)}
                {o.cards && <Row label="이번 달 카드로 쓴 돈" sub={`지난달 ${won(o.cards.prev)} · 결제일은 전산에 없어요`} value={won(o.cards.cur)} to="/expenses" />}
                {o.loans && o.loans.n > 0 && <Row label="대출 남은 돈" sub={`${o.loans.n}건${o.loans.next ? ` · 가장 가까운 만기 ${dayLabel(o.loans.next, today)}` : ""}`} value={won(o.loans.balance)} to="/bank?tab=loan" />}
                {o.payroll && <Row label="월급 (회사 부담 보험료까지)" sub={`${Number(o.payroll.month.slice(5, 7))}월 · ${o.payroll.people}명 합계`} value={won(o.payroll.amt)} />}
              </div>
              {!!o.payable?.hq && <p className="mt-1 text-xs text-muted-foreground">매입 관리 「미지급」에는 얀마 본사 {won(o.payable.hq)}이 더 들어 있어요. 여기서는 어음과 정산서로 셌어요.</p>}
              {!!o.payable?.top.length && <Fold label="외상 많은 거래처"><div className="divide-y">{o.payable.top.map((x) => <Row key={x.id} label={x.name} value={won(x.amt)} to={`/purchases?tab=ledger&vendor=${x.id}`} />)}</div></Fold>}
            </Section>
          )}
        </div>

        <div className="contents lg:block lg:min-w-0 lg:space-y-4">
          {(board || o.visits) && (
            <Section id="work" title="일" brief={[board && `수리 ${board.total}건`, o.visits && `방문 ${openVisits}건`].filter(Boolean).join(" · ")} to={board ? "/dashboard/operations" : "/onsite-repairs"} linkLabel={board ? "작업현황판" : "방문수리"}>
              {board && (
                <div className="grid grid-cols-3 gap-2">
                  {board.stages.map((s) => <Link key={s.stage} to="/dashboard/operations" className="flex min-h-14 flex-col justify-center rounded-2xl bg-muted/50 px-3 py-1.5 hover:bg-muted"><span className="text-xs text-muted-foreground">{s.stage}</span><span className="text-lg font-bold tabular-nums leading-tight">{s.n}</span></Link>)}
                </div>
              )}
              <div className="mt-1 divide-y">
                {o.visits && <Row label="남은 방문수리" sub={late.length ? `가기로 한 날이 지난 것 ${late.length}건` : undefined} value={`${openVisits}건`} to="/onsite-repairs" />}
                {!!o.visits?.need && <Row label="수리 기록 없는 완료 방문" sub="기록이 없으면 청구도 안 돼요" value={`${o.visits.need}건`} to="/onsite-repairs?need=1" tone="bad" />}
              </div>
              {!!board?.stale.length && <Fold label={`2주 넘게 그대로인 일 ${board.stale.length}건`}><div className="divide-y">{board.stale.slice(0, 15).map((s) => <Row key={s.row.id} label={[s.row.name, s.row.machine].filter(Boolean).join(" · ") || "이름 없음"} sub={[s.row.branch, s.stage, s.row.tech].filter(Boolean).join(" · ")} value={`${s.days}일`} to="/dashboard/operations" />)}</div></Fold>}
            </Section>
          )}

          {people.length > 0 && (
            <Section id="people" title="사람별 일감" brief={o.off_today.length ? `오늘 휴가 ${o.off_today.length}명` : `${people.length}명`} to={o.sales ? "/dashboard/stats?view=tech" : undefined} linkLabel="실적 현황" note={o.off_today.length ? `오늘 휴가 ${o.off_today.join(", ")}` : undefined}>
              <table className="w-full text-right text-[13px] tabular-nums">
                <thead><tr className="text-xs text-muted-foreground"><th className="pb-1 text-left font-medium">이름</th>{o.board && <th className="font-medium">남은 수리</th>}{o.visits && <th className="font-medium">남은 방문</th>}{o.done_by && <th className="font-medium">이번 달 끝냄</th>}</tr></thead>
                <tbody>{people.slice(0, 12).map((p) => <tr key={p.name} className="border-t"><td className="py-2.5 text-left text-[15px]">{p.name}{p.off && <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">휴가</span>}</td>{o.board && <td className={cn(!p.board && "text-muted-foreground")}>{p.board}</td>}{o.visits && <td className={cn(!p.visits && "text-muted-foreground")}>{p.visits}</td>}{o.done_by && <td className={cn(!p.done && "text-muted-foreground")}>{p.done}</td>}</tr>)}</tbody>
              </table>
              <p className="mt-2 text-xs text-muted-foreground">같이 한 일은 각자 한 건씩 셌어요. 남은 수리는 아직 안 고친 것만이에요.</p>
            </Section>
          )}

          {(o.stock.machines || o.stock.parts) && (
            <Section id="stock" title="재고 금액" brief={won((o.stock.machines?.amt ?? 0) + (o.stock.parts?.amt ?? 0))}>
              <div className="divide-y">
                {o.stock.machines && <Row label="기계" sub={`${o.stock.machines.n}대${o.stock.machines.missing ? ` · 매입가 모르는 ${o.stock.machines.missing}대는 빠짐` : ""}${o.stock.machines.old ? ` · 1년 넘은 것 ${o.stock.machines.old}대` : ""}`} value={won(o.stock.machines.amt)} to="/used-machines?view=profit" />}
                {o.stock.parts && <Row label="부품" sub={`${o.stock.parts.n.toLocaleString("ko-KR")}가지${o.stock.parts.missing ? ` · 단가 모르는 ${o.stock.parts.missing}가지는 빠짐` : ""}`} value={won(o.stock.parts.amt)} to="/accounting?tab=stock" />}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">사 온 값(부가세 빼고)으로 셌어요. 파는 값이 아니에요.</p>
            </Section>
          )}

          {blocked.length > 0 && (
            <Section id="blocked" title="정리가 막힌 것" brief={`${blocked.length}가지`} note="정리하지 않으면 장부 숫자가 틀려요.">
              <div className="divide-y">{blocked.map((b) => <Row key={b.key} label={b.label} value={`${b.n.toLocaleString("ko-KR")}${b.unit}`} to={b.to} />)}</div>
            </Section>
          )}

          <Section id="due" title="다가오는 기한" brief={o.due.items.length ? [o.due.late && `지난 것 ${o.due.late}`, `일주일 안 ${o.due.today + o.due.week}`].filter(Boolean).join(" · ") : "없음"} to="/due" linkLabel="모두 보기">
            {o.due.items.length ? <div className="divide-y">{o.due.items.map((d, i) => <Row key={i} label={d.title} sub={`${dayLabel(d.on, today)} · ${d.area}`} value={whenLabel(d.days)} to={d.url} tone={d.days < 0 ? "bad" : undefined} />)}</div> : <p className="py-2 text-sm text-muted-foreground">일주일 안에는 없어요.</p>}
          </Section>
        </div>
      </div>
      {o.bank && o.bank.n > 0 && o.bank.last_at && <p className="text-center text-xs text-muted-foreground">통장은 {dayLabel(toYmd(o.bank.last_at) ?? today, today)} 거래까지 들어 있어요.</p>}
    </div>
    </SectionsProvider>
  );
}
