import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useOpenParam } from "@/hooks/useOpenParam";
import { toast as sonner } from "sonner";
import { formatPrice, formatDate } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Check, Plus, Pencil, Trash2, Laptop, Car, MapPin, Wrench, CalendarDays, Gauge, Banknote, PackageOpen, Map, ChevronDown, ChevronUp, ClipboardCheck, Bell } from "lucide-react";
import { splitNames } from "@/hooks/useTechnicians";
import { FilterChips, PageHeader, SectionNav } from "@/components/page/PageParts";
import { ASSET_SECTIONS, validTab } from "@/lib/sectionTabs";
import { cn } from "@/lib/utils";
import { VehicleDocs } from "@/components/docs/VehicleDocs";
import { StaffPicker } from "@/components/StaffPicker";
import { useUserRole } from "@/hooks/useUserRole";
import {
  CYCLE_CHOICES, INSPECTION_TONE_STYLE, INSPECTION_TYPE, WINDOW_AFTER, WINDOW_BEFORE, addDays, addMonths,
  checkVehicle, inInspectionWindow, inspectionStatus, localToday, matchesVehicleFilter, nextDueBase, sortVehicles, stageLabel, suggestNextDue, vehicleLabel,
  type InspectionStatus, type VehicleFilter,
} from "@/lib/vehicleInspection";
import {
  MAINTENANCE_KEY, VEHICLES_KEY, useVehicleAlerts, useVehicles,
  type InspectionAlert, type Maintenance, type Vehicle,
} from "@/components/assets/vehicleData";

// ── 타입 ─────────────────────────────────────────────────────

interface Equipment {
  id: string; name: string; category: string; serial_number: string | null;
  purchase_date: string | null; purchase_price: number | null; vendor: string | null;
  status: string; notes: string | null; created_at: string;
}
interface Property {
  id: string; name: string; property_type: string; address: string | null;
  area: number | null; area_unit: string; purchase_date: string | null;
  purchase_price: number | null; latitude: number | null; longitude: number | null;
  notes: string | null; created_at: string;
}

// ── 공통 유틸 ─────────────────────────────────────────────────

const EQUIP_CATEGORIES = ["노트북", "디지털장비", "기타"];
const EQUIP_STATUSES   = ["사용중", "보관", "폐기"];
const VEHICLE_STATUSES = ["사용중", "매각", "폐차"];
const PROPERTY_TYPES   = ["토지", "건물", "창고", "기타"];
const MAINT_TYPES      = [INSPECTION_TYPE, "엔진오일교환", "타이어교환", "수리", "정기점검", "기타"];

const EQUIP_STATUS_STYLE: Record<string, string> = {
  "사용중": "bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-400",
  "보관":   "bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400",
  "폐기":   "bg-red-100 dark:bg-red-500/15 text-red-600 dark:text-red-400",
};
const VEHICLE_STATUS_STYLE: Record<string, string> = {
  "사용중": "bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400",
  "매각":   "bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400",
  "폐차":   "bg-red-100 dark:bg-red-500/15 text-red-600 dark:text-red-400",
};
const PROPERTY_TYPE_STYLE: Record<string, string> = {
  "토지":  "bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  "건물":  "bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400",
  "창고":  "bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400",
  "기타":  "bg-gray-100 dark:bg-gray-500/15 text-gray-600 dark:text-gray-400",
};

function Badge({ text, style }: { text: string; style: string }) {
  return <span className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-xs font-bold ${style}`}>{text}</span>;
}

function openKakaoMap(address?: string | null, lat?: number | null, lng?: number | null) {
  if (lat && lng) {
    window.open(`https://map.kakao.com/link/map/${lat},${lng}`, "_blank");
  } else if (address) {
    window.open(`https://map.kakao.com/?q=${encodeURIComponent(address)}`, "_blank");
  }
}

