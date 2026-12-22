import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, ExternalLink, Info, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FilterPick, PageHeader, SearchField } from "@/components/page/PageParts";
import { useUserRole } from "@/hooks/useUserRole";
import { useStaffDirectory } from "@/hooks/useTechnicians";
import { missingPhotosNote, restoreGroup } from "@/components/trash/undoDelete";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  TRASH_KINDS, deletedWhen, idsToLookup, kindLabel, machineText, matchGroup, namesFromGroups, openPath, othersText, rowTitle,
  type TrashGroup, type TrashNames,
} from "@/lib/trash";

const db = supabase as any;
const PAGE = 60;

type Status = "open" | "restored" | "all";

function useTrashGroups(kind: string) {
  return useInfiniteQuery({
    queryKey: ["trash-groups", kind],
    staleTime: 10_000,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await db.rpc("trash_groups", { p_before: pageParam, p_limit: PAGE, p_kind: kind === "all" ? null : kind });
      if (error) throw new Error(error.message);
      return (data ?? []) as TrashGroup[];
    },
    getNextPageParam: (last) => (last.length < PAGE ? undefined : last[last.length - 1].deleted_at),
  });
}

const chunk = <T,>(xs: T[], n = 200) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** 제목에 쓸 고객·기계·거래처 이름 (지금 있는 자료 + 같이 휴지통에 있는 자료) */
function useTrashNames(groups: TrashGroup[]): TrashNames {
  const ids = useMemo(() => idsToLookup(groups), [groups]);
  const inTrash = useMemo(() => namesFromGroups(groups), [groups]);
  const key = [ids.customers, ids.machines, ids.vendors, ids.finance].map((a) => a.slice().sort().join(","));
  const { data } = useQuery({
    queryKey: ["trash-names", ...key],
    enabled: groups.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const customers = new Map<string, string>(), machines = new Map<string, string>(), vendors = new Map<string, string>(), finance = new Map<string, string>();
      const financeCustomer = new Map<string, string>();
      for (const part of chunk(ids.finance)) {
        const { data: f } = await db.from("finance_records").select("id, customer_id").in("id", part);
        for (const r of f ?? []) if (r.customer_id) financeCustomer.set(r.id, r.customer_id);
      }
      const customerIds = [...new Set([...ids.customers, ...financeCustomer.values()])];
      for (const part of chunk(customerIds)) {
        const { data: c } = await db.from("customers").select("id, name").in("id", part);
        for (const r of c ?? []) customers.set(r.id, r.name);
      }
      for (const part of chunk(ids.machines)) {
        const { data: m } = await db.from("machines").select("id, model_name, serial_number").in("id", part);
        for (const r of m ?? []) machines.set(r.id, machineText(r));
      }
      for (const part of chunk(ids.vendors)) {
        const { data: v } = await db.from("vendors").select("id, name").in("id", part);
        for (const r of v ?? []) vendors.set(r.id, r.name);
      }
      for (const [fid, cid] of financeCustomer) { const n = customers.get(cid); if (n) finance.set(fid, n); }
      return { customers, machines, vendors, finance };
    },
  });
  return useMemo(() => ({
    customer: (id) => data?.customers.get(id) ?? inTrash.customers.get(id),
    machine: (id) => data?.machines.get(id) ?? inTrash.machines.get(id),
    vendor: (id) => data?.vendors.get(id),
    financeCustomer: (id) => data?.finance.get(id),
  }), [data, inTrash]);
}

const KIND_TONE: Record<string, string> = {
  customers: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  machines: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  repairs: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  part_sales: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  finance_payments: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};
const tone = (k: string) => KIND_TONE[k] ?? "bg-muted text-foreground/80";

