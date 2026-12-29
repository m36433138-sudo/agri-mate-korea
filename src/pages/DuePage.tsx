import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Bell, CalendarClock, Check, ChevronDown, ChevronRight, Plus, Settings2 } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { FilterChips, PageHeader } from "@/components/page/PageParts";
import { DueDetailDialog } from "@/components/due/DueDetailDialog";
import { DueFormDialog } from "@/components/due/DueFormDialog";
import { DueRulesDialog } from "@/components/due/DueRulesDialog";
import { invalidateDue, useDueActions, useDueList } from "@/components/due/dueData";
import { useOpenParam } from "@/hooks/useOpenParam";
import { useUserRole } from "@/hooks/useUserRole";
import { callRpc } from "@/lib/callRpc";
import { DUE_TONE_STYLE, areaCounts, areaOf, dayLabel, dueGroups, dueLink, dueTone, repeatLabel, whenLabel, whoLabel, type DueItem } from "@/lib/due";
import { cn } from "@/lib/utils";

const ALL = "모두", FIRST = 12;

/** 다가오는 기한: 직접 적은 것 · 회사 기한 · 다른 화면에서 모인 것(대출·차량·외상·어음·약속)을 날짜 순으로 */
export default function DuePage() {
  const { isAdmin } = useUserRole();
  const qc = useQueryClient();
  const [everyone, setEveryone] = useState(false);
  const { data, isLoading, error, refetch } = useDueList(everyone && isAdmin);
  const [area, setArea] = useState(ALL);
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<{ item: DueItem | null } | null>(null);
  const [rules, setRules] = useState(false);
  const [folded, setFolded] = useState<Record<string, boolean>>({ later: true, done: true });
  const [all, setAll] = useState<Record<string, boolean>>({});
  const { status, busy } = useDueActions();
  useOpenParam("new", true, () => setForm({ item: null }));
  useOpenParam("rules", isAdmin, () => setRules(true));

  // 홈 카드·알림에서 ?id= 로 그 기한을 연다
  const openId = params.get("id");
  const openItem = useMemo(() => (openId ? [...(data?.items ?? []), ...(data?.done ?? [])].find((i) => i.id === openId && i.kind !== "auto") ?? null : null), [data, openId]);
  const setOpen = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set("id", id); else n.delete("id"); return n; }, { replace: true });

  const digest = useMutation({
    mutationFn: (on: boolean) => callRpc<boolean>("set_due_digest", { p_on: on }),
    onSuccess: (on) => { invalidateDue(qc); toast.success(on ? "아침마다 알려 드려요" : "아침 알림을 껐어요"); },
    onError: (e: Error) => toast.error("바꾸지 못했어요", { description: e.message }),
  });

  const items = data?.items ?? [];
  const areas = areaCounts(items);
  const cur = areas.some((a) => a.value === area) ? area : ALL;
  const groups = data ? dueGroups(cur === ALL ? items : items.filter((i) => areaOf(i.area) === cur), data.today) : [];

  const row = (i: DueItem) => {
    const sub = [i.kind !== "auto" && i.area, i.repeat && repeatLabel(i.repeat, i.legal_on), whoLabel(i)].filter(Boolean).join(" · ") || areaOf(i.area);
    const body = (
      <>
        <span className={cn("w-[4.6rem] shrink-0 rounded-full px-1 py-1 text-center text-xs font-bold tabular-nums", i.status === "done" || i.status === "skip" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : DUE_TONE_STYLE[dueTone(i.days)])}>
          {i.status === "done" ? "끝냄" : i.status === "skip" ? "해당 없음" : whenLabel(i.days)}</span>
        <span className="min-w-0 flex-1 text-left">
          <span className="line-clamp-2 text-[15px] font-semibold leading-snug">{i.title}</span>
          <span className="block truncate text-[13px] text-muted-foreground">{dayLabel(i.due_on, data?.today)} · {sub}</span>
        </span>
      </>
    );
    const cls = "flex min-h-[60px] min-w-0 flex-1 items-center gap-3 px-3 py-2.5 hover:bg-foreground/[0.04] sm:px-4", todo = i.kind !== "auto" && i.status === "todo";
    const arrow = <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />;
    return (
      <li key={`${i.source}-${i.id}`} className="flex items-center border-b last:border-0">
        {i.kind === "auto" ? <Link to={dueLink(i.source, i.id, i.url)} className={cls}>{body}{arrow}</Link> : <button type="button" className={cn(cls, todo && "pr-1 sm:pr-1")} onClick={() => setOpen(i.id)}>{body}{!todo && arrow}</button>}
        {todo && (
          <button type="button" disabled={busy} aria-label={`${i.title} 끝냄`} onClick={() => status.mutate({ item: i, to: "done" })} className="mr-1 flex min-h-11 shrink-0 items-center px-2 disabled:opacity-50 sm:mr-2">
            <span className="flex h-9 items-center gap-1 rounded-full border px-2.5 text-xs font-medium text-foreground/80"><Check className="h-3.5 w-3.5" />끝냄</span>
          </button>
        )}
      </li>
    );
  };
  const block = (key: string, label: string, list: DueItem[]) => {
    const shut = !!folded[key];
    return (
      <section key={key} className="overflow-hidden rounded-3xl border border-border/70 bg-card">
        <button type="button" aria-expanded={!shut} onClick={() => setFolded((f) => ({ ...f, [key]: !shut }))} className="flex min-h-12 w-full items-center gap-2 px-4 text-left">
          <h2 className={cn("text-[15px] font-bold", key === "late" && "text-red-700 dark:text-red-300")}>{label}</h2>
          <span className="text-[13px] tabular-nums text-muted-foreground">{list.length}</span>
          <ChevronDown className={cn("ml-auto h-4 w-4 text-muted-foreground transition-transform", !shut && "rotate-180")} />
        </button>
        {!shut && <ul className="border-t">{(all[key] || list.length <= FIRST + 3 ? list : list.slice(0, FIRST)).map(row)}</ul>}
        {!shut && !all[key] && list.length > FIRST + 3 && <button type="button" onClick={() => setAll((a) => ({ ...a, [key]: true }))} className="flex min-h-11 w-full items-center justify-center border-t text-[13px] font-medium text-muted-foreground hover:text-foreground">{list.length - FIRST}가지 더 보기</button>}
      </section>
    );
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 break-keep">
      <PageHeader title="다가오는 기한" sub="신고·납부, 대출, 차량 검사, 외상 갚는 날까지 한곳에서 봐요"
        actions={<>
          {isAdmin && <Button variant="outline" className="h-11 gap-1.5 rounded-xl bg-card" onClick={() => setRules(true)}><Settings2 className="h-4 w-4" />회사 기한 고르기</Button>}
          <Button className="h-11 gap-1.5 rounded-xl" onClick={() => setForm({ item: null })}><Plus className="h-4 w-4" />기한 적기</Button>
        </>} />
      {isLoading ? <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-3xl" />)}</div>
        : error || !data ? (
          <div className="space-y-3 rounded-3xl border bg-card p-6 text-center"><p className="text-sm text-muted-foreground">{(error as Error | null)?.message ?? "불러오지 못했어요"}</p><Button variant="outline" onClick={() => refetch()}>다시 불러오기</Button></div>
        ) : (
          <>
            {data.to_pick > 0 && (
              <button type="button" onClick={() => setRules(true)} className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-left text-sm">
                <span className="min-w-0 flex-1"><b>아직 안 고른 회사 기한이 있어요.</b><span className="block text-muted-foreground">원천세를 매달 내는지 반기마다 내는지처럼, 골라야 목록에 나와요.</span></span><ChevronRight className="h-4 w-4 shrink-0" />
              </button>
            )}
            {areas.length > 1 && <FilterChips label="분야" value={cur} onChange={setArea} options={[{ value: ALL, label: ALL, count: items.length }, ...areas.map((a) => ({ value: a.value, label: a.value, count: a.count }))]} />}
            {groups.every((g) => !g.items.length) ? (
              <div className="space-y-2 rounded-3xl border bg-card p-8 text-center"><CalendarClock className="mx-auto h-8 w-8 text-muted-foreground" /><p className="font-semibold">다가오는 기한이 없어요</p><p className="text-sm text-muted-foreground">보험 만기, 계약 끝나는 날처럼 잊기 쉬운 날을 적어 두면 아침에 알려 드려요.</p></div>
            ) : groups.filter((g) => g.items.length).map((g) => block(g.key, g.label, g.items))}
            {data.done.length > 0 && block("done", "최근에 끝낸 것", data.done)}
            <label className="flex min-h-14 items-center gap-3 rounded-3xl border border-border/70 bg-card px-4 py-3">
              <Bell className="h-5 w-5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">아침에 한 번 알림 받기</span><span className="block text-[13px] text-muted-foreground">일하는 날 아침에 새로 다가온 것만 모아서 한 통. 없으면 안 보내요.</span></span>
              <Switch checked={data.digest} disabled={digest.isPending} onCheckedChange={(v) => digest.mutate(v)} aria-label="아침에 한 번 알림 받기" />
            </label>
            {isAdmin && (
              <label className="flex min-h-11 items-center justify-between gap-3 px-4 text-sm text-muted-foreground">다른 사람에게만 맡긴 것도 보기 <Switch checked={everyone} onCheckedChange={setEveryone} aria-label="다른 사람에게만 맡긴 것도 보기" /></label>
            )}
          </>
        )}
      {openItem && !form && <DueDetailDialog key={openItem.id} item={openItem} onClose={() => setOpen(null)} onEdit={() => setForm({ item: openItem })} />}
      {form && <DueFormDialog item={form.item} onClose={() => { setForm(null); if (form.item) setOpen(null); }} />}
      {rules && <DueRulesDialog onClose={() => setRules(false)} />}
    </div>
  );
}