function openGoogleMap(address?: string | null, lat?: number | null, lng?: number | null) {
  if (lat && lng) {
    window.open(`https://www.google.com/maps?q=${lat},${lng}`, "_blank");
  } else if (address) {
    window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address!)}`, "_blank");
  }
}

// ══════════════════════════════════════════════════════════════
// ── 전자장비 탭
// ══════════════════════════════════════════════════════════════

function EquipmentTab() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Equipment | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Equipment | null>(null);

  const emptyForm = () => ({ name: "", category: "노트북", serial_number: "", purchase_date: "", purchase_price: "", vendor: "", status: "사용중", notes: "" });
  const [form, setForm] = useState(emptyForm());
  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["assets_equipment"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("assets_equipment").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data as Equipment[];
    },
  });

  const openAdd = () => { setEditTarget(null); setForm(emptyForm()); setFormOpen(true); };
  const openEdit = (item: Equipment) => {
    setEditTarget(item);
    setForm({
      name: item.name, category: item.category, serial_number: item.serial_number || "",
      purchase_date: item.purchase_date || "", purchase_price: item.purchase_price ? String(item.purchase_price) : "",
      vendor: item.vendor || "", status: item.status, notes: item.notes || "",
    });
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name, category: form.category,
        serial_number: form.serial_number || null, purchase_date: form.purchase_date || null,
        purchase_price: form.purchase_price ? parseInt(form.purchase_price) : null,
        vendor: form.vendor || null, status: form.status, notes: form.notes || null,
      };
      if (editTarget) {
        const { error } = await (supabase as any).from("assets_equipment").update(payload).eq("id", editTarget.id);
        if (error) throw error;
      } else {
        const { error } = await (supabase as any).from("assets_equipment").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["assets_equipment"] }); toast({ title: editTarget ? "수정 완료" : "등록 완료" }); setFormOpen(false); },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).from("assets_equipment").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["assets_equipment"] }); toast({ title: "삭제되었습니다." }); setDeleteTarget(null); },
    onError: (e: any) => toast({ title: "삭제 실패", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <p className="text-sm text-muted-foreground font-medium">{isLoading ? "..." : `전체 ${items.length}개`}</p>
        <Button className="h-11 rounded-xl px-5" onClick={openAdd}><Plus className="h-4 w-4" /> 장비 등록</Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[1,2,3].map(i => <Skeleton key={i} className="h-40 rounded-2xl" />)}
        </div>
      ) : items.length === 0 ? (
        <div className="py-16 text-center text-muted-foreground text-sm">등록된 장비가 없습니다</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.map(item => (
            <div key={item.id} className="bg-card rounded-2xl border border-border/50 shadow-sm hover:shadow-md transition-shadow p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-500/15 flex items-center justify-center shrink-0">
                    <Laptop className="h-4.5 w-4.5 text-blue-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-base leading-tight truncate">{item.name}</p>
                    <Badge text={item.category} style="bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400" />
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => openEdit(item)} className="p-1.5 rounded-lg hover:bg-muted/60 transition-colors">
                    <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                  <button onClick={() => setDeleteTarget(item)} className="p-1.5 rounded-lg hover:bg-red-50 transition-colors">
                    <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                {item.serial_number && <p className="text-xs text-muted-foreground font-mono">S/N: {item.serial_number}</p>}
                {item.vendor && <p className="text-xs text-muted-foreground">제조사/업체: {item.vendor}</p>}
                {item.purchase_date && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CalendarDays className="h-3 w-3" /> 구매일: {formatDate(item.purchase_date)}
                  </div>
                )}
                {item.purchase_price && (
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Banknote className="h-3 w-3 text-muted-foreground" /> {formatPrice(item.purchase_price)}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-border/40">
                <Badge text={item.status} style={EQUIP_STATUS_STYLE[item.status] || "bg-gray-100 dark:bg-gray-500/15 text-gray-600 dark:text-gray-400"} />
                {item.notes && <p className="text-[11px] text-muted-foreground truncate ml-2 max-w-[120px]">{item.notes}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 등록/수정 다이얼로그 */}
      <Dialog open={formOpen} onOpenChange={v => !v && setFormOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{editTarget ? "장비 수정" : "장비 등록"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><Label>장비명 *</Label><Input value={form.name} onChange={e => set("name", e.target.value)} placeholder="MacBook Pro 14" /></div>
            <div>
              <Label>분류</Label>
              <Select value={form.category} onValueChange={v => set("category", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{EQUIP_CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>상태</Label>
              <Select value={form.status} onValueChange={v => set("status", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{EQUIP_STATUSES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="col-span-2"><Label>시리얼 번호 (S/N)</Label><Input value={form.serial_number} onChange={e => set("serial_number", e.target.value)} className="font-mono" /></div>
            <div className="col-span-2"><Label>제조사 / 구매처</Label><Input value={form.vendor} onChange={e => set("vendor", e.target.value)} /></div>
            <div><Label>구매일</Label><Input type="date" value={form.purchase_date} onChange={e => set("purchase_date", e.target.value)} /></div>
            <div><Label>구매가 (원)</Label><Input type="number" value={form.purchase_price} onChange={e => set("purchase_price", e.target.value)} /></div>
            <div className="col-span-2"><Label>비고</Label><Textarea value={form.notes} onChange={e => set("notes", e.target.value)} rows={2} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>취소</Button>
            <Button onClick={() => saveMutation.mutate()} disabled={!form.name.trim() || saveMutation.isPending}>
              {saveMutation.isPending ? "저장 중..." : editTarget ? "수정" : "등록"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 삭제 확인 */}
      <AlertDialog open={!!deleteTarget} onOpenChange={v => { if (!v) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>장비를 삭제하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>{deleteTarget?.name} 장비 정보가 영구 삭제됩니다.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// ── 차량 탭
// ══════════════════════════════════════════════════════════════

const chipClass = (active: boolean) => cn(
  "rounded-full border px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-50",
  active ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-muted border-border",
);

/** 날짜·시각을 이 기기 시간으로 「12/16」 */
const shortDay = (iso: string) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}`; };

function alertText(a: InspectionAlert): { text: string; title?: string } {
  const head = `${shortDay(a.sent_at)} ${stageLabel(a.stage)} 알림`;
  if (a.devices === 0) return { text: `${head}: 받을 기기가 없어요 (앱·알림 설정에서 알림을 켜 주세요)` };
  if (a.error && !a.delivered) return { text: `${head}을 보내지 못했어요`, title: a.error };
  return { text: `${head} 보냄${a.delivered ? ` · 기기 ${a.delivered}대` : ""}`, title: a.error ?? undefined };
}

/** 차량 카드의 정기검사 칸: 상태·다음 할 일·알림 받는 사람·마지막 알림 */
function InspectionBox({ v, s, lastAlert, onRecord, onSetDue }: {
  v: Vehicle; s: InspectionStatus; lastAlert?: InspectionAlert; onRecord: () => void; onSetDue: () => void;
}) {
  const who = ["관리자", ...splitNames(v.inspection_notify)].join(", ");
  const sent = lastAlert ? alertText(lastAlert) : null;
  return (
    <div className={cn("rounded-xl border px-3 py-2.5 space-y-2", INSPECTION_TONE_STYLE[s.tone])}>
      <div className="flex items-start gap-2">
        <ClipboardCheck className="h-4 w-4 mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold leading-snug">{s.title}</p>
          <p className="text-xs leading-snug opacity-90 mt-0.5">{s.detail}</p>
        </div>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0 text-[11px] leading-snug opacity-80 space-y-0.5">
          {s.tone !== "none" && <p className="truncate"><Bell className="inline h-3 w-3 mr-1 -mt-0.5" />알림 받는 사람: {who}</p>}
          {sent && <p title={sent.title}>{sent.text}</p>}
        </div>
        {s.tone === "none" ? (
          <Button size="sm" variant="outline" className="h-7 text-xs px-2.5 shrink-0" onClick={onSetDue}>만료일 넣기</Button>
        ) : (
          <Button size="sm" variant="outline" className="h-7 text-xs px-2.5 shrink-0" onClick={onRecord}>
            <ClipboardCheck className="h-3 w-3 mr-1" /> 검사 받음
          </Button>
        )}
      </div>
    </div>
  );
}

