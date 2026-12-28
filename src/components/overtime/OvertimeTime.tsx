import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Fingerprint, GitCompareArrows, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SheetCompare } from "@/components/hr/SheetCompare";
import { FilterPick, SearchField, Segmented } from "@/components/page/PageParts";
import { DEFAULT_FP_RULES, dotDate, monthPeriod } from "@/lib/fingerprintAttendance";
import { buildFpPeople, dowOf, groupFixes, loadFpRules, shiftMonth, type FpPersonMonth } from "@/lib/fingerprintPeople";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import OldClockRecords from "./OldClockRecords";
import { LoadFailed, Notice, PersonBadges, PersonWeeks, hm, md } from "./OvertimeParts";
import { useAllFingerprint, useMyFingerprint, useSheetLink, type MyFingerprint } from "./overtimeData";

type Branch = "all" | "장흥" | "강진";
const FP_PAGE = "/hr?tab=fingerprint";

/** 달 고르기 + 계산 기간 + 지문이 어디까지 올라왔는지 */
function MonthBar({ month, setMonth, range, uploaded, branches }: {
  month: string; setMonth: (m: string) => void; range: { from: string; to: string }; uploaded?: Record<string, string>; branches?: string[];
}) {
  const [y, m] = month.split("-");
  const shown = Object.entries(uploaded ?? {}).filter(([b]) => !branches || branches.includes(b)).sort(([a], [b]) => b.localeCompare(a, "ko"));
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <Button variant="outline" className="h-11 w-11 shrink-0 rounded-xl bg-card p-0" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="이전 달"><ChevronLeft className="h-5 w-5" /></Button>
        <span className="min-w-[116px] text-center text-lg font-bold tabular-nums">{y}년 {Number(m)}월</span>
        <Button variant="outline" className="h-11 w-11 shrink-0 rounded-xl bg-card p-0" disabled={month >= shiftMonth(todayKst().slice(0, 7), 1)} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="다음 달"><ChevronRight className="h-5 w-5" /></Button>
      </div>
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        <span className="tabular-nums">{dotDate(range.from)}({dowOf(range.from)}) ~ {dotDate(range.to)}({dowOf(range.to)})</span>까지를 이 달로 봐요 (마지막 일요일에서 끊음).
        {uploaded && (shown.length ? <> 지문은 {shown.map(([b, d], i) => <span key={b}>{i > 0 && ", "}<b className="font-semibold text-foreground">{b} {md(d)}({dowOf(d)})</b></span>)}까지 올라왔어요.</> : <> 아직 올라온 지문 기록이 없어요.</>)}
      </p>
    </div>
  );
}

/** 계산 방법 (접어 둔다) */
function HowItCounts() {
  const r = DEFAULT_FP_RULES;
  return (
    <details className="group rounded-2xl border bg-card">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3.5 text-sm font-medium [&::-webkit-details-marker]:hidden">어떻게 세나요?<ChevronDown className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
      <ul className="list-disc space-y-1 border-t py-3 pl-8 pr-4 text-[13px] text-muted-foreground">
        <li>그날 첫 도장이 들어온 시각, 마지막 도장이 나간 시각이에요.</li>
        <li>평일은 {r.end}까지(점심 1시간 뺌)와 {r.eveningFrom} 뒤를 쳐요. {r.start} 전에 온 시간도 쳐요.</li>
        <li>주말·공휴일은 나온 시간을 다 치고(점심 1시간 뺌), 평일 공휴일은 쉬어도 8시간으로 봐요.</li>
        <li>월요일부터 일요일까지 40시간을 넘긴 시간이 연장이에요.</li>
        <li>평일에 도장이 하나뿐이면 나머지 한쪽은 {r.start} 또는 {r.end}로 보고 「확인」으로 표시해요. 관리자가 실제 시각으로 고치면 그 시각으로 다시 세요.</li>
        <li>지금 회사에서 쓰는 셈법으로 본 시간이에요. 받을 돈은 「수당 확인·서명」의 금액으로 봐 주세요.</li>
      </ul>
    </details>
  );
}

