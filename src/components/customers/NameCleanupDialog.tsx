import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Combine, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { CustomerMergeDialog } from "@/components/customers/CustomerMergeDialog";
import { invalidateFamily, saveRelation, useAllRelationPairs, useNewBookAccounts } from "@/components/customers/familyData";
import { cleanupSuggestions, defaultBilling, pairKey, RELATION_PAIRS, type Billing, type CleanupSuggestion } from "@/lib/customerFamily";
import { cn } from "@/lib/utils";

const db = supabase as any;

type RowState = { on: boolean; renameA: boolean; renameB: boolean; roles: string; billing: Billing };
const rolesKey = (a: string, b: string) => `${a}|${b}`;

/**
 * 이름·가족 정리 도우미: 「홍길동(홍판서)」처럼 괄호에 다른 고객 이름을 적어 둔 고객을 찾아
 * 괄호를 뗀 이름으로 고치고, 괄호 속 고객과 가족으로 잇는다 (미수 함께/따로도 한 번에).
 * 이름이 같아지는 다른 고객이 있으면 같은 분인지 보고 합치기로 간다 (관리자).
 */
export function NameCleanupDialog({ open, onOpenChange, customers, canBill, canMerge }: {
  open: boolean; onOpenChange: (v: boolean) => void;
  customers: { id: string; name: string; phone?: string | null }[];
  canBill: boolean;
  canMerge: boolean;
}) {
  const qc = useQueryClient();
  const { data: pairs, isLoading: pairsLoading } = useAllRelationPairs(open);
  const linked = useMemo(() => new Set((pairs ?? []).map((p) => pairKey(p.customer_a, p.customer_b))), [pairs]);
  const list = useMemo(() => (open && pairs ? cleanupSuggestions(customers, linked) : []), [open, pairs, customers, linked]);
  const { data: accounts, isFetched: accountsReady } = useNewBookAccounts(list.flatMap((s) => [s.a.id, s.b.id]), open && list.length > 0);
  const [state, setState] = useState<Record<string, RowState>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [merge, setMerge] = useState<{ current: { id: string; name: string }; other: { id: string; name: string } } | null>(null);

  // 줄마다 기본값: 같은 이름 고객이 있으면 이름 정리는 끄고(같은 분일 수 있다), 미수는 천년경영 계정 있는 쪽으로 함께
  useEffect(() => {
    if (!open || (list.length > 0 && !accountsReady)) return;
    setState((prev) => {
      const next: Record<string, RowState> = {};
      for (const s of list) {
        next[s.key] = prev[s.key] ?? {
          on: true, renameA: !s.aDupes.length, renameB: !!s.b.newName && !s.bDupes.length, roles: rolesKey(s.aRole, s.bRole),
          billing: defaultBilling(!!accounts?.has(s.a.id), !!accounts?.has(s.b.id)),
        };
      }
      return next;
    });
  }, [open, list, accounts, accountsReady]);

  const set = (k: string, patch: Partial<RowState>) => setState((p) => ({ ...p, [k]: { ...p[k], ...patch } }));
  const picked = list.filter((s) => state[s.key]?.on);

  const apply = async () => {
    setBusy(true); setDone(0);
    let ok = 0;
    const failed: string[] = [];
    for (const s of picked) {
      const st = state[s.key];
      const [aRole, bRole] = st.roles.split("|");
      try {
        await saveRelation({
          a: s.a.id, b: s.b.id, a_role: aRole, b_role: bRole,
          a_name: st.renameA && s.a.newName ? s.a.newName : null,
          billing: canBill && st.billing !== "separate" ? st.billing : null,
        });
        if (st.renameB && s.b.newName) {
          const { error } = await db.from("customers").update({ name: s.b.newName }).eq("id", s.b.id);
          if (error) throw new Error(error.message);
        }
        ok++;
      } catch (e) {
        failed.push(`${s.a.name}: ${e instanceof Error ? e.message : String(e)}`);
      }
      setDone((n) => n + 1);
    }
    setBusy(false);
    invalidateFamily(qc);
    if (failed.length) toast.error(`${failed.length}건은 못 했어요`, { description: failed.slice(0, 3).join("\n") });
    if (ok) toast.success(`${ok}건 정리했어요`);
  };

  const accountTag = (id: string) => (accounts?.has(id) ? <span className="ml-1 rounded-full bg-muted px-1.5 text-[10px] text-muted-foreground align-middle">천년경영 계정</span> : null);

  const renderRow = (s: CleanupSuggestion) => {
    const st = state[s.key];
    if (!st) return null;
    const [aRole, bRole] = st.roles.split("|");
    const pairOptions = RELATION_PAIRS.some(([a, b]) => rolesKey(a, b) === st.roles) ? RELATION_PAIRS : [[aRole, bRole] as [string, string], ...RELATION_PAIRS];
    const aShown = st.renameA && s.a.newName ? s.a.newName : s.a.name;
    const bShown = st.renameB && s.b.newName ? s.b.newName : s.b.name;
    return (
      <li key={s.key} className={cn("p-3 space-y-2", !st.on && "opacity-60")}>
        <label className="flex items-start gap-2 cursor-pointer">
          <Checkbox className="mt-0.5" checked={st.on} onCheckedChange={(v) => set(s.key, { on: !!v })} aria-label={`${s.a.name} 정리하기`} />
          <span className="min-w-0 text-sm">
            <Link to={`/customers/${s.a.id}`} target="_blank" className="font-semibold hover:text-primary">{s.a.name}</Link>{accountTag(s.a.id)}
            <span className="text-muted-foreground"> ↔ </span>
            <Link to={`/customers/${s.b.id}`} target="_blank" className="font-semibold hover:text-primary">{s.b.name}</Link>{accountTag(s.b.id)}
            {s.kinWord && <span className="text-xs text-muted-foreground"> · 괄호 속 「{s.kinWord}」</span>}
          </span>
        </label>
        <div className="pl-6 space-y-2">
          <label className="flex flex-wrap items-center gap-1.5 text-sm cursor-pointer">
            <Checkbox checked={st.renameA} onCheckedChange={(v) => set(s.key, { renameA: !!v })} />
            이름 정리 <span className="text-muted-foreground">{s.a.name}</span><ArrowRight className="h-3.5 w-3.5" /><b>{s.a.newName}</b>
          </label>
          {s.b.newName && (
            <label className="flex flex-wrap items-center gap-1.5 text-sm cursor-pointer">
              <Checkbox checked={st.renameB} onCheckedChange={(v) => set(s.key, { renameB: !!v })} />
              이름 정리 <span className="text-muted-foreground">{s.b.name}</span><ArrowRight className="h-3.5 w-3.5" /><b>{s.b.newName}</b>
            </label>
          )}
          {[...s.aDupes.map((d) => ({ d, who: s.a })), ...s.bDupes.map((d) => ({ d, who: s.b }))].map(({ d, who }) => (
            <p key={`${who.id}-${d.id}`} className="flex flex-wrap items-center gap-1.5 rounded-xl bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300">
              이름이 같은 「{d.name}」 고객이 이미 있어요{d.phone ? ` (${d.phone})` : ""}. 같은 분이면 합치세요.
              {canMerge && (
                <button type="button" onClick={() => setMerge({ current: { id: who.id, name: who.name }, other: { id: d.id, name: d.name } })}
                  className="inline-flex items-center gap-1 rounded-full border border-amber-600/40 px-2 py-0.5 font-semibold hover:bg-amber-500/15">
                  <Combine className="h-3 w-3" />비교·합치기
                </button>
              )}
            </p>
          ))}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground shrink-0">사이</span>
            <Select value={st.roles} onValueChange={(v) => set(s.key, { roles: v })}>
              <SelectTrigger className="h-8 w-auto min-w-40 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                {pairOptions.map(([a, b]) => (
                  <SelectItem key={rolesKey(a, b)} value={rolesKey(a, b)}>{a === b ? `서로 ${a}` : `${aShown}님 ${a} · ${bShown}님 ${b}`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-muted-foreground shrink-0">미수</span>
            {([["separate", "따로"], ["a_to_b", `${aShown} → ${bShown} 장부`], ["b_to_a", `${bShown} → ${aShown} 장부`]] as [Billing, string][]).map(([v, label]) => (
              <button key={v} type="button" disabled={!canBill} aria-pressed={st.billing === v} onClick={() => set(s.key, { billing: v })}
                className={cn("h-8 px-2.5 rounded-full border text-xs disabled:opacity-60", st.billing === v ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </li>
    );
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-2xl max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader className="text-left">
            <DialogTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" />이름·가족 정리</DialogTitle>
            <DialogDescription>
              「홍길동(홍판서)」처럼 괄호에 다른 고객 이름을 적어 둔 분을 찾았어요. 괄호를 뗀 이름으로 고치고 괄호 속 고객과 가족으로 이어요.
              동네 이름·상호처럼 고객이 아닌 괄호는 그대로 둬요.
            </DialogDescription>
          </DialogHeader>
          {pairsLoading ? <Skeleton className="h-40 w-full" /> : list.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">정리할 이름이 없어요.</p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                미수 기본값: 천년경영에서 한쪽만 계정이 있으면 그 계정 장부로 「함께」, 아니면 「따로」예요. 따로 관리해 달라는 분은 「따로」로 두세요.
                {!canBill && " 미수 함께·따로는 미수금 관리 권한이 있는 분이 바꿔요."}
              </p>
              <ul className="divide-y rounded-2xl border overflow-hidden">{list.map(renderRow)}</ul>
            </>
          )}
          <DialogFooter className="gap-2 sm:items-center">
            {busy && <span className="text-xs text-muted-foreground mr-auto tabular-nums">{done}/{picked.length}</span>}
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>닫기</Button>
            <Button onClick={apply} disabled={busy || picked.length === 0} className="gap-1.5">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}고른 {picked.length}건 정리하기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {merge && (
        <CustomerMergeDialog open={!!merge} onOpenChange={(v) => !v && setMerge(null)} current={merge.current} other={merge.other} stay />
      )}
    </>
  );
}
