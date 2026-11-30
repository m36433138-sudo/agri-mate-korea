import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Settings, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/page/PageParts";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  ALL_PERMISSIONS, RISKY_PERMISSIONS, RISK_LABEL, permissionOverview, riskSummary,
  type OverviewPerson, type OverviewUser, type PermissionRisk,
} from "@/lib/permissions";

const db = supabase as any;

export const RISK_TONE: Record<PermissionRisk, string> = {
  delete: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  money: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  personal: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  stock: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
};

/** 「주의 · 삭제」 같은 작은 표시 */
export function RiskBadge({ risk, short = false, className }: { risk: PermissionRisk; short?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap", RISK_TONE[risk], className)}>
      {!short && <AlertTriangle className="h-2.5 w-2.5" />}
      {short ? RISK_LABEL[risk] : `주의 · ${RISK_LABEL[risk]}`}
    </span>
  );
}

const RISK_ORDER: PermissionRisk[] = ["delete", "money", "personal", "stock"];
const RISK_TITLE: Record<PermissionRisk, string> = {
  delete: "지울 수 있는 사람",
  money: "돈을 다루는 사람",
  personal: "개인정보를 보는 사람",
  stock: "재고 수량을 고치는 사람",
};

/** 계정·역할·직원 연결·권한 줄을 모두 읽는다 (권한 줄은 1000줄이 넘을 수 있어 나눠 읽기) */
function useOverviewData() {
  return useQuery({
    queryKey: ["permission-overview"],
    queryFn: async () => {
      const [{ data: profiles, error: pErr }, { data: roles }, { data: employees }] = await Promise.all([
        db.from("profiles").select("id, display_name, team"),
        db.from("user_roles").select("user_id, role"),
        db.from("employees").select("id, name, team, user_id, is_active"),
      ]);
      if (pErr) throw pErr;
      const rows: { employee_id: string; permission_key: string; is_allowed: boolean }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db.from("employee_permissions").select("employee_id, permission_key, is_allowed")
          .order("employee_id").order("permission_key").range(from, from + 999);
        if (error) throw error;
        rows.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      const roleOf = new Map<string, string>((roles ?? []).map((r: any) => [r.user_id, r.role]));
      const empOf = new Map<string, any>();
      const empToUser: Record<string, string> = {};
      for (const e of employees ?? []) if (e.user_id) { if (!empOf.has(e.user_id)) empOf.set(e.user_id, e); empToUser[e.id] = e.user_id; }
      const users: OverviewUser[] = (profiles ?? []).map((p: any) => {
        const e = empOf.get(p.id);
        return {
          id: p.id,
          name: e?.name || p.display_name || "(이름 없음)",
          team: e?.team ?? p.team ?? null,
          role: roleOf.get(p.id) ?? "customer",
          resigned: e ? e.is_active === false : false,
        };
      });
      return { users, rows, empToUser };
    },
  });
}

function PersonChip({ p, onOpen }: { p: OverviewPerson; onOpen: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onOpen(p.id)}
      className={cn("rounded-full border px-2.5 py-1 text-xs font-medium hover:border-primary hover:text-primary transition-colors",
        p.resigned && "border-rose-500/50 text-rose-700 dark:text-rose-300")}
      title="눌러서 권한 설정">
      {p.name}{p.team ? <span className="ml-1 text-muted-foreground font-normal">{p.team.replace("팀", "")}</span> : null}{p.resigned ? " · 퇴사" : ""}
    </button>
  );
}

/**
 * 권한 한눈에: 지우기·돈·개인정보·재고처럼 조심할 권한을 누가 가졌는지 권한별로, 또는 사람별로 본다.
 * 이름을 누르면 그 사람 권한 설정 창이 열린다.
 */
