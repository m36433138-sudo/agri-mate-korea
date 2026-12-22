import { useMemo, useState } from "react";
import { useUserRole } from "@/hooks/useUserRole";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FilterPick, PageHeader, SearchField, ShowMore } from "@/components/page/PageParts";
import { StaffPicker } from "@/components/StaffPicker";
import { useToast } from "@/hooks/use-toast";
import { fetchAllRows } from "@/lib/pagination";
import { mirrorVisit, type OnsiteVisit } from "@/lib/onsiteVisits";
import { cn } from "@/lib/utils";
import {
  FS_CLASSES, FS_STATUS_LABEL, daysSince, fsStatus, isFirstServiceTarget, isLate, machineKind, sortRows, visitFor,
  type FsMachine, type FsRecord, type FsStatus,
} from "@/lib/firstService";
import { CheckCircle2, MoreHorizontal, Phone, Truck } from "lucide-react";

const db = supabase as any;
const kst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

type Row = FsMachine & { rec: FsRecord | null; status: FsStatus; late: boolean; days: number; hint: string | null; visit: Pick<OnsiteVisit, "id" | "status" | "technician" | "scheduled_on"> | null };

const STATUS_STYLE: Record<FsStatus, string> = {
  todo: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  scheduled: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  ycms: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  done: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  skip: "bg-muted text-muted-foreground",
};

function useFirstService() {
  return useQuery({
    queryKey: ["first-service"],
    queryFn: async () => {
      const machines = (await fetchAllRows<FsMachine>((from, to) =>
        db.from("machines")
          .select("id, model_name, serial_number, classification, machine_type, manufacturer, sale_date, customer_id, customers(id, name, phone, address, branch)")
          .eq("machine_type", "새기계").in("classification", FS_CLASSES as unknown as string[])
          .not("sale_date", "is", null).not("customer_id", "is", null)
          .order("sale_date", { ascending: false }).order("id").range(from, to),
      )).filter(isFirstServiceTarget);
      const recs = await fetchAllRows<FsRecord>((from, to) => db.from("machine_50h_services").select("*").order("id").range(from, to));
      const visitIds = recs.map((r) => r.onsite_visit_id).filter(Boolean) as string[];
      const visits = new Map<string, Row["visit"]>();
      for (let i = 0; i < visitIds.length; i += 200) {
        const { data } = await db.from("onsite_visits").select("id, status, technician, scheduled_on").in("id", visitIds.slice(i, i + 200));
        (data ?? []).forEach((v: NonNullable<Row["visit"]>) => visits.set(v.id, v));
      }
      // 수리이력에 「50시간」이 적힌 기계는 이미 받았을 수 있어 알려 준다
      const hints = new Map<string, string>();
      const ids = machines.map((m) => m.id);
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await db.from("repairs").select("machine_id, repair_date")
          .in("machine_id", ids.slice(i, i + 200)).or("repair_content.ilike.%50시간%,repair_content.ilike.%50h%,repair_content.ilike.%50 시간%");
        (data ?? []).forEach((r: { machine_id: string; repair_date: string }) => { if (!hints.has(r.machine_id)) hints.set(r.machine_id, r.repair_date); });
      }
      return { machines, recs: new Map(recs.map((r) => [r.machine_id, r])), visits, hints };
    },
  });
}