function BigNumbers({ items }: { items: { label: string; value: string; strong?: boolean }[] }) {
  return (
    <div className="grid grid-cols-3 divide-x">
      {items.map((x) => (
        <div key={x.label} className="min-w-0 px-1.5 text-center">
          <p className="text-xs text-muted-foreground">{x.label}</p>
          <p className={cn("mt-0.5 break-keep text-[15px] font-bold tabular-nums leading-tight sm:text-lg", x.strong && "text-primary")}>{x.value}</p>
        </div>
      ))}
    </div>
  );
}

function SheetButton() {
  const { data } = useSheetLink();
  if (!data?.url) return null;
  return (
    <Button asChild variant="outline" className="h-11 gap-1.5 rounded-xl bg-card">
      <a href={data.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" />{data.tab ? "내 시트 열기" : "구글 시트 열기"}</a>
    </Button>
  );
}

/** 왜 안 보이는지: 사람을 찾지 못했거나, 도장이 없거나, 아직 안 올라왔거나 */
function WhyEmpty({ my, range }: { my: MyFingerprint; range: { from: string; to: string } }) {
  if (my.state === "no_employee") return <Notice tone="warn" title="이 계정에 직원 정보가 이어져 있지 않아요">관리자에게 「계정 관리」에서 내 직원 정보와 이 계정을 이어 달라고 말해 주세요. 그러면 내 도장이 보여요.</Notice>;
  if (my.state === "same_name") return <Notice tone="warn" title={`「${my.name}」 이름을 쓰는 직원이 같은 지점에 또 있어요`}>누구 도장인지 가릴 수 없어 보여 주지 않아요. 관리자에게 지문 기계의 이름을 서로 다르게 바꿔 달라고 말해 주세요.</Notice>;
  const last = Object.values(my.uploaded).sort().pop();
  if (!my.ever) return <Notice title={`지문 기계에 「${my.name}」 이름으로 찍힌 기록이 없어요`}>도장을 찍고 있다면 기계에 등록된 이름이 달라서예요. 관리자에게 기계의 이름을 「{my.name}」 그대로 맞춰 달라고 말해 주세요. 도장을 안 찍는 분은 시트에 적은 시각으로만 봐요.</Notice>;
  if (!last || last < range.from) return <Notice title="이 달 지문 기록이 아직 안 올라왔어요">관리자가 지문 기계에서 내려받은 파일을 올리면 여기에 보여요. 지난달은 위의 ◀ 를 눌러 보세요.</Notice>;
  return <Notice title="이 기간에는 내 도장이 없어요">다른 달을 보려면 위의 ◀ ▶ 를 눌러 주세요. 찍었는데 안 보이면 관리자에게 말해 주세요.</Notice>;
}

/** 직원: 내 것만 */
export function MyOvertime() {
  const [month, setMonth] = useState(() => todayKst().slice(0, 7));
  const [view, setView] = useState<"time" | "sheet">("time");
  const range = useMemo(() => monthPeriod(month), [month]);
  const q = useMyFingerprint(range);
  const my = q.data;
  const fixes = useMemo(() => groupFixes(my?.fixes ?? []), [my]);
  const p = useMemo(() => buildFpPeople(my?.days ?? [], fixes, range)[0] ?? null, [my, fixes, range]);
  const mineBranches = my?.branch && !p ? [my.branch] : p?.branches;
  return (
    <div className="space-y-4">
      <MonthBar month={month} setMonth={setMonth} range={range} uploaded={my?.uploaded} branches={mineBranches} />
      {q.isLoading ? <Skeleton className="h-56 rounded-2xl" />
        : q.error ? <LoadFailed what="내 도장을" error={q.error} onRetry={() => void q.refetch()} />
        : !my || !p || !p.stamped ? <>{my && <WhyEmpty my={my} range={range} />}<div className="flex flex-wrap gap-2"><SheetButton /></div></>
        : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented<"time" | "sheet"> label="보기" value={view} onChange={setView} options={[{ value: "time", label: "연장 시간" }, { value: "sheet", label: "시트와 다른 날" }]} />
              <SheetButton />
            </div>
            {my.state === "branch_only" && <Notice>다른 지점에 같은 이름의 직원이 있어 {my.branch} 지점 도장만 보여요.{my.fixes_hidden > 0 && ` 관리자가 고친 날 ${my.fixes_hidden}일은 누구 것인지 알 수 없어 넣지 않았어요.`}</Notice>}
            {view === "sheet" ? <SheetCompare readOnly people={[p]} from={range.from} to={range.to} fixesByName={fixes} /> : (
              <>
                <section className="rounded-2xl border bg-card">
                  <div className="space-y-3 p-4">
                    <BigNumbers items={[{ label: "연장", value: hm(p.overtime), strong: true }, { label: "근무", value: hm(p.total) }, { label: "저녁 18시 뒤", value: hm(p.evening) }]} />
                    {(p.checks > 0 || p.fixed > 0) && <div className="flex flex-wrap justify-center gap-1.5"><PersonBadges p={p} /></div>}
                  </div>
                  <div className="border-t"><PersonWeeks key={month} p={p} openLast /></div>
                </section>
                {p.checks > 0 && <Notice tone="warn" title={`도장이 하나뿐인 날이 ${p.checks}일 있어요`}>「확인」이 붙은 날의 실제 들어온·나간 시각을 관리자에게 알려 주세요. 관리자가 고치면 연장 시간도 바로 바뀌어요.</Notice>}
              </>
            )}
            <HowItCounts />
          </>
        )}
    </div>
  );
}

