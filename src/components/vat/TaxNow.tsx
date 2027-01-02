import { Link, useNavigate } from "react-router-dom";
import { BookOpen, Building2, CalendarClock, CheckCircle2, ChevronRight, FileSpreadsheet, FileText, Lock, Package, PackageCheck, Play, Percent, TrendingUp, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { Section } from "@/components/accounting/AccParts";
import { useFlowActions, useFlowBoard } from "@/hooks/useFlow";
import { dueText, runPath, type FlowBoardKind, type FlowSuggest } from "@/lib/flows";
import { addDaysKst, todayKst } from "@/lib/kstDate";
import { dueTone, groupItems, questions } from "@/lib/taxCalendar";
import { vatKeys, vatLabel } from "@/lib/vatPrep";
import { cn } from "@/lib/utils";
import { DUE_CLASS } from "./TaxCalendarBoard";
import { keyRange, md, useCompanySplit, useRulesBoard, useTaxCalendar } from "./vatData";

const row = "flex min-h-14 w-full items-center gap-3 px-1 py-2.5 text-left hover:text-primary";

/** 세무·마감 첫 화면: 지금 할 순서, 다가오는 기한, 정해 둘 것. 자세한 표는 맨 아래 */
export function TaxNow() {
  return (
    <div className="space-y-4">
      <Link to="/ai-books" className="flex min-h-14 items-center gap-3 rounded-3xl border bg-card px-4 py-3 hover:border-primary/60">
        <WandSparkles className="h-5 w-5 shrink-0 text-primary" /><span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">AI 경리에게 맡기기</span><span className="block text-xs text-muted-foreground [word-break:keep-all]">통장과 지출을 먼저 보고 쉬운 말로 물어요</span></span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </Link>
      <div className="grid items-start gap-4 lg:grid-cols-2"><Flows /><Upcoming /></div>
      <Unsettled />
      <Tables />
    </div>
  );
}

function Flows() {
  const navigate = useNavigate();
  const { data, isLoading, error } = useFlowBoard();
  const { open } = useFlowActions();
  const kinds = (data ?? []).filter((k) => k.key === "vat_prep" || k.key === "month_close");
  const start = (k: FlowBoardKind, s: FlowSuggest) => open.mutate({ flow: k.key, subject: s.subject, title: s.title, company: s.company, due: s.due_on }, { onSuccess: (id) => navigate(runPath(id)), onError: (e) => toast.error((e as Error).message) });
  const list = kinds.flatMap((k) => [
    ...k.runs.map((r) => ({ key: r.id, title: r.title, due: r.due_on, sub: `${r.total}개 중 ${r.done}개 끝`, go: () => navigate(runPath(r.id)), start: false })),
    ...(k.can ? k.suggest.map((s) => ({ key: `${k.key}|${s.subject}|${s.company}`, title: s.title, due: s.due_on ?? null, sub: k.key === "vat_prep" ? "사업자마다 따로 해요" : "누르면 순서대로 알려 줘요", go: () => start(k, s), start: true })) : []),
  ]).sort((a, b) => Number(a.start) - Number(b.start) || (a.due ?? "9").localeCompare(b.due ?? "9"));
  return (
    <Section title="지금 할 일" action={<Link to="/flow" className="text-xs text-primary hover:underline">다른 순서</Link>}>
      {error ? <p className="text-sm text-destructive">{(error as Error).message}</p> : isLoading ? <Skeleton className="h-28 rounded-2xl" /> : !list.length ? <Done text="지금 할 순서가 없어요. 월말이나 신고철이 되면 여기에 나와요." /> : (
        <ul className="divide-y">{list.map((x) => (
          <li key={x.key}><button type="button" disabled={open.isPending} onClick={x.go} className={row}>
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold [word-break:keep-all]">{x.title}</span><span className="block text-xs text-muted-foreground">{[x.sub, dueText(x.due, todayKst())].filter(Boolean).join(" · ")}</span></span>
            <span className={cn("inline-flex h-10 shrink-0 items-center gap-1 rounded-xl px-3.5 text-sm font-semibold", x.start ? "border text-foreground" : "bg-primary text-primary-foreground")}><Play className="h-3.5 w-3.5" />{x.start ? "시작" : "이어 하기"}</span>
          </button></li>
        ))}</ul>
      )}
    </Section>
  );
}
const Done = ({ text }: { text: string }) => <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />{text}</p>;

function Upcoming() {
  const today = todayKst();
  const { data, isLoading, error } = useTaxCalendar(addDaysKst(-90), addDaysKst(45));
  const groups = groupItems(data?.items ?? []).filter((g) => g.open), show = groups.slice(0, 5);
  return (
    <Section title="다가오는 세금" action={<Link to="/accounting?tab=calendar" className="text-xs text-primary hover:underline">세무 달력</Link>}>
      {error ? <p className="text-sm text-destructive">{(error as Error).message}</p> : isLoading ? <Skeleton className="h-28 rounded-2xl" /> : !show.length ? <Done text="45일 안에 낼 것이 없어요." /> : (
        <ul className="divide-y">{show.map((g) => {
          const t = dueTone(g.due_on, today);
          return <li key={g.key}><Link to={`/accounting?tab=calendar&d=${g.due_on}`} className={row}><span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold [word-break:keep-all]">{g.title}</span><span className="block text-xs text-muted-foreground">{md(g.due_on)}까지{g.open > 1 ? ` · 사업자 ${g.open}곳` : ""}</span></span><span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", DUE_CLASS[t.tone])}>{t.text}</span></Link></li>;
        })}</ul>
      )}
      {groups.length > show.length && <p className="text-xs text-muted-foreground">그 밖에 {groups.length - show.length}가지가 더 있어요.</p>}
    </Section>
  );
}