export default function FirstServicePage() {
  // 기록·출장 잡기는 「50시간 A/S 기록」 권한, 「출장 잡기」는 방문수리 등록 권한도 필요
  const { hasPermission } = useUserRole();
  const canManage = hasPermission("manage_first_service");
  const canOnsite = canManage && hasPermission("manage_onsite");
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data, isLoading, error } = useFirstService();
  const today = kst();
  const [view, setView] = useState<"todo" | "done" | "all">("todo");
  const [kind, setKind] = useState<"all" | "농업용트랙터" | "콤바인">("all");
  const [year, setYear] = useState<string>("recent");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);
  const [dialog, setDialog] = useState<{ row: Row; mode: "done" | "skip" } | null>(null);

  const rows: Row[] = useMemo(() => {
    if (!data) return [];
    return data.machines.map((m) => {
      const rec = data.recs.get(m.id) ?? null;
      const status = fsStatus(rec);
      return {
        ...m, rec, status, late: isLate(status, m.sale_date, today), days: m.sale_date ? daysSince(m.sale_date, today) : 0,
        hint: data.hints.get(m.id) ?? null, visit: rec?.onsite_visit_id ? data.visits.get(rec.onsite_visit_id) ?? null : null,
      };
    });
  }, [data, today]);

  const years = useMemo(() => [...new Set(rows.map((r) => r.sale_date?.slice(0, 4)).filter(Boolean) as string[])].sort().reverse(), [rows]);
  const thisYear = today.slice(0, 4);
  const inYear = (r: Row) => year === "all" || (year === "recent" ? (r.sale_date ?? "") >= `${Number(thisYear) - 1}-01-01` : r.sale_date?.startsWith(year));
  const scoped = rows.filter((r) => inYear(r) && (kind === "all" || r.classification === kind));
  const counts = {
    todo: scoped.filter((r) => r.status === "todo").length,
    late: scoped.filter((r) => r.late).length,
    scheduled: scoped.filter((r) => r.status === "scheduled").length,
    ycms: scoped.filter((r) => r.status === "ycms").length,
    done: scoped.filter((r) => r.status === "done").length,
  };
  const term = q.trim().toLowerCase();
  const shown = sortRows(scoped.filter((r) =>
    (view === "all" || (view === "todo" ? ["todo", "scheduled", "ycms"].includes(r.status) : ["done", "skip"].includes(r.status)))
    && (!term || [r.customers?.name, r.customers?.phone, r.model_name, r.serial_number].some((v) => v?.toLowerCase().includes(term))),
  ));

  const refresh = () => qc.invalidateQueries({ queryKey: ["first-service"] });
  const upsert = useMutation({
    mutationFn: async (v: Partial<FsRecord> & { machine_id: string }) => {
      const { error } = await db.from("machine_50h_services").upsert(v, { onConflict: "machine_id" });
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: (e: Error) => toast({ title: "저장하지 못했어요", description: e.message, variant: "destructive" }),
  });
  const schedule = useMutation({
    mutationFn: async (row: Row) => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      const { data: visit, error } = await db.from("onsite_visits").insert({ ...visitFor(row), created_by: uid, updated_by: uid }).select("*").single();
      if (error) throw new Error(error.message.includes("row-level") ? "방문수리를 잡을 권한이 없어요. 관리자에게 부탁해 주세요." : error.message);
      void mirrorVisit(visit as OnsiteVisit);
      const { error: e2 } = await db.from("machine_50h_services").upsert({ machine_id: row.id, onsite_visit_id: visit.id }, { onConflict: "machine_id" });
      if (e2) throw new Error(e2.message);
    },
    onSuccess: (_d, row) => { toast({ title: `${row.customers?.name ?? ""} 50시간 A/S를 방문수리에 잡았어요`, description: "방문수리 화면에서 기사와 날짜를 정해 주세요." }); refresh(); qc.invalidateQueries({ queryKey: ["onsite-visits"] }); },
    onError: (e: Error) => toast({ title: "출장을 잡지 못했어요", description: e.message, variant: "destructive" }),
  });
  const reset = (row: Row) => upsert.mutate({ machine_id: row.id, done_on: null, hours: null, technician: null, ycms_done: false, ycms_done_on: null, skipped: false, skip_reason: null });

  return (
    <div className="space-y-4">
      <PageHeader
        title="50시간 A/S"
        sub={<>새 얀마 트랙터·콤바인의 첫 50시간 점검과 YCMS 등록<span className="hidden sm:inline"> · 안 받은 고객은 한가한 철에 먼저 출장 가요</span></>}
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {([
          ["안 받음", counts.todo, counts.late ? `그중 ${counts.late}대는 판 지 60일 넘음` : "판 지 60일 안", "text-rose-600 dark:text-rose-400"],
          ["출장 잡힘", counts.scheduled, "방문수리에 있음", "text-sky-600 dark:text-sky-400"],
          ["YCMS 등록 필요", counts.ycms, "받았는데 본사 등록 전", "text-amber-600 dark:text-amber-400"],
          ["완료", counts.done, "받고 YCMS까지", "text-emerald-600 dark:text-emerald-400"],
        ] as const).map(([l, n, s, c]) => (
          <div key={l} className="rounded-2xl border bg-card px-3 py-2.5">
            <p className="text-xs text-muted-foreground">{l}</p>
            <p className={cn("text-2xl font-extrabold tabular-nums", c)}>{n}<span className="text-sm font-semibold text-muted-foreground">대</span></p>
            <p className="text-[11px] text-muted-foreground">{s}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-2 md:flex md:flex-wrap md:items-center">
        <SearchField value={q} onChange={setQ} placeholder="고객·전화·모델·제조번호" className="col-span-full md:min-w-[14rem]" />
        <FilterPick label="보기" value={view} onChange={(v) => { setView(v); setLimit(100); }} options={[{ value: "todo", label: "할 일" }, { value: "done", label: "끝난 것" }, { value: "all", label: "전체" }]} />
        <FilterPick<typeof kind> label="기종" value={kind} onChange={setKind} options={[{ value: "all", label: "전체 기종" }, { value: "농업용트랙터", label: "트랙터" }, { value: "콤바인", label: "콤바인" }]} />
        <Select value={year} onValueChange={setYear}>
          <SelectTrigger aria-label="판매 연도" className="h-11 min-w-0 gap-1 rounded-xl bg-card px-3 text-[13px] md:w-auto md:text-sm [&>span]:truncate"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="recent">최근 2년 판매</SelectItem>
            {years.map((y) => <SelectItem key={y} value={String(y)}>{y}년 판매</SelectItem>)}
            <SelectItem value="all">전체 연도</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {error ? <p className="text-sm text-destructive">불러오지 못했어요: {(error as Error).message}</p>
        : isLoading ? <Skeleton className="h-64 rounded-3xl" />
        : shown.length === 0 ? <p className="rounded-3xl border border-dashed p-8 text-center text-muted-foreground">{view === "todo" ? "할 일이 없어요" : "해당하는 기계가 없어요"}</p>
        : (
          <ul className="grid gap-2 lg:grid-cols-2">
            {shown.slice(0, limit).map((r) => (
              <li key={r.id} className={cn("rounded-2xl border bg-card p-3.5 space-y-2", r.late && "border-rose-500/50")}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[15px] truncate">
                      {r.customer_id ? <Link to={`/customers/${r.customer_id}`} className="hover:underline">{r.customers?.name ?? "고객"}</Link> : "고객"}
                      <span className="ml-1.5 text-xs font-medium text-muted-foreground">{r.customers?.branch}</span>
                    </p>
                    <p className="text-sm">
                      <Link to={`/machines/${r.id}`} className="font-semibold hover:underline">{r.model_name}</Link>
                      <span className="text-muted-foreground"> · {machineKind(r.classification)}{r.serial_number ? ` · ${r.serial_number}` : ""}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">판매 {r.sale_date} · {r.days}일 전{r.late ? " · 늦음" : ""}</p>
                  </div>
                  <span className={cn("rounded-full px-2.5 py-1 text-xs font-bold shrink-0", r.late ? "bg-rose-600 text-white" : STATUS_STYLE[r.status])}>{FS_STATUS_LABEL[r.status]}</span>
                  {canManage && <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="더 보기"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setDialog({ row: r, mode: "done" })}>{r.rec?.done_on ? "받은 내용 고치기" : "받음 기록"}</DropdownMenuItem>
                      {r.status !== "skip" && <DropdownMenuItem onClick={() => setDialog({ row: r, mode: "skip" })}>해당없음으로</DropdownMenuItem>}
                      {r.rec && (r.rec.done_on || r.rec.skipped) && <DropdownMenuItem onClick={() => reset(r)}>안 받음으로 되돌리기</DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>}
                </div>

                {r.hint && r.status !== "done" && (
                  <p className="text-xs rounded-xl bg-sky-500/10 text-sky-800 dark:text-sky-300 px-2.5 py-1.5">수리이력에 「50시간」 기록이 있어요 ({r.hint}). 받은 거라면 「받음 기록」을 눌러 주세요.</p>
                )}
                {r.rec?.done_on && (
                  <p className="text-xs text-muted-foreground">받은 날 {r.rec.done_on}{r.rec.hours != null ? ` · ${r.rec.hours}시간` : ""}{r.rec.technician ? ` · ${r.rec.technician}` : ""}{r.rec.ycms_done ? ` · YCMS 등록 ${r.rec.ycms_done_on ?? ""}` : ""}</p>
                )}
                {r.status === "skip" && <p className="text-xs text-muted-foreground">해당없음{r.rec?.skip_reason ? ` · ${r.rec.skip_reason}` : ""}</p>}
                {r.visit && r.status === "scheduled" && (
                  <p className="text-xs text-muted-foreground">방문수리 {r.visit.status}{r.visit.technician ? ` · ${r.visit.technician}` : " · 기사 미정"}{r.visit.scheduled_on ? ` · ${r.visit.scheduled_on}` : ""} · <Link to="/onsite-repairs" className="text-primary">방문수리 보기</Link></p>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {r.customers?.phone && <Button asChild size="sm" variant="outline" className="h-8 gap-1"><a href={`tel:${r.customers.phone}`}><Phone className="h-3.5 w-3.5" /> 전화</a></Button>}
                  {canManage && (r.status === "todo" || r.status === "scheduled") && (
                    <Button size="sm" className="h-8 gap-1" onClick={() => setDialog({ row: r, mode: "done" })}><CheckCircle2 className="h-3.5 w-3.5" /> 받음 기록</Button>
                  )}
                  {canOnsite && r.status === "todo" && (
                    <Button size="sm" variant="outline" className="h-8 gap-1" disabled={schedule.isPending} onClick={() => schedule.mutate(r)}><Truck className="h-3.5 w-3.5" /> 출장 잡기</Button>
                  )}
                  {canManage && r.status === "ycms" && (
                    <Button size="sm" className="h-8 gap-1 bg-amber-600 hover:bg-amber-700" onClick={() => upsert.mutate({ machine_id: r.id, ycms_done: true, ycms_done_on: today })}>YCMS 등록했어요</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      <ShowMore shown={Math.min(limit, shown.length)} total={shown.length} onMore={() => setLimit((n) => n + 100)} />

      {dialog && <RecordDialog row={dialog.row} mode={dialog.mode} today={today} onClose={() => setDialog(null)}
        onSave={(v) => upsert.mutate({ machine_id: dialog.row.id, ...v }, { onSuccess: () => setDialog(null) })} saving={upsert.isPending} />}
    </div>
  );
}

function RecordDialog({ row, mode, today, onClose, onSave, saving }: {
  row: Row; mode: "done" | "skip"; today: string; onClose: () => void; saving: boolean;
  onSave: (v: Partial<FsRecord>) => void;
}) {
  const rec = row.rec;
  const [doneOn, setDoneOn] = useState(rec?.done_on ?? row.hint ?? today);
  const [hours, setHours] = useState(rec?.hours != null ? String(rec.hours) : "");
  const [tech, setTech] = useState(rec?.technician ?? row.visit?.technician ?? "");
  const [ycms, setYcms] = useState(rec?.ycms_done ?? false);
  const [notes, setNotes] = useState(rec?.notes ?? "");
  const [reason, setReason] = useState(rec?.skip_reason ?? "");
  const who = `${row.customers?.name ?? ""} · ${row.model_name}`;
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{mode === "done" ? "50시간 A/S 받음" : "해당없음"} <span className="block text-sm font-normal text-muted-foreground">{who}</span></DialogTitle></DialogHeader>
        {mode === "done" ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div><Label>받은 날</Label><Input type="date" value={doneOn} onChange={(e) => setDoneOn(e.target.value)} /></div>
              <div><Label>사용시간</Label><Input inputMode="numeric" placeholder="예: 52" value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, ""))} /></div>
            </div>
            <div><Label>기사</Label><StaffPicker multiple value={tech} onChange={setTech} placeholder="기사 선택" /></div>
            <label className="flex items-center gap-2 rounded-xl border p-3 cursor-pointer">
              <Checkbox checked={ycms} onCheckedChange={(v) => setYcms(!!v)} />
              <span className="text-sm"><b>YCMS에 등록했어요</b><span className="block text-xs text-muted-foreground">등록해야 얀마 본사가 필터·오일 값을 줘요</span></span>
            </label>
            <div><Label>메모</Label><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="예: 엔진오일·필터 교환" /></div>
          </div>
        ) : (
          <div className="space-y-2">
            <Label>이유</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 고객이 다른 곳에서 받음, 기계 되팜" />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button disabled={saving || (mode === "done" && !doneOn)} onClick={() => onSave(mode === "done"
            ? { done_on: doneOn, hours: hours ? Number(hours) : null, technician: tech || null, ycms_done: ycms, ycms_done_on: ycms ? (rec?.ycms_done_on ?? today) : null, notes: notes.trim() || null, skipped: false, skip_reason: null }
            : { skipped: true, skip_reason: reason.trim() || null })}>
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