function PersonCard({ p, max }: { p: FpPersonMonth; max: number }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="overflow-hidden rounded-2xl border bg-card">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="block w-full px-3.5 py-3 text-left hover:bg-foreground/[0.03] sm:px-4">
        <span className="flex items-center gap-2">
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-bold">{p.name}</span>
            <span className="text-xs text-muted-foreground">{p.branches.join("·")}</span>
            <PersonBadges p={p} />
          </span>
          <span className={cn("shrink-0 font-bold tabular-nums", p.overtime > 0 ? "text-primary" : "text-muted-foreground")}>{p.overtime > 0 ? hm(p.overtime) : "연장 없음"}</span>
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
        </span>
        <span className="mt-2 flex items-center gap-2.5">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/[0.07]"><span className="block h-full rounded-full bg-primary" style={{ width: `${max > 0 ? (p.overtime / max) * 100 : 0}%` }} /></span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">근무 {hm(p.total)}{p.until ? ` · ${md(p.until)}까지` : ""}</span>
        </span>
      </button>
      {open && <div className="border-t"><PersonWeeks p={p} /></div>}
    </li>
  );
}

/** 관리자: 모두 */
export function TeamOvertime() {
  const [month, setMonth] = useState(() => todayKst().slice(0, 7));
  const [branch, setBranch] = useState<Branch>("all");
  const [sort, setSort] = useState<"over" | "name" | "check">("over");
  const [find, setFind] = useState("");
  const range = useMemo(() => monthPeriod(month), [month]);
  const all = useAllFingerprint(range, true);
  const up = useMyFingerprint(range); // 지점마다 어디까지 올라왔는지
  const fixes = useMemo(() => groupFixes(all.fixes), [all.fixes]);
  const people = useMemo(() => buildFpPeople(all.rows, fixes, range, DEFAULT_FP_RULES, branch === "all" ? undefined : branch), [all.rows, fixes, range, branch]);
  const stamped = people.filter((p) => p.stamped);
  const quiet = people.filter((p) => !p.stamped);
  const max = Math.max(0, ...stamped.map((p) => p.overtime));
  const shown = stamped.filter((p) => p.name.includes(find.trim()) && (sort !== "check" || p.checks > 0))
    .sort((a, b) => (sort === "name" ? 0 : b.overtime - a.overtime) || a.name.localeCompare(b.name, "ko"));
  const checks = stamped.reduce((s, p) => s + p.checks, 0);
  // 「지문 근태」에서 계산 방식을 바꿔 둔 기기에서는 두 화면 숫자가 다르다
  const saved = loadFpRules();
  const custom = saved.countEarly !== DEFAULT_FP_RULES.countEarly || saved.holidayCredit !== DEFAULT_FP_RULES.holidayCredit;
  const hr = (view?: string) => `${FP_PAGE}&m=${month}${view ? `&view=${view}` : ""}`;
  return (
    <div className="space-y-4">
      <MonthBar month={month} setMonth={setMonth} range={range} uploaded={up.data?.uploaded} />
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" className="h-11 gap-1.5 rounded-xl bg-card"><Link to={hr()}><Pencil className="h-4 w-4" />올리기·시각 고치기</Link></Button>
        <Button asChild variant="outline" className="h-11 gap-1.5 rounded-xl bg-card"><Link to={hr("sheet")}><GitCompareArrows className="h-4 w-4" />시트와 다른 날</Link></Button>
        <SheetButton />
      </div>
      {all.isLoading ? <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
        : all.error ? <LoadFailed what="지문 기록을" error={all.error} onRetry={all.refetch} />
        : !stamped.length ? (
          <Notice title="이 달 지문 기록이 없어요" action={<Button asChild size="sm" className="h-9 gap-1.5"><Link to={hr()}><Fingerprint className="h-4 w-4" />지문 기록 올리러 가기</Link></Button>}>
            인사관리 「지문 근태」에서 장흥·강진 지문 기계의 파일을 올리면 사람마다 연장 시간이 보여요.
          </Notice>
        ) : (
          <>
            <section className="rounded-2xl border bg-card p-4">
              <BigNumbers items={[{ label: "모두 연장", value: hm(stamped.reduce((s, p) => s + p.overtime, 0)), strong: true }, { label: "연장한 사람", value: `${stamped.filter((p) => p.overtime > 0).length} / ${stamped.length}명` }, { label: "확인할 날", value: `${checks}일` }]} />
            </section>
            {custom && <Notice>이 기기의 「지문 근태」에서 계산 방식을 바꿔 둬서 거기 숫자와 다를 수 있어요. 여기와 직원 화면은 늘 회사 기본 방식이에요.</Notice>}
            <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
              <FilterPick<Branch> label="지점" value={branch} onChange={setBranch} options={[{ value: "all", label: "모든 지점" }, { value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }]} />
              <FilterPick<typeof sort> label="차례" value={sort} onChange={setSort} options={[{ value: "over", label: "연장 많은 순" }, { value: "name", label: "이름순" }, { value: "check", label: "확인할 사람만" }]} />
              {stamped.length > 8 && <SearchField value={find} onChange={setFind} placeholder="이름 찾기" className="col-span-2 md:max-w-60" />}
            </div>
            {shown.length ? <ul className="space-y-2">{shown.map((p) => <PersonCard key={p.name} p={p} max={max} />)}</ul>
              : <Notice>{sort === "check" ? "확인할 날이 있는 사람이 없어요." : "맞는 사람이 없어요."}</Notice>}
            {quiet.length > 0 && <p className="text-xs leading-relaxed text-muted-foreground">이 달 도장을 한 번도 안 찍은 사람: {quiet.map((p) => p.name).join(", ")} (계산에서 뺐어요)</p>}
            <HowItCounts />
          </>
        )}
      <OldClockRecords />
    </div>
  );
}
