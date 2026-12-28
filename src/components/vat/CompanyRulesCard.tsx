import { useEffect, useMemo, useState } from "react";
import { Building2, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserRole } from "@/hooks/useUserRole";
import { isHint } from "@/lib/callRpc";
import { BRANCHES, SCOPES, cellKey, cellOf, nextRule, rowsToSave, type Branch, type RulesBoard } from "@/lib/companyRules";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import { md, useRulesBoard, useVatSave } from "./vatData";

/**
 * 「어느 사업자 일인가요」: 업무 × 지점 표 하나. 관리자만 정한다.
 * 정한 것이 없으면 통장·계산서에서 많이 나온 사업자를 추천으로 채워 두고, 저장을 눌러야 규칙이 된다.
 */
export function CompanyRulesCard() {
  const { isAdmin } = useUserRole();
  const { data, isLoading, error } = useRulesBoard();
  if (isLoading) return <Skeleton className="h-64 rounded-3xl" />;
  if (error) return <p className="text-sm text-destructive">{(error as Error).message}</p>;
  return data && data.companies.length > 1 ? <Rules b={data} canEdit={isAdmin} /> : null;
}

function Rules({ b, canEdit }: { b: RulesBoard; canEdit: boolean }) {
  const today = todayKst();
  const save = useVatSave<{ p: unknown }>("save_company_rules");
  const start = useMemo(() => Object.fromEntries(SCOPES.flatMap((s) => BRANCHES.map((br) => [cellKey(s.key, br), cellOf(b, s.key, br, today).company]))), [b, today]);
  const [picks, setPicks] = useState<Record<string, string | null>>(start);
  // 접힌 칸의 추천까지 저장되므로, 처음에는 추천이 있는 칸을 모두 펼쳐 보여 준다
  const [more, setMore] = useState(!b.rules.length && SCOPES.some((s) => s.more && BRANCHES.some((br) => cellOf(b, s.key, br, today).company)));
  const [open, setOpen] = useState(!b.rules.length);
  const [later, setLater] = useState(false);
  const [from, setFrom] = useState(today);
  useEffect(() => { setPicks(start); setLater(false); if (b.rules.length) setOpen(false); }, [start, b.rules.length]);
  const rows = rowsToSave(b, picks, today), first = !b.rules.length, touched = Object.keys(start).some((k) => start[k] !== picks[k]);
  const submit = async () => {
    // 날짜를 고르지 않으면 지금 규칙이 시작한 날 그대로 고친다
    const days = later && !first ? [from] : [...new Set(rows.map((r) => r.from))];
    try {
      for (const d of days) await save.mutateAsync({ p: { valid_from: d, rows: (later && !first ? rows : rows.filter((r) => r.from === d)).map(({ scope, branch, company_id }) => ({ scope, branch, company_id })) } });
      toast.success("어느 사업자 일인지 정했어요");
    } catch (e) { toast.error((e as Error).message, isHint(e, "accounting_closed") ? { description: "「며칠부터 바뀌었어요」를 눌러 마감 뒤 날짜를 골라 주세요." } : undefined); }
  };
  return (
    <section className="space-y-3 rounded-3xl border bg-card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0"><h2 className="font-bold">어느 사업자 일인가요</h2>
          <p className="text-sm text-muted-foreground [word-break:keep-all]">업무와 지점마다 한 번만 정하면 돼요. 계산서·통장·카드로 알 수 있는 거래는 그쪽이 먼저예요.</p></div>
        {!first && canEdit && <Button size="sm" variant="outline" className="ml-auto h-10 shrink-0 rounded-xl" onClick={() => { setPicks(start); setOpen((v) => !v); }}>{open ? "접기" : "고치기"}</Button>}
      </div>
      {first && b.suggest.length > 0 && <p className="rounded-xl bg-primary/10 px-3 py-2 text-sm text-primary [word-break:keep-all]">통장과 계산서에 많이 나온 사업자를 채워 두었어요. {canEdit ? "맞는지 보고 저장을 눌러 주세요. 저장해야 정해져요." : "관리자가 확인하고 저장하면 정해져요."}</p>}
      {!open && <Decided b={b} today={today} />}
      {open && <div className="divide-y rounded-2xl border">
        {SCOPES.filter((s) => more || !s.more).map((s) => (
          <div key={s.key} className="grid gap-2 px-3 py-3 sm:grid-cols-[9rem_1fr_1fr] sm:items-start">
            <div><p className="text-sm font-semibold">{s.key}</p><p className="text-xs text-muted-foreground">{s.hint}</p></div>
            {BRANCHES.map((br) => <CellPick key={br} b={b} scope={s.key} branch={br} value={picks[cellKey(s.key, br)] ?? null} today={today} canEdit={canEdit} onChange={(v) => setPicks({ ...picks, [cellKey(s.key, br)]: v })} />)}
          </div>
        ))}
        <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} className="flex min-h-11 w-full items-center justify-center gap-1 text-sm text-muted-foreground">다른 업무(현금·급여·재고) {more ? "접기" : "보기"}<ChevronDown className={cn("h-4 w-4 transition-transform", more && "rotate-180")} /></button>
      </div>}
      {open && canEdit && (rows.length > 0 || touched) && (
        <div className="space-y-2">
          {!first && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button type="button" className="min-h-10 text-primary underline-offset-4 hover:underline" onClick={() => setLater((v) => !v)}>{later ? "처음부터 이랬어요" : "며칠부터 바뀌었어요"}</button>
              {later ? <><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 w-40 rounded-xl" aria-label="바뀐 날" /><span className="text-muted-foreground">부터 바뀌어요. 그 전은 그대로예요.</span></> : <span className="text-muted-foreground">그대로 저장하면 지난 거래도 이 표대로 나눠요.</span>}
            </div>
          )}
          <Button className="h-12 w-full rounded-2xl text-base font-bold sm:w-auto sm:px-8" disabled={!rows.length || save.isPending} onClick={submit}>{save.isPending ? "저장 중…" : first ? "맞아요, 이대로 저장" : `${rows.length}칸 바꿔 저장`}</Button>
        </div>
      )}
    </section>
  );
}