/** 한 번 정하면 없어지는 것들. 다 했으면 아예 안 보인다 */
function Unsettled() {
  const key = vatKeys(todayKst())[0], [from, to] = keyRange(key);
  const { data: b } = useRulesBoard();
  const { data: split } = useCompanySplit(from, to, !!b && b.companies.length > 1);
  const { data: cal } = useTaxCalendar(addDaysKst(-90), addDaysKst(45));
  const ask = questions(cal?.companies ?? []).length;
  const list = [
    b && b.companies.length > 1 && !b.rules.length && { t: "어느 사업자 일인지 정하기", s: "업무와 지점마다 한 번만 고르면 돼요", to: "/accounting?tab=company" },
    split && split.has_rules && split.unknown_n > 0 && { t: `사업자를 모르는 거래 ${split.unknown_n.toLocaleString("ko-KR")}건`, s: `${vatLabel(key)} 것만 셌어요`, to: "/accounting?tab=company" },
    ask > 0 && cal?.can && { t: `세무사에게 물어볼 것 ${ask}가지`, s: "원천세를 매달 내는지 같은 것을 고르면 달력이 맞춰져요", to: "/accounting?tab=calendar" },
  ].filter((x): x is { t: string; s: string; to: string } => !!x);
  if (!list.length) return null;
  return (
    <Section title="정해 두면 편해지는 것">
      <ul className="divide-y">{list.map((x) => <li key={x.t}><Link to={x.to} className={row}><span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{x.t}</span><span className="block text-xs text-muted-foreground">{x.s}</span></span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></Link></li>)}</ul>
    </Section>
  );
}

const TABLES = [
  { to: "profit", t: "월 손익", s: "얼마 벌었나", icon: TrendingUp }, { to: "pack", t: "세무사 꾸러미", s: "한꺼번에 받기", icon: PackageCheck },
  { to: "vat", t: "부가세 집계", s: "매출·매입 부가세", icon: Percent }, { to: "invoice", t: "계산서", s: "홈택스 엑셀 올리기", icon: FileText },
  { to: "calendar", t: "세무 달력", s: "신고·납부 기한", icon: CalendarClock }, { to: "company", t: "사업자별", s: "매출·매입 나누기", icon: Building2 },
  { to: "stock", t: "재고 수불부", s: "기말 재고 금액", icon: Package }, { to: "export", t: "세무사 자료", s: "더존 엑셀", icon: FileSpreadsheet }, { to: "close", t: "월마감", s: "지난달 잠그기", icon: Lock }, { to: "farm", t: "영세율·농민", s: "농민 확인", icon: BookOpen },
];
function Tables() {
  return (
    <section className="space-y-2"><h2 className="px-1 text-sm font-semibold text-muted-foreground">자세한 표</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{TABLES.map((x) => <Link key={x.to} to={`/accounting?tab=${x.to}`} className="flex min-h-16 items-center gap-2.5 rounded-2xl border bg-card px-3 py-2.5 hover:border-primary/50"><x.icon className="h-5 w-5 shrink-0 text-primary" /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{x.t}</span><span className="block truncate text-xs text-muted-foreground">{x.s}</span></span></Link>)}</div>
    </section>
  );
}
