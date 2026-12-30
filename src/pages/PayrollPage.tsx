import { useNavigate, useSearchParams } from "react-router-dom";
import { ListChecks, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, SectionNav } from "@/components/page/PageParts";
import { CompareBoard } from "@/components/payroll/CompareBoard";
import { Card, MonthStep, Note, selectClass } from "@/components/payroll/PayParts";
import { useBackRun, usePayMonth, usePayMonths, usePayrollAccess, usePinned } from "@/components/payroll/payrollData";
import { PayRunBoard } from "@/components/payroll/PayRunBoard";
import { PeopleTerms } from "@/components/payroll/PeopleTerms";
import { RatesSettings } from "@/components/payroll/RatesSettings";
import { RemitBoard } from "@/components/payroll/RemitBoard";
import { Viewers } from "@/components/payroll/Viewers";
import { WorkClose } from "@/components/payroll/WorkClose";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useFlowActions } from "@/hooks/useFlow";
import { useUserRole } from "@/hooks/useUserRole";
import { runPath } from "@/lib/flows";
import { todayKst } from "@/lib/kstDate";
import { monthShort, shiftMonth, type PayMonths } from "@/lib/payroll";
import { PAYROLL_SECTIONS, validTab, withoutTabs } from "@/lib/sectionTabs";
import { cn } from "@/lib/utils";

/** 처음 열 달: 아직 안 끝난 가장 이른 달, 없으면 지난달 */
function firstMonth(d: PayMonths, company: string): string {
  const now = todayKst().slice(0, 7), prev = shiftMonth(now, -1), start = d.companies.find((c) => c.id === company)?.first_month ?? prev;
  const mine = d.runs.filter((r) => r.company_id === company), open = mine.filter((r) => r.status === "작성중" || r.issued < r.people || r.unpaid > 0).map((r) => r.month).sort();
  if (open.length) return open[0];
  const last = mine.map((r) => r.month).sort().at(-1);
  const next = last ? shiftMonth(last, 1) : start;
  return next > now ? now : next < start ? start : next;
}

const lastMonth = (d: PayMonths, company: string, fixed: boolean) => d.runs.filter((r) => r.company_id === company && (!fixed || r.status === "확정")).map((r) => r.month).sort().at(-1);

/** 급여: 명단에 있는 사람만. 화면 전체를 도우미가 읽지 못하게 표시한다 (data-help-private) */
export default function PayrollPage() {
  const { userId } = useUserRole(), { data: level, isLoading } = usePayrollAccess(userId);
  if (isLoading) return <Skeleton className="h-96 rounded-3xl" />;
  if (!level) return (
    <div className="space-y-4"><PageHeader title="급여" />
      <Card><h2 className="flex items-center gap-2 text-lg font-bold"><Lock className="h-5 w-5 shrink-0" />정해진 사람만 볼 수 있어요</h2><p className="mt-1 text-[15px] leading-relaxed text-muted-foreground [word-break:keep-all]">급여는 관리자라도 저절로 보이지 않아요. 필요하면 대표에게 말해 주세요. 내 명세서는 「내 급여」에서 볼 수 있어요.</p></Card></div>
  );
  return <Inside owner={level === "owner"} />;
}

function Inside({ owner }: { owner: boolean }) {
  const [params, setParams] = useSearchParams(), navigate = useNavigate();
  const { data: list, error } = usePayMonths(), { open } = useFlowActions();
  // 「순서대로 하기」에서 왔으면 그 달과 회사를 그대로 이어 본다
  const flow = useBackRun();
  const groups = withoutTabs(PAYROLL_SECTIONS, owner ? [] : ["viewers"]), tab = validTab(groups, params.get("tab"));
  const company = params.get("company") ?? flow.company ?? list?.companies.find((c) => c.first_month)?.id ?? list?.companies[0]?.id ?? "";
  const after = tab === "remits" || tab === "compare";   // 이 두 화면은 이미 계산한 달을 본다
  const guess = usePinned(`${company}|${after ? tab : ""}`, list && company ? (after ? lastMonth(list, company, tab === "remits") : undefined) ?? firstMonth(list, company) : undefined), month = params.get("month") ?? flow.month ?? guess;
  const needs = tab === "run" || tab === "remits" || tab === "compare";
  const { data: m, error: monthError } = usePayMonth(needs && list ? company : undefined, month || undefined);
  const go = (x: Record<string, string>) => { const n = new URLSearchParams(params); for (const [k, v] of Object.entries(x)) { if (v) n.set(k, v); else n.delete(k); } if (!("who" in x)) n.delete("who"); setParams(n, { replace: true }); };
  const asked = list?.runs.filter((r) => r.questions > 0) ?? [], firms = list?.companies ?? [], used = firms.filter((c) => c.first_month), show = used.length ? used : firms;
  const start = () => open.mutate({ flow: "payday", subject: month, title: `${monthShort(month)} 월급${used.length > 1 ? ` · ${firms.find((c) => c.id === company)?.name ?? ""}` : ""}`, company, due: m?.pay_date ?? null }, { onSuccess: (id) => navigate(runPath(id)), onError: (e) => toast.error((e as Error).message) });
  return (
    <div className="space-y-4" data-help-private>
      <PageHeader title="급여" sub="근태 확정부터 명세서까지. 정해진 사람만 봐요"
        actions={tab === "run" && m?.settings && m.can ? <Button variant="outline" className="h-11 gap-1.5 rounded-xl" disabled={open.isPending} onClick={start}>{open.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ListChecks className="h-4 w-4" />}순서대로 하기</Button> : undefined} />
      <SectionNav label="급여 화면" groups={groups} value={tab} counts={{ run: asked.reduce((n, r) => n + r.questions, 0) }} onChange={(v) => go({ tab: v })} />
      {error ? <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card> : !list ? <Skeleton className="h-96 rounded-3xl" /> : <>
        {needs && <div className={cn("grid gap-2.5", show.length > 1 && "sm:grid-cols-[1fr_1fr] lg:max-w-2xl", show.length <= 1 && "sm:max-w-xs")}>
          {show.length > 1 && <select aria-label="사업자" value={company} onChange={(e) => go({ company: e.target.value, month: "" })} className={cn(selectClass, "bg-card font-semibold")}>{show.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
          {month && <MonthStep month={month} onChange={(v) => go({ month: v })} max={shiftMonth(todayKst().slice(0, 7), 1)} />}</div>}
        {tab === "run" && asked.filter((r) => r.month !== month || r.company_id !== company).map((r) => <Note key={r.id}>{monthShort(r.month)} 명세서에 물어본 것이 {r.questions}건 있어요. <button type="button" className="font-semibold underline underline-offset-4" onClick={() => go({ company: r.company_id, month: r.month })}>보러 가기</button></Note>)}
        {monthError && needs ? <Card><p className="text-sm text-destructive">{(monthError as Error).message}</p></Card>
          : tab === "work" ? <WorkClose /> : tab === "terms" ? <PeopleTerms /> : tab === "rates" ? <RatesSettings company={company} /> : tab === "viewers" ? <Viewers />
          : tab === "remits" ? <RemitBoard m={m} company={company} month={month} /> : tab === "compare" ? <CompareBoard m={m} company={company} month={month} /> : <PayRunBoard m={m} company={company} month={month} />}
      </>}
    </div>
  );
}