function VehiclesTab() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Vehicle | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Vehicle | null>(null);
  const [maintOpen, setMaintOpen] = useState(false);
  const [maintVehicle, setMaintVehicle] = useState<Vehicle | null>(null);
  const [maintPreset, setMaintPreset] = useState<string | undefined>(undefined);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [focusInspection, setFocusInspection] = useState(false);
  const inspectionRef = useRef<HTMLDivElement>(null);
  const today = localToday();

  const emptyForm = () => ({
    name: "", plate_number: "", purchase_date: "", purchase_price: "", current_mileage: "", status: "사용중", notes: "",
    inspection_due: "", inspection_cycle_months: "", inspection_notify: "",
  });
  const [form, setForm] = useState(emptyForm());
  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));

  const { data: rawVehicles = [], isLoading } = useVehicles();
  const { data: alerts = [] } = useVehicleAlerts();
  const { data: allMaint = [] } = useQuery({
    queryKey: MAINTENANCE_KEY,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("assets_vehicle_maintenance").select("*").order("date", { ascending: false });
      if (error) throw error;
      return data as Maintenance[];
    },
  });

  // 검사 만료일이 빠른 차부터. 받을 때가 된 차와 올해 받은 차를 따로 볼 수 있다
  const [filter, setFilter] = useState<VehicleFilter>("all");
  const rows = useMemo(() => sortVehicles(rawVehicles).map(v => ({
    v, check: checkVehicle(v, allMaint.filter(m => m.vehicle_id === v.id && m.maintenance_type === INSPECTION_TYPE).map(m => m.date), today),
  })), [rawVehicles, allMaint, today]);
  const count = (f: VehicleFilter) => rows.filter(x => matchesVehicleFilter(x.check, f)).length;
  const shown = rows.filter(x => matchesVehicleFilter(x.check, filter));

  const openAdd = () => { setEditTarget(null); setForm(emptyForm()); setFocusInspection(false); setFormOpen(true); };
  const openEdit = (v: Vehicle, toInspection = false) => {
    setEditTarget(v);
    setFocusInspection(toInspection);
    setForm({
      name: v.name, plate_number: v.plate_number || "", purchase_date: v.purchase_date || "",
      purchase_price: v.purchase_price ? String(v.purchase_price) : "",
      current_mileage: v.current_mileage ? String(v.current_mileage) : "",
      status: v.status, notes: v.notes || "",
      inspection_due: v.inspection_due || "",
      inspection_cycle_months: v.inspection_cycle_months ? String(v.inspection_cycle_months) : "",
      inspection_notify: v.inspection_notify || "",
    });
    setFormOpen(true);
  };
  const openMaint = (v: Vehicle, preset?: string) => { setMaintVehicle(v); setMaintPreset(preset); setMaintOpen(true); };
  // 홈 「이번 주에 할 일」과 「다가오는 기한」에서 누르면 그 차의 「검사 받음」 창이 바로 열린다
  useOpenParam("done", !isLoading, id => { const v = rawVehicles.find(x => x.id === id); if (v) { setExpandedId(v.id); openMaint(v, INSPECTION_TYPE); } });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name, plate_number: form.plate_number || null, purchase_date: form.purchase_date || null,
        purchase_price: form.purchase_price ? parseInt(form.purchase_price) : null,
        current_mileage: form.current_mileage ? parseInt(form.current_mileage) : null,
        status: form.status, notes: form.notes || null,
        inspection_due: form.inspection_due || null,
        inspection_cycle_months: form.inspection_cycle_months ? parseInt(form.inspection_cycle_months) : null,
        inspection_notify: form.inspection_notify.trim() || null,
      };
      if (editTarget) {
        const { error } = await (supabase as any).from("assets_vehicles").update(payload).eq("id", editTarget.id);
        if (error) throw error;
      } else {
        const { error } = await (supabase as any).from("assets_vehicles").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: VEHICLES_KEY }); toast({ title: editTarget ? "수정 완료" : "등록 완료" }); setFormOpen(false); },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).from("assets_vehicles").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: VEHICLES_KEY }); toast({ title: "삭제되었습니다." }); setDeleteTarget(null); },
    onError: (e: any) => toast({ title: "삭제 실패", description: e.message, variant: "destructive" }),
  });

  const cycleHint = CYCLE_CHOICES.find(c => String(c.months) === form.inspection_cycle_months)?.hint;

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <p className="text-sm text-muted-foreground font-medium">{isLoading ? "..." : `전체 ${rows.length}대`}</p>
        <Button className="h-11 rounded-xl px-5" onClick={openAdd}><Plus className="h-4 w-4" /> 차량 등록</Button>
      </div>

      {rows.length > 0 && (
        <FilterChips<VehicleFilter> label="정기검사로 거르기" value={filter} onChange={setFilter} options={[
          { value: "all", label: "모두", count: rows.length },
          { value: "todo", label: "검사할 차", count: count("todo") },
          { value: "done", label: "올해 받음", count: count("done") },
        ]} />
      )}

      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-[72px] rounded-2xl" />)}</div>
      ) : rows.length === 0 ? (
        <div className="py-16 text-center text-muted-foreground text-sm">등록된 차량이 없습니다</div>
      ) : shown.length === 0 ? (
        <div className="py-16 text-center text-muted-foreground text-sm">{filter === "todo" ? "지금 검사받을 차가 없어요" : "올해 검사받은 차가 아직 없어요"}</div>
      ) : (
        <div className="space-y-2">
          {shown.map(({ v, check }) => {
            const maint = allMaint.filter(m => m.vehicle_id === v.id);
            const lastMaint = maint[0];
            const expanded = expandedId === v.id;
            const active = v.status === "사용중";
            const ins = inspectionStatus(v.inspection_due, today);
            const lastAlert = alerts.find(a => a.vehicle_id === v.id && a.due === v.inspection_due);
            return (
              <div key={v.id} className="bg-card rounded-2xl border border-border/50 shadow-sm hover:shadow-md transition-shadow overflow-hidden">
                <div className="flex items-center gap-2 pr-3">
                  <button type="button" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : v.id)}
                    className="flex min-h-[72px] flex-1 min-w-0 items-center gap-3 py-2.5 pl-3 text-left">
                    <span className={cn("w-[4.4rem] shrink-0 rounded-full border px-1 py-1 text-center text-xs font-bold tabular-nums", active ? INSPECTION_TONE_STYLE[ins.tone] : INSPECTION_TONE_STYLE.none)}>{check.pill}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-1.5">
                        <span className="shrink-0 text-[17px] font-bold leading-tight tabular-nums">{v.plate_number || v.name}</span>
                        {v.plate_number && <span className="truncate text-[13px] text-muted-foreground">{v.name}</span>}
                      </span>
                      <span className="block text-[13px] text-muted-foreground tabular-nums">{check.line}</span>
                      {check.doneOn && <span className="flex items-center gap-1 text-[13px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums"><Check className="h-3.5 w-3.5" />{check.doneOn.replace(/-/g, ".")} 받음</span>}
                    </span>
                    {!check.todo && (expanded ? <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />)}
                  </button>
                  {check.todo && <Button className="h-11 shrink-0 rounded-xl px-3.5" onClick={() => (v.inspection_due ? openMaint(v, INSPECTION_TYPE) : openEdit(v, true))}>{v.inspection_due ? <><Check className="h-4 w-4" /> 검사 받음</> : "만료일 넣기"}</Button>}
                </div>
                {expanded && <div className="space-y-3 border-t border-border/40 p-4">
                  <div className="grid grid-cols-2 gap-2">
                    {v.current_mileage && (
                      <div className="flex items-center gap-1.5 text-sm">
                        <Gauge className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="font-semibold tabular-nums">{v.current_mileage.toLocaleString()}</span>
                        <span className="text-xs text-muted-foreground">km</span>
                      </div>
                    )}
                    {v.purchase_price && (
                      <div className="flex items-center gap-1 text-sm font-semibold">
                        <Banknote className="h-3.5 w-3.5 text-muted-foreground" />
                        {formatPrice(v.purchase_price)}
                      </div>
                    )}
                  </div>

                  {v.notes && (
                    <ul aria-label="차량 내용" className="space-y-0.5 text-sm">
                      {v.notes.split("\n").map(t => t.trim()).filter(Boolean).map((t, i) => <li key={i} className="break-words tabular-nums">{t}</li>)}
                    </ul>
                  )}

                  {active && (
                    <InspectionBox v={v} s={ins} lastAlert={lastAlert}
                      onRecord={() => openMaint(v, INSPECTION_TYPE)} onSetDue={() => openEdit(v, true)} />
                  )}

                  <VehicleDocs vehicle={v} />

                  {lastMaint && (
                    <div className="flex items-center gap-1.5 px-3 py-2 bg-amber-50 dark:bg-amber-500/15 rounded-xl">
                      <Wrench className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">마지막 정비: {lastMaint.maintenance_type}</p>
                        <p className="text-[11px] text-amber-600 dark:text-amber-400">{formatDate(lastMaint.date)}{lastMaint.mileage ? ` · ${lastMaint.mileage.toLocaleString()}km` : ""}</p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Badge text={v.status} style={VEHICLE_STATUS_STYLE[v.status] || "bg-gray-100 dark:bg-gray-500/15 text-gray-600 dark:text-gray-400"} />
                    <span className="flex-1" />
                    <Button size="sm" variant="outline" className="h-10" onClick={() => openEdit(v)}><Pencil className="h-3.5 w-3.5" /> 고치기</Button>
                    <Button size="sm" variant="outline" className="h-10" onClick={() => openMaint(v)}><Plus className="h-3.5 w-3.5" /> 정비 기록</Button>
                    <Button size="icon" variant="ghost" className="h-10 w-10" aria-label="차량 삭제" onClick={() => setDeleteTarget(v)}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button>
                  </div>
                </div>}

                {/* 정비 이력 펼치기 */}
                {expanded && maint.length > 0 && (
                  <div className="border-t border-border/40 bg-muted/30 px-4 py-3 space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground mb-2">정비 이력</p>
                    {maint.map(m => <MaintenanceRow key={m.id} m={m} />)}
                  </div>
                )}
                {expanded && maint.length === 0 && (
                  <div className="border-t border-border/40 bg-muted/30 px-4 py-3 text-center text-xs text-muted-foreground">
                    정비 이력이 없습니다
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 차량 등록/수정 */}
      <Dialog open={formOpen} onOpenChange={v => !v && setFormOpen(false)}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto"
          onOpenAutoFocus={e => {
            // 휴대폰에서 열자마자 키보드가 올라오지 않게. 「만료일 넣기」로 열었으면 정기검사 칸으로 내려 준다
            if (!editTarget) return;
            e.preventDefault();
            if (focusInspection) setTimeout(() => inspectionRef.current?.scrollIntoView({ block: "center" }), 60);
          }}>
          <DialogHeader><DialogTitle>{editTarget ? "차량 수정" : "차량 등록"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><Label>차명 *</Label><Input value={form.name} onChange={e => set("name", e.target.value)} placeholder="현대 포터II" /></div>
            <div className="col-span-2"><Label>차량번호</Label><Input value={form.plate_number} onChange={e => set("plate_number", e.target.value)} placeholder="123가 4567" className="font-mono" /></div>
            <div>
              <Label>상태</Label>
              <Select value={form.status} onValueChange={v => set("status", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{VEHICLE_STATUSES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>현재 주행거리 (km)</Label><Input type="number" value={form.current_mileage} onChange={e => set("current_mileage", e.target.value)} /></div>
            <div><Label>구매일</Label><Input type="date" value={form.purchase_date} onChange={e => set("purchase_date", e.target.value)} /></div>
            <div><Label>구매가 (원)</Label><Input type="number" value={form.purchase_price} onChange={e => set("purchase_price", e.target.value)} /></div>

            <div ref={inspectionRef} className="col-span-2 rounded-xl border border-border/60 bg-muted/20 p-3 space-y-3">
              <p className="text-sm font-bold flex items-center gap-1.5"><ClipboardCheck className="h-4 w-4 text-primary" /> 자동차 정기검사</p>
              <div>
                <Label>검사 유효기간 만료일</Label>
                <Input type="date" value={form.inspection_due} onChange={e => set("inspection_due", e.target.value)} />
                <p className="text-[11px] text-muted-foreground mt-1 leading-snug">자동차등록증, 자동차365, 지난 검사 결과표에서 확인할 수 있어요. 만료일 90일 전부터 31일 뒤까지 받으면 돼요.</p>
              </div>
              <div>
                <Label>검사 주기</Label>
                <div className="flex gap-1.5 mt-1">
                  {CYCLE_CHOICES.map(c => {
                    const on = form.inspection_cycle_months === String(c.months);
                    return (
                      <button type="button" key={c.months} aria-pressed={on} className={chipClass(on)}
                        onClick={() => set("inspection_cycle_months", on ? "" : String(c.months))}>{c.label}</button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{cycleHint ?? "검사받은 뒤 새 만료일을 추천할 때 써요. 모르면 비워 두세요."}</p>
              </div>
              <div>
                <Label>알림 받을 사람</Label>
                <StaffPicker pushHint multiple value={form.inspection_notify} onChange={v => set("inspection_notify", v)} placeholder="직원 고르기" />
                <p className="text-[11px] text-muted-foreground mt-1 leading-snug">만료 30일 전·7일 전·만료일·검사 기간 끝나기 1주 전, 그 뒤엔 검사받을 때까지 매주 아침에 휴대폰 알림이 가요. 관리자는 늘 받아요.</p>
              </div>
            </div>

            <div className="col-span-2"><Label>비고</Label><Textarea value={form.notes} onChange={e => set("notes", e.target.value)} rows={2} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>취소</Button>
            <Button onClick={() => saveMutation.mutate()} disabled={!form.name.trim() || saveMutation.isPending}>
              {saveMutation.isPending ? "저장 중..." : editTarget ? "수정" : "등록"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 정비 기록 추가 */}
      {maintVehicle && (
        <MaintenanceDialog
          open={maintOpen}
          onClose={() => setMaintOpen(false)}
          vehicle={maintVehicle}
          presetType={maintPreset}
          onSuccess={() => { qc.invalidateQueries({ queryKey: MAINTENANCE_KEY }); qc.invalidateQueries({ queryKey: VEHICLES_KEY }); qc.invalidateQueries({ queryKey: ["due"] }); }}
        />
      )}

      {/* 삭제 확인 */}
      <AlertDialog open={!!deleteTarget} onOpenChange={v => { if (!v) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>차량을 삭제하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>{deleteTarget?.name} 차량 및 정비 이력이 모두 삭제됩니다.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">삭제</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function MaintenanceRow({ m }: { m: Maintenance }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const isInspection = m.maintenance_type === INSPECTION_TYPE;
  const deleteMut = useMutation({
    mutationFn: async () => {
      const { error } = await (supabase as any).from("assets_vehicle_maintenance").delete().eq("id", m.id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: MAINTENANCE_KEY });
      qc.invalidateQueries({ queryKey: VEHICLES_KEY });
      toast({ title: "삭제되었습니다." });
      setConfirmOpen(false);
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });
  return (
    <div className="flex items-start gap-2 group">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap">
          <span className="text-xs font-bold">{m.maintenance_type}</span>
          <span className="text-[11px] text-muted-foreground">{formatDate(m.date)}</span>
          {m.mileage && <span className="text-[11px] text-muted-foreground">{m.mileage.toLocaleString()}km</span>}
          {m.cost && <span className="text-[11px] font-semibold">{formatPrice(m.cost)}</span>}
        </div>
        {isInspection && m.next_inspection_due && (
          <p className="text-[11px] text-sky-700 dark:text-sky-300 mt-0.5">다음 만료일 {m.next_inspection_due}{m.prev_inspection_due ? ` (전 만료일 ${m.prev_inspection_due})` : ""}</p>
        )}
        {m.notes && <p className="text-[11px] text-muted-foreground mt-0.5">{m.notes}</p>}
      </div>
      <button onClick={() => setConfirmOpen(true)} aria-label="정비 기록 삭제"
        className="p-1 rounded hover:bg-red-500/10 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100">
        <Trash2 className="h-3 w-3 text-destructive" />
      </button>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{m.maintenance_type} 기록을 지울까요?</AlertDialogTitle>
            <AlertDialogDescription>
              {isInspection && m.next_inspection_due
                ? "정기검사 기록을 지우면 차량의 검사 만료일이 이 기록 전 날짜로 돌아가요."
                : "지운 기록은 되돌릴 수 없어요."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); deleteMut.mutate(); }} disabled={deleteMut.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">삭제</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function MaintenanceDialog({ open, onClose, vehicle, presetType, onSuccess }: {
  open: boolean; onClose: () => void; vehicle: Vehicle; presetType?: string; onSuccess: () => void;
}) {
  const { toast } = useToast();
  const emptyForm = (type?: string) => ({ maintenance_type: type || "엔진오일교환", date: localToday(), mileage: "", cost: "", notes: "", next_due: "" });
  const [form, setForm] = useState(() => emptyForm(presetType));
  const [nextTouched, setNextTouched] = useState(false);
  useEffect(() => {
    if (open) { setForm(emptyForm(presetType)); setNextTouched(false); }
  }, [open, presetType, vehicle.id]);
  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));

  const isInspection = form.maintenance_type === INSPECTION_TYPE;
  const prevDue = vehicle.inspection_due;
  const base = form.date ? nextDueBase(prevDue, form.date) : "";
  const inWindow = !!form.date && inInspectionWindow(prevDue, form.date);
  // 검사 주기를 모르는 차는 추측하지 않고 1년·2년 중에 고르게 한다 (승용차와 화물차가 다르다)
  const suggested = isInspection && form.date && vehicle.inspection_cycle_months ? suggestNextDue(prevDue, form.date, vehicle.inspection_cycle_months) : "";
  const nextDue = nextTouched ? form.next_due : suggested;
  const nextProblem = !isInspection ? null
    : !nextDue ? "다음 검사는 1년 뒤인지 2년 뒤인지 골라 주세요"
    : nextDue <= form.date ? "새 만료일은 검사일보다 뒤여야 해요" : null;
  const keepsOld = isInspection && !!nextDue && !!prevDue && nextDue <= prevDue;
  const explain = !form.date ? "" : inWindow
    ? `검사 기간(${addDays(prevDue!, -WINDOW_BEFORE)} ~ ${addDays(prevDue!, WINDOW_AFTER)}) 안에 받아서 전 만료일 ${prevDue}부터 늘어나요.`
    : prevDue
      ? `검사 기간(${addDays(prevDue, -WINDOW_BEFORE)} ~ ${addDays(prevDue, WINDOW_AFTER)}) 밖이라 검사일부터 세요.`
      : "차량에 만료일이 없어 검사일부터 셌어요.";

  const mutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await (supabase as any).from("assets_vehicle_maintenance").insert({
        vehicle_id: vehicle.id, maintenance_type: form.maintenance_type,
        date: form.date, mileage: form.mileage ? parseInt(form.mileage) : null,
        cost: form.cost ? parseInt(form.cost) : null, notes: form.notes || null,
        next_inspection_due: isInspection ? nextDue : null,
      }).select("id").single();
      if (error) throw error;
      // 고른 주기를 차에 적어 두면 다음 번에는 새 만료일이 저절로 채워진다
      const cycle = CYCLE_CHOICES.find(c => base && addMonths(base, c.months) === nextDue);
      if (isInspection && !vehicle.inspection_cycle_months && cycle)
        await (supabase as any).from("assets_vehicles").update({ inspection_cycle_months: cycle.months }).eq("id", vehicle.id);
      return data.id as string;
    },
    onSuccess: (id) => {
      onSuccess();
      if (isInspection) sonner.success(`${vehicleLabel(vehicle)} 검사 받음`, {
        description: keepsOld ? undefined : `다음 만료일 ${nextDue} · 알림도 이 날짜로 맞춰져요`,
        duration: 10_000,
        action: { label: "되돌리기", onClick: async () => {
          const { error } = await (supabase as any).from("assets_vehicle_maintenance").delete().eq("id", id);
          if (error) { sonner.error("되돌리지 못했어요", { description: error.message }); return; }
          onSuccess(); sonner.success("검사 받기 전으로 되돌렸어요");
        } },
      });
      else toast({ title: "정비 기록이 추가되었습니다." });
      onClose();
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="sm:max-w-sm max-h-[90vh] overflow-y-auto" onOpenAutoFocus={e => e.preventDefault()}>
        <DialogHeader><DialogTitle>{vehicleLabel(vehicle)} · {presetType === INSPECTION_TYPE ? "정기검사 받음" : "정비 기록 추가"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>정비 유형</Label>
            <Select value={form.maintenance_type} onValueChange={v => set("maintenance_type", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{MAINT_TYPES.map(t => <SelectItem key={t} value={t}>{t === INSPECTION_TYPE ? "정기검사 (자동차 검사소)" : t}</SelectItem>)}</SelectContent>
            </Select>
            {isInspection && <p className="text-[11px] text-muted-foreground mt-1 leading-snug">검사소에서 자동차 정기검사를 받았을 때 골라요. 저장하면 차량의 다음 만료일이 바뀌고 알림도 새 날짜로 맞춰져요.</p>}
          </div>
          <div><Label>{isInspection ? "검사 받은 날 *" : "날짜 *"}</Label><Input type="date" value={form.date} onChange={e => set("date", e.target.value)} /></div>
          {isInspection && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2">
              <div>
                <Label>검사 뒤 새 만료일 *</Label>
                <Input type="date" value={nextDue} onChange={e => { setNextTouched(true); set("next_due", e.target.value); }} />
              </div>
              <div className="flex gap-1.5 flex-wrap">
                {CYCLE_CHOICES.map(c => {
                  const d = base ? addMonths(base, c.months) : "";
                  return (
                    <button type="button" key={c.months} disabled={!d} aria-pressed={!!d && nextDue === d} className={chipClass(!!d && nextDue === d)}
                      onClick={() => { setNextTouched(true); set("next_due", d); }}>
                      {c.label} 뒤 {d && <span className="font-normal opacity-80">({d})</span>}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground leading-snug">{explain} 검사 결과표나 자동차등록증에 적힌 날짜가 다르면 그 날짜로 고쳐 주세요.</p>
              {nextProblem && <p className="text-xs font-semibold text-destructive">{nextProblem}</p>}
              {!nextProblem && keepsOld && <p className="text-xs text-amber-700 dark:text-amber-300">차량에 적힌 만료일({prevDue})보다 앞이라 차량 만료일은 그대로예요. 차량 만료일이 틀렸다면 차량 수정에서 고쳐 주세요.</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div><Label>주행거리 (km)</Label><Input type="number" value={form.mileage} onChange={e => set("mileage", e.target.value)} /></div>
            <div><Label>비용 (원)</Label><Input type="number" value={form.cost} onChange={e => set("cost", e.target.value)} /></div>
          </div>
          <div><Label>비고</Label><Input value={form.notes} onChange={e => set("notes", e.target.value)} placeholder={isInspection ? "검사소, 지적 사항 등" : undefined} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={!form.date || !!nextProblem || mutation.isPending}>
            {mutation.isPending ? "저장 중..." : isInspection ? "검사 받음으로 저장" : "추가"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ══════════════════════════════════════════════════════════════
// ── 토지 및 부동산 탭
// ══════════════════════════════════════════════════════════════

function PropertiesTab() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Property | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Property | null>(null);

  const emptyForm = () => ({
    name: "", property_type: "토지", address: "", area: "", area_unit: "평",
    purchase_date: "", purchase_price: "", latitude: "", longitude: "", notes: "",
  });
  const [form, setForm] = useState(emptyForm());
  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["assets_properties"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("assets_properties").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data as Property[];
    },
  });

  const openAdd = () => { setEditTarget(null); setForm(emptyForm()); setFormOpen(true); };
  const openEdit = (item: Property) => {
    setEditTarget(item);
    setForm({
      name: item.name, property_type: item.property_type, address: item.address || "",
      area: item.area ? String(item.area) : "", area_unit: item.area_unit,
      purchase_date: item.purchase_date || "", purchase_price: item.purchase_price ? String(item.purchase_price) : "",
      latitude: item.latitude ? String(item.latitude) : "", longitude: item.longitude ? String(item.longitude) : "",
      notes: item.notes || "",
    });
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name, property_type: form.property_type, address: form.address || null,
        area: form.area ? parseFloat(form.area) : null, area_unit: form.area_unit,
        purchase_date: form.purchase_date || null,
        purchase_price: form.purchase_price ? parseInt(form.purchase_price) : null,
        latitude: form.latitude ? parseFloat(form.latitude) : null,
        longitude: form.longitude ? parseFloat(form.longitude) : null,
        notes: form.notes || null,
      };
      if (editTarget) {
        const { error } = await (supabase as any).from("assets_properties").update(payload).eq("id", editTarget.id);
        if (error) throw error;
      } else {
        const { error } = await (supabase as any).from("assets_properties").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["assets_properties"] }); toast({ title: editTarget ? "수정 완료" : "등록 완료" }); setFormOpen(false); },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).from("assets_properties").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["assets_properties"] }); toast({ title: "삭제되었습니다." }); setDeleteTarget(null); },
    onError: (e: any) => toast({ title: "삭제 실패", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <p className="text-sm text-muted-foreground font-medium">{isLoading ? "..." : `전체 ${items.length}건`}</p>
        <Button className="h-11 rounded-xl px-5" onClick={openAdd}><Plus className="h-4 w-4" /> 부동산 등록</Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{[1,2].map(i => <Skeleton key={i} className="h-52 rounded-2xl" />)}</div>
      ) : items.length === 0 ? (
        <div className="py-16 text-center text-muted-foreground text-sm">등록된 토지/부동산이 없습니다</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {items.map(item => (
            <div key={item.id} className="bg-card rounded-2xl border border-border/50 shadow-sm hover:shadow-md transition-shadow p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 flex items-center justify-center shrink-0">
                    <MapPin className="h-4.5 w-4.5 text-emerald-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-base leading-tight truncate">{item.name}</p>
                    <Badge text={item.property_type} style={PROPERTY_TYPE_STYLE[item.property_type] || "bg-gray-100 dark:bg-gray-500/15 text-gray-600 dark:text-gray-400"} />
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => openEdit(item)} className="p-1.5 rounded-lg hover:bg-muted/60 transition-colors">
                    <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                  <button onClick={() => setDeleteTarget(item)} className="p-1.5 rounded-lg hover:bg-red-50 transition-colors">
                    <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {item.address && (
                  <div className="flex items-start gap-1.5 text-sm">
                    <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
                    <span className="text-foreground leading-snug">{item.address}</span>
                  </div>
                )}
                {item.area && (
                  <div className="flex items-center gap-1.5 text-sm">
                    <PackageOpen className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="font-semibold">{item.area.toLocaleString()} {item.area_unit}</span>
                  </div>
                )}
                {item.purchase_price && (
                  <div className="flex items-center gap-1.5 text-sm font-bold">
                    <Banknote className="h-3.5 w-3.5 text-muted-foreground" />
                    {formatPrice(item.purchase_price)}
                    {item.purchase_date && <span className="text-xs font-normal text-muted-foreground">({formatDate(item.purchase_date)} 취득)</span>}
                  </div>
                )}
                {item.notes && <p className="text-xs text-muted-foreground">{item.notes}</p>}
              </div>

              {/* 지도 버튼 */}
              {(item.address || item.latitude) && (
                <div className="flex gap-2 pt-1 border-t border-border/40">
                  <button
                    onClick={() => openKakaoMap(item.address, item.latitude, item.longitude)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-yellow-400 hover:bg-yellow-500 transition-colors text-xs font-bold text-yellow-900"
                  >
                    <Map className="h-3.5 w-3.5" /> 카카오맵
                  </button>
                  <button
                    onClick={() => openGoogleMap(item.address, item.latitude, item.longitude)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-600 transition-colors text-xs font-bold text-white"
                  >
                    <Map className="h-3.5 w-3.5" /> 구글맵
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 등록/수정 다이얼로그 */}
      <Dialog open={formOpen} onOpenChange={v => !v && setFormOpen(false)}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editTarget ? "부동산 수정" : "부동산 등록"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><Label>이름 *</Label><Input value={form.name} onChange={e => set("name", e.target.value)} placeholder="예: 장흥 본사 창고 부지" /></div>
            <div className="col-span-2">
              <Label>유형</Label>
              <Select value={form.property_type} onValueChange={v => set("property_type", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{PROPERTY_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="col-span-2"><Label>주소</Label><Input value={form.address} onChange={e => set("address", e.target.value)} placeholder="전라남도 장흥군 ..." /></div>
            <div>
              <Label>면적</Label>
              <Input type="number" value={form.area} onChange={e => set("area", e.target.value)} placeholder="100" />
            </div>
            <div>
              <Label>단위</Label>
              <Select value={form.area_unit} onValueChange={v => set("area_unit", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="평">평</SelectItem>
                  <SelectItem value="㎡">㎡</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div><Label>취득일</Label><Input type="date" value={form.purchase_date} onChange={e => set("purchase_date", e.target.value)} /></div>
            <div><Label>매입가 (원)</Label><Input type="number" value={form.purchase_price} onChange={e => set("purchase_price", e.target.value)} /></div>

            {/* 좌표 입력 */}
            <div className="col-span-2">
              <Label className="flex items-center gap-1.5">
                <Map className="h-3.5 w-3.5 text-muted-foreground" />
                GPS 좌표 (선택)
              </Label>
              <p className="text-[11px] text-muted-foreground mb-1.5">
                카카오맵/구글맵에서 우클릭 → 좌표 복사 후 입력
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={form.latitude}
                  onChange={e => set("latitude", e.target.value)}
                  placeholder="위도 (예: 34.684)"
                  className="font-mono text-sm"
                />
                <Input
                  value={form.longitude}
                  onChange={e => set("longitude", e.target.value)}
                  placeholder="경도 (예: 126.906)"
                  className="font-mono text-sm"
                />
              </div>
              {form.latitude && form.longitude && (
                <div className="flex gap-2 mt-2">
                  <a href={`https://map.kakao.com/link/map/${form.latitude},${form.longitude}`} target="_blank" rel="noopener noreferrer"
                    className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-yellow-400 text-yellow-900 text-xs font-bold hover:bg-yellow-500 transition-colors">
                    <Map className="h-3 w-3" /> 카카오맵 미리보기
                  </a>
                  <a href={`https://www.google.com/maps?q=${form.latitude},${form.longitude}`} target="_blank" rel="noopener noreferrer"
                    className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-blue-500 text-white text-xs font-bold hover:bg-blue-600 transition-colors">
                    <Map className="h-3 w-3" /> 구글맵 미리보기
                  </a>
                </div>
              )}
            </div>

            <div className="col-span-2"><Label>비고</Label><Textarea value={form.notes} onChange={e => set("notes", e.target.value)} rows={2} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>취소</Button>
            <Button onClick={() => saveMutation.mutate()} disabled={!form.name.trim() || saveMutation.isPending}>
              {saveMutation.isPending ? "저장 중..." : editTarget ? "수정" : "등록"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 삭제 확인 */}
      <AlertDialog open={!!deleteTarget} onOpenChange={v => { if (!v) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>부동산을 삭제하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>{deleteTarget?.name} 정보가 영구 삭제됩니다.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">삭제</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// ── 메인 페이지
// ══════════════════════════════════════════════════════════════

export default function AssetsPage() {
  const { hasPermission } = useUserRole();
  const [params, setParams] = useSearchParams();
  const tab = validTab(ASSET_SECTIONS, params.get("tab"));
  const changeTab = (v: string) => setParams(p => { const n = new URLSearchParams(p); n.set("tab", v); return n; }, { replace: true });
  return (
    <div className="space-y-4">
      <PageHeader title="자산관리" sub="회사 전자장비, 차량과 정기검사, 토지·부동산을 적어 둬요" />
      <SectionNav label="자산관리 화면" groups={ASSET_SECTIONS} value={tab} onChange={changeTab} />
      {tab === "vehicles" ? <VehiclesTab /> : tab === "properties" ? <PropertiesTab /> : <EquipmentTab />}
      {hasPermission("view_accounting") && <Link to="/accounting?tab=assets" className="flex min-h-12 items-center text-sm text-primary underline-offset-2 hover:underline">감가상각은 세무·마감 「장부 자산」에서 해요</Link>}
    </div>
  );
}