/** 정해 둔 것을 지점마다 한 줄로 */
function Decided({ b, today }: { b: RulesBoard; today: string }) {
  return (
    <dl className="divide-y rounded-2xl border text-sm">
      {BRANCHES.map((br) => {
        const by = new Map<string, string[]>(), none: string[] = [];
        for (const s of SCOPES) { const c = cellOf(b, s.key, br, today); if (c.from !== "rule" || !c.company) none.push(s.key); else by.set(c.company, [...(by.get(c.company) ?? []), s.key]); }
        return (
          <div key={br} className="flex gap-3 px-3 py-2.5"><dt className="w-9 shrink-0 text-muted-foreground">{br}</dt>
            <dd className="min-w-0 space-y-1">
              {[...by].map(([c, l]) => <p key={c}><b>{b.companies.find((x) => x.id === c)?.name}</b> <span className="text-muted-foreground">{by.size === 1 && !none.length ? "모두" : l.join(" · ")}</span></p>)}
              {none.length > 0 && <p className="text-xs text-muted-foreground">안 정함: {none.join(" · ")}</p>}
            </dd></div>
        );
      })}
    </dl>
  );
}

function CellPick({ b, scope, branch, value, today, canEdit, onChange }: { b: RulesBoard; scope: string; branch: Branch; value: string | null; today: string; canEdit: boolean; onChange: (v: string | null) => void }) {
  const now = cellOf(b, scope, branch, today), next = nextRule(b.rules, scope, branch, today), changed = value !== now.company;
  const name = (id: string | null) => b.companies.find((c) => c.id === id)?.name ?? "정하지 않음";
  return (
    <div className="min-w-0">
      <label className="flex items-center gap-2 text-sm"><span className="w-9 shrink-0 text-muted-foreground">{branch}</span>
        {canEdit ? (
          <select value={value ?? ""} aria-label={`${scope} ${branch}`} onChange={(e) => onChange(e.target.value || null)} className={cn("h-11 min-w-0 flex-1 rounded-xl border bg-background px-2 text-sm", (changed || (now.from === "suggest" && value)) && "border-primary")}>
            {now.from !== "rule" && <option value="">정하지 않음</option>}{b.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        ) : <span className={cn("min-w-0 flex-1 truncate", now.from === "none" && "text-muted-foreground")}>{name(now.company)}</span>}
      </label>
      <p className="pl-11 pt-0.5 text-[11px] text-muted-foreground">{changed ? "바꿨어요" : now.from === "suggest" ? `추천 · ${now.why}` : now.from === "rule" ? now.why : "추천할 만한 기록이 없어요"}{next ? ` · ${md(next.valid_from)}부터 ${name(next.company_id)}` : ""}</p>
    </div>
  );
}
