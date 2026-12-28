import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Plus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Note, Retry, Warn } from "@/components/accounting/AccParts";
import { MoreMenu } from "@/components/page/MoreMenu";
import { addDaysKst, todayKst } from "@/lib/kstDate";
import { byMonth, dueTone, groupItems, isOpen, questions, type TaxCompany, type TaxGroup, type TaxItem } from "@/lib/taxCalendar";
import { cn } from "@/lib/utils";
import { TaxProfileDialog, TaxTaskDialog } from "./TaxDialogs";
import { md, useTaxCalendar, won } from "./vatData";

export const DUE_CLASS = { late: "bg-red-500/15 text-red-700 dark:text-red-300", soon: "bg-amber-500/15 text-amber-800 dark:text-amber-300", later: "bg-muted text-muted-foreground" } as const;
const STATE_CLASS: Record<string, string> = { "할 일": "bg-muted text-muted-foreground", "자료 보냄": "bg-sky-500/15 text-sky-700 dark:text-sky-300", 신고됨: "bg-primary/10 text-primary", 냄: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", "해당 없음": "bg-muted text-muted-foreground" };

/** 기한 하나: 제목과 날짜, 그 아래 사업자마다 한 줄 (누르면 상태·금액 적기) */
export function TaxGroupCard({ g, companies, today, onPick }: { g: TaxGroup; companies: TaxCompany[]; today: string; onPick: (i: TaxItem) => void }) {
  const t = dueTone(g.due_on, today), i0 = g.items[0], done = g.open === 0;
  return (
    <div className={cn("rounded-2xl border bg-card px-3 py-3", done && "opacity-75")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1"><p className="font-semibold [word-break:keep-all]">{g.title}</p>
          <p className="text-xs text-muted-foreground">{md(g.due_on)}까지{i0.period_from && i0.period_to ? ` · ${i0.period_from.slice(2).replace(/-/g, ".")} ~ ${i0.period_to.slice(2).replace(/-/g, ".")}` : ""}</p></div>
        {!i0.sure && <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">세무사 확인</span>}
        {done ? <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><Check className="h-4 w-4" />끝</span> : <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", DUE_CLASS[t.tone])}>{t.text}</span>}
      </div>
      {i0.note && <p className="mt-1.5 text-xs text-muted-foreground [word-break:keep-all]">{i0.note}</p>}
      <ul className="mt-2 space-y-1">{g.items.map((i) => (
        <li key={`${i.company_id}|${i.period_key}|${i.rule_key}`}>
          <button type="button" onClick={() => onPick(i)} className="flex min-h-11 w-full items-center gap-2 rounded-xl bg-muted/40 px-3 py-1.5 text-left hover:bg-muted/70">
            <span className="min-w-0 flex-1 truncate text-sm">{i.company_id ? companies.find((c) => c.id === i.company_id)?.name ?? "사업자" : "우리 회사 공통"}
              {i.amount != null && <span className="block text-xs font-semibold tabular-nums">{i.amount < 0 ? `돌려받을 돈 ${won(-i.amount)}` : won(i.amount)}</span>}</span>
            <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", STATE_CLASS[i.state])}>{i.state === "할 일" ? "적기" : i.state === "신고됨" && isOpen(i) ? "낼 돈 남음" : i.state}</span>
          </button>
        </li>
      ))}</ul>
    </div>
  );
}

/** 세무·마감 「세무 달력」: 신고·납부 기한과 낸 금액. 신고는 세무사와 홈택스에서 하고 여기에는 결과만 적는다 */
export function TaxCalendarBoard() {
  const today = todayKst();
  const [params] = useSearchParams();
  const [year, setYear] = useState(Math.max(2027, Number((params.get("d") ?? today).slice(0, 4))));
  const { data, isLoading, error, refetch, isFetching } = useTaxCalendar(`${year}-01-01`, `${year}-12-31`);
  const [task, setTask] = useState<TaxItem | "new" | null>(null);
  const [profile, setProfile] = useState(false);
  const [past, setPast] = useState(false);
  const [far, setFar] = useState(false);
  const companies = data?.companies ?? [];
  const months = useMemo(() => byMonth(groupItems(data?.items ?? [], (data?.companies ?? []).map((c) => c.id))), [data]);
  const old = months.filter(([m, gs]) => m < today.slice(0, 7) && gs.every((g) => !g.open)), rest = months.filter((x) => past || !old.includes(x)), ask = questions(companies);
  // 가까운 석 달만 먼저. 링크로 온 날짜가 더 뒤면 거기까지
  const near = [addDaysKst(100), params.get("d") ?? ""].sort()[1].slice(0, 7), show = far ? rest : rest.filter(([m], i) => m <= near || i === 0), hidden = rest.length - show.length;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="flex h-11 items-center rounded-xl border bg-card">
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="지난해" disabled={year <= 2027} onClick={() => setYear(year - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="px-1 font-bold tabular-nums">{year}년</span>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="다음 해" onClick={() => setYear(year + 1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <Button variant="outline" className="ml-auto h-11 gap-1.5 rounded-xl" onClick={() => setProfile(true)}><Settings2 className="h-4 w-4" />해당되는 일<span className="hidden sm:inline"> 고르기</span></Button>
        {data?.can && <MoreMenu className="w-11" actions={[{ label: "기한 직접 넣기", icon: Plus, onSelect: () => setTask("new") }]} />}
      </div>
      {ask.length > 0 && data?.can && <button type="button" onClick={() => setProfile(true)} className="w-full text-left"><Warn>세무사에게 물어보고 골라 주세요: {ask[0].text}{ask.length > 1 ? ` 말고도 ${ask.length - 1}가지` : ""} <b className="underline underline-offset-2">고르러 가기</b></Warn></button>}
      {error ? <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry> : isLoading ? <Skeleton className="h-72 rounded-3xl" /> : (
        <>
          {old.length > 0 && <button type="button" onClick={() => setPast((v) => !v)} aria-expanded={past} className="flex min-h-11 items-center gap-1 text-sm text-muted-foreground">다 끝난 달 {old.length}개 {past ? "접기" : "보기"}<ChevronDown className={cn("h-4 w-4 transition-transform", past && "rotate-180")} /></button>}
          {show.map(([m, gs]) => (
            <section key={m} className="space-y-2">
              <h2 className="text-lg font-bold">{Number(m.slice(5))}월{m === today.slice(0, 7) && <span className="ml-2 text-sm font-semibold text-primary">이번 달</span>}</h2>
              <div className="grid items-start gap-2 md:grid-cols-2 xl:grid-cols-3">{gs.map((g) => <TaxGroupCard key={g.key} g={g} companies={companies} today={today} onPick={data?.can ? setTask : () => undefined} />)}</div>
            </section>
          ))}
          {hidden > 0 && <Button variant="outline" className="h-11 w-full rounded-2xl" onClick={() => setFar(true)}>{Number(rest[show.length][0].slice(5))}월부터 {hidden}달 더 보기</Button>}
          <Note>주말과 공휴일이면 다음 영업일로 미뤄 두었어요. 12월에 결산하는 회사 기준이에요. 기한은 법이 바뀔 수 있으니 세무사 말이 먼저예요. 신고와 납부는 여기서 되지 않아요.</Note>
        </>
      )}
      {task && <TaxTaskDialog item={task === "new" ? null : task} companies={companies} onClose={() => setTask(null)} />}
      {profile && <TaxProfileDialog companies={companies} can={!!data?.can} onClose={() => setProfile(false)} />}
    </div>
  );
}