/** 휴지통: 지운 수리이력·고객·기계·판매·견적… 을 딸린 줄까지 한 번에 되살린다 */
export default function TrashPage() {
  const { isAdmin, userId } = useUserRole();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: staff = [] } = useStaffDirectory();
  /** 「내가 지움」 / 「홍길동 님이 지움」 / 기록이 없으면 「지운 사람 모름」 */
  const byWhom = (uid: string | null, verb: string, unknown: string) => {
    if (uid && uid === userId) return `내가 ${verb}`;
    const name = uid ? staff.find((s) => s.user_id === uid)?.name : null;
    return name ? `${name} 님이 ${verb}` : unknown;
  };
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState<Status>("open");
  const [person, setPerson] = useState("all");
  const [q, setQ] = useState("");
  const [confirm, setConfirm] = useState<TrashGroup | null>(null);
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useTrashGroups(kind);
  const groups = useMemo(() => (data?.pages ?? []).flat(), [data]);
  const names = useTrashNames(groups);

  const shown = useMemo(() => groups.filter((g) =>
    (status === "all" || (status === "open" ? !g.restored_at : !!g.restored_at))
    && (person === "all" || g.deleted_by === person)
    && matchGroup(g, q, names)), [groups, status, person, q, names]);

  const restore = useMutation({
    mutationFn: (g: TrashGroup) => restoreGroup(g.tx),
    onSuccess: (r, g) => {
      const first = g.roots?.[0]?.data ?? {};
      const path = openPath(g.kind, first);
      toast.success(`${kindLabel(g.kind)}${g.root_count > 1 ? ` ${g.root_count}${TRASH_KINDS[g.kind]?.unit ?? "개"}` : ""}을(를) 되살렸어요`, {
        description: missingPhotosNote(r),
        action: path ? { label: "열기", onClick: () => navigate(path) } : undefined,
      });
      setConfirm(null);
      // 되살린 자료가 여러 화면에 걸쳐 있으니 전부 새로 불러온다
      void qc.invalidateQueries();
    },
    onError: (e: Error) => { toast.error("되살리지 못했어요", { description: e.message }); setConfirm(null); },
  });

  const people = useMemo(() => {
    const ids = new Set(groups.map((g) => g.deleted_by).filter(Boolean) as string[]);
    return staff.filter((s) => s.user_id && ids.has(s.user_id));
  }, [groups, staff]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="휴지통"
        sub={isAdmin ? "모든 직원이 지운 것을 볼 수 있어요. 지운 뒤 180일 동안 보관해요." : "내가 지운 것만 보여요. 지운 뒤 180일 동안 보관해요."}
      />

      <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
        <FilterPick<Status> label="상태" value={status} onChange={setStatus}
          options={[{ value: "open", label: "되살릴 수 있음" }, { value: "restored", label: "되살림" }, { value: "all", label: "전체" }]} />
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger className="min-w-0 md:w-40 h-11 rounded-xl bg-card" aria-label="종류"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">모든 종류</SelectItem>
            {Object.entries(TRASH_KINDS).map(([k, m]) => <SelectItem key={k} value={k}>{m.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {isAdmin && people.length > 0 && (
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger className="min-w-0 md:w-36 h-11 rounded-xl bg-card" aria-label="지운 사람"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">모든 사람</SelectItem>
              {people.map((s) => <SelectItem key={s.user_id!} value={s.user_id!}>{s.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <SearchField value={q} onChange={setQ} placeholder="이름 · 모델 · 내용으로 찾기" className="col-span-full md:min-w-[200px]" />
      </div>

      <p className="text-xs text-muted-foreground flex gap-1.5 items-start">
        <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
        <span>한 번에 지운 것은 함께 돌아와요 (수리이력의 부품 줄, 판매의 부품·입금 등). 되살리면 재고와 거래 원장도 지우기 전처럼 다시 맞춰져요. 작업현황판과 부품 도면은 각 화면의 「되살리기」를 쓰세요.</span>
      </p>

      {error ? (
        <p className="text-sm text-destructive rounded-3xl border border-dashed p-6 text-center">휴지통을 불러오지 못했어요: {(error as Error).message}</p>
      ) : isLoading ? <Skeleton className="h-40 rounded-3xl" /> : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground rounded-3xl border border-dashed p-8 text-center">
          {q.trim() || kind !== "all" || person !== "all" ? "찾는 조건에 맞는 것이 없어요." : status === "restored" ? "되살린 것이 없어요." : "휴지통이 비어 있어요."}
        </p>
      ) : (
        <ul className="space-y-2">
          {shown.map((g) => {
            const roots = g.roots ?? [];
            const first = rowTitle(g.kind, roots[0]?.data ?? {}, names);
            const more = g.root_count - 1;
            const others = othersText(g.others);
            const path = g.restored_at ? openPath(g.kind, roots[0]?.data ?? {}) : null;
            const note = TRASH_KINDS[g.kind]?.note;
            return (
              <li key={g.tx} className={cn("rounded-2xl border bg-card p-3 sm:p-4 min-w-0", g.restored_at && "opacity-80")}>
                <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1 basis-[16rem] space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", tone(g.kind))}>{kindLabel(g.kind)}</span>
                      {g.legacy && <span className="rounded-full px-2 py-0.5 text-[11px] bg-muted text-muted-foreground" title="이 기능이 생기기 전에 지운 것이라 딸린 줄(부품 줄 등)은 기록이 없어요">옛 기록</span>}
                      {g.restored_at && <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">{byWhom(g.restored_by, "되살림", "되살림")} · {deletedWhen(g.restored_at)}</span>}
                    </div>
                    <p className="font-semibold break-words">{first.title}{more > 0 && <span className="text-muted-foreground font-medium"> 외 {more}{TRASH_KINDS[g.kind]?.unit ?? "개"}</span>}</p>
                    {first.sub && <p className="text-sm text-muted-foreground break-words">{first.sub}</p>}
                    {others && <p className="text-xs text-muted-foreground">같이 지운 것: {others}</p>}
                    {g.legacy && <p className="text-xs text-muted-foreground">옛 기록이라 딸린 줄(부품 줄·사진 등)은 같이 돌아오지 않아요.</p>}
                    {note && !g.restored_at && <p className="text-xs text-muted-foreground">{note}</p>}
                    <p className="text-xs text-muted-foreground">{byWhom(g.deleted_by, "지움", "지운 사람 모름")} · {deletedWhen(g.deleted_at)}</p>
                    {more > 0 && (
                      <button type="button" className="text-xs text-primary font-medium inline-flex items-center gap-0.5" onClick={() => setOpen({ ...open, [g.tx]: !open[g.tx] })}>
                        {open[g.tx] ? "접기" : `${g.root_count}${TRASH_KINDS[g.kind]?.unit ?? "개"} 모두 보기`}
                        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open[g.tx] && "rotate-180")} />
                      </button>
                    )}
                    {open[g.tx] && (
                      <ul className="mt-1 space-y-0.5 text-sm border-l-2 pl-3">
                        {roots.map((r, i) => { const t = rowTitle(g.kind, r.data ?? {}, names); return <li key={r.row_id ?? i} className="break-words">{t.title}{t.sub && <span className="text-muted-foreground"> · {t.sub}</span>}</li>; })}
                        {g.root_count > roots.length && <li className="text-muted-foreground">…외 {g.root_count - roots.length}{TRASH_KINDS[g.kind]?.unit ?? "개"}</li>}
                      </ul>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0 ml-auto">
                    {g.restored_at ? (
                      path && <Button asChild variant="outline" size="sm" className="gap-1.5 rounded-full"><Link to={path}><ExternalLink className="h-3.5 w-3.5" />열기</Link></Button>
                    ) : g.blocked ? (
                      <p className="text-xs text-amber-700 dark:text-amber-300 max-w-[16rem] text-right">{g.blocked}</p>
                    ) : (
                      <Button size="sm" className="gap-1.5 rounded-full" disabled={restore.isPending} onClick={() => setConfirm(g)}>
                        <RotateCcw className="h-4 w-4" />되살리기
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hasNextPage && (
        <Button variant="outline" className="w-full h-12 rounded-2xl bg-card" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
          {isFetchingNextPage ? <Loader2 className="h-4 w-4 animate-spin" /> : "더 보기"}
        </Button>
      )}

      <AlertDialog open={!!confirm} onOpenChange={(v) => { if (!v && !restore.isPending) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2"><RotateCcw className="h-5 w-5 text-primary" />되살릴까요?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-1.5 text-sm">
                {confirm && <p><b className="text-foreground">{kindLabel(confirm.kind)}</b> · {rowTitle(confirm.kind, confirm.roots?.[0]?.data ?? {}, names).title}{confirm.root_count > 1 && ` 외 ${confirm.root_count - 1}${TRASH_KINDS[confirm.kind]?.unit ?? "개"}`}</p>}
                {confirm && othersText(confirm.others) && <p>같이 돌아오는 것: {othersText(confirm.others)}</p>}
                <p>지우기 전 그대로 돌아오고, 재고·거래 원장도 다시 맞춰져요.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={restore.isPending}>그만두기</AlertDialogCancel>
            <AlertDialogAction disabled={restore.isPending} onClick={(e) => { e.preventDefault(); if (confirm) restore.mutate(confirm); }}>
              {restore.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <><RotateCcw className="h-4 w-4 mr-1" />되살리기</>}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