export default function PermissionOverview({ onOpen }: { onOpen: (userId: string) => void }) {
  const { data, isLoading, error } = useOverviewData();
  const [view, setView] = useState<"perm" | "person">("perm");
  const o = useMemo(() => (data ? permissionOverview(data.users, data.rows, data.empToUser) : null), [data]);

  if (error) return <p className="text-sm text-destructive">불러오지 못했어요: {(error as Error).message}</p>;
  if (isLoading || !o) return <Skeleton className="h-64 w-full rounded-2xl" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<"perm" | "person"> label="보기" value={view} onChange={setView}
          options={[{ value: "perm", label: "권한별" }, { value: "person", label: "사람별" }]} />
        <p className="text-xs text-muted-foreground">이름을 누르면 그 사람 권한을 바로 고칠 수 있어요.</p>
      </div>

      {o.resignedWithRisk.length > 0 && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm space-y-2">
          <p className="font-semibold flex items-center gap-1.5 text-rose-700 dark:text-rose-300"><AlertTriangle className="h-4 w-4" />퇴사했는데 조심할 권한이 남아 있어요</p>
          <div className="flex flex-wrap gap-1.5">{o.resignedWithRisk.map((p) => <PersonChip key={p.id} p={p} onOpen={onOpen} />)}</div>
        </div>
      )}

      <div className="rounded-2xl border bg-card p-3 space-y-2">
        <p className="text-sm font-semibold flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-primary" />관리자 {o.admins.length}명 — 모든 권한</p>
        <p className="text-xs text-muted-foreground">도면 완전 삭제, 고객 합치기, 권한 바꾸기는 관리자만 할 수 있어요.</p>
        <div className="flex flex-wrap gap-1.5">
          {o.admins.map((a) => <span key={a.id} className="rounded-full bg-primary/10 text-primary px-2.5 py-1 text-xs font-medium">{a.name}</span>)}
        </div>
      </div>

      {view === "perm" ? (
        RISK_ORDER.map((risk) => {
          const defs = RISKY_PERMISSIONS.filter((d) => d.risk === risk);
          if (!defs.length) return null;
          return (
            <section key={risk} className="space-y-2">
              <h3 className="text-sm font-bold flex items-center gap-2">{RISK_TITLE[risk]} <RiskBadge risk={risk} short /></h3>
              <div className="rounded-2xl border bg-card divide-y">
                {defs.map((d) => {
                  const hs = o.holders[d.key] ?? [];
                  return (
                    <div key={d.key} className="p-3 flex flex-col sm:flex-row sm:items-start gap-2">
                      <div className="sm:w-64 shrink-0 min-w-0">
                        <p className="text-sm font-medium">{d.label}</p>
                        {d.hint && <p className="text-xs text-muted-foreground">{d.hint}</p>}
                      </div>
                      <div className="flex flex-wrap gap-1.5 flex-1">
                        {hs.length ? hs.map((p) => <PersonChip key={p.id} p={p} onOpen={onOpen} />)
                          : <span className="text-xs text-muted-foreground py-1">관리자만</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {o.people.map((p) => {
            const r = riskSummary((k) => p.allowed.has(k));
            const risky = RISKY_PERMISSIONS.filter((d) => p.allowed.has(d.key));
            const total = ALL_PERMISSIONS.filter((d) => p.allowed.has(d.key)).length;
            return (
              <div key={p.id} className={cn("rounded-2xl border bg-card p-3 space-y-2", p.resigned && "border-rose-500/40")}>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold truncate">{p.name}{p.resigned && <span className="ml-1.5 text-xs text-rose-600">퇴사</span>}</p>
                    <p className="text-xs text-muted-foreground">{p.team ?? "팀 없음"} · 권한 {total}/{ALL_PERMISSIONS.length}개</p>
                  </div>
                  <Button size="sm" variant="outline" className="gap-1 shrink-0" onClick={() => onOpen(p.id)}><Settings className="h-3.5 w-3.5" />권한</Button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {RISK_ORDER.filter((k) => r[k].length).map((k) => (
                    <span key={k} className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", RISK_TONE[k])}>{RISK_LABEL[k]} {r[k].length}</span>
                  ))}
                  {!risky.length && <span className="text-xs text-muted-foreground">조심할 권한 없음</span>}
                </div>
                {risky.length > 0 && <p className="text-xs text-muted-foreground leading-relaxed">{risky.map((d) => d.label).join(" · ")}</p>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
