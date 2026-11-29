import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/components/partReceipts/receiptData";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { StaffPicker } from "@/components/StaffPicker";
import { toast } from "@/hooks/use-toast";
import { useMe } from "@/hooks/useMyAttendance";
import { formatDate } from "@/lib/formatters";
import { compressErrorCodePhoto, errorCodeMatches, parseErrorCodes } from "@/lib/errorCodes";
import { partsText } from "@/lib/errorCodeRecords";
import type { CatalogEntry } from "@/lib/errorCodeCatalog";
import { ERROR_CODE_PHOTO_BUCKET } from "@/components/ErrorCodePhotos";
import { ArrowLeft, BookOpen, Camera, CheckCircle2, ClipboardList, History, Images, Loader2, PenLine, Search, Wrench, X } from "lucide-react";

const kst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

type RepairPick = {
  id: string; repair_date: string; technician: string | null; repair_content: string | null;
  machines: { id: string; model_name: string; serial_number: string; customers: { name: string } | null } | null;
};
type MachinePick = { id: string; model_name: string; serial_number: string; customers: { name: string } | null };

/**
 * 에러코드 기록: 「수리 이력에서 가져오기」(수리 내용·쓴 부품이 해결 방법으로 채워짐) 또는 「바로 기록하기」.
 * 핵심은 「어떻게 해결했는지」 — 원인, 해결 방법, 교체 부품을 남긴다.
 */
export default function ErrorCodeRecordDialog({ open, onOpenChange, initialCode, catalog = [] }: {
  open: boolean; onOpenChange: (v: boolean) => void; initialCode?: string; catalog?: CatalogEntry[];
}) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [mode, setMode] = useState<"choose" | "repair" | "form">("choose");
  const [repair, setRepair] = useState<RepairPick | null>(null);
  const [machine, setMachine] = useState<MachinePick | null>(null);
  const [f, setF] = useState({ codes: "", occurredOn: kst(), technician: "", modelName: "", symptom: "", cause: "", action: "", parts: "", notes: "", resolved: true });
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMode("choose"); setRepair(null); setMachine(null);
    setF({ codes: initialCode ?? "", occurredOn: kst(), technician: me?.name ?? "", modelName: "", symptom: "", cause: "", action: "", parts: "", notes: "", resolved: true });
    setPhotos((p) => { p.forEach((x) => URL.revokeObjectURL(x.url)); return []; });
  }, [open, initialCode, me?.name]);

  const codes = parseErrorCodes(f.codes);
  const manual = useMemo(() => (codes[0] ? catalog.find((c) => errorCodeMatches(c.code, codes[0])) : undefined), [codes, catalog]);

  // 수리 이력에서 고르면: 수리 내용 → 해결 방법, 쓴 부품 → 교체 부품
  const pickRepair = async (r: RepairPick) => {
    setRepair(r);
    const { data } = await db.from("repair_parts").select("quantity, parts(part_number, part_name)").eq("repair_id", r.id);
    setF((x) => ({
      ...x, occurredOn: r.repair_date, technician: r.technician ?? x.technician,
      action: x.action || (r.repair_content ?? ""), parts: x.parts || partsText(data ?? []),
    }));
    setMode("form");
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!codes.length) throw new Error("에러코드를 적어 주세요");
      if (!f.action.trim()) throw new Error("어떻게 해결했는지(해결 방법)를 적어 주세요");
      const uploaded: string[] = [];
      try {
        const blobs = await Promise.all(photos.map((p) => compressErrorCodePhoto(p.file)));
        const rows = [];
        for (const code of codes) {
          const id = crypto.randomUUID();
          const paths: string[] = [];
          for (const blob of blobs) {
            const path = `${repair?.id ?? "direct"}/${id}/${crypto.randomUUID()}.jpg`;
            const { error } = await supabase.storage.from(ERROR_CODE_PHOTO_BUCKET).upload(path, blob, { contentType: "image/jpeg" });
            if (error) throw error;
            uploaded.push(path); paths.push(path);
          }
          rows.push({
            id, error_code: code, repair_id: repair?.id ?? null,
            machine_id: repair ? null : machine?.id ?? null,
            model_name: repair || machine ? null : f.modelName.trim() || null,
            occurred_on: f.occurredOn || null, technician: f.technician.trim() || null,
            symptom: f.symptom.trim() || null, cause: f.cause.trim() || null, action_taken: f.action.trim(),
            parts_used: f.parts.trim() || null, notes: f.notes.trim() || null,
            is_resolved: f.resolved, resolved_at: f.resolved ? (f.occurredOn || kst()) : null, photo_paths: paths,
          });
        }
        const { error } = await db.from("repair_error_codes").insert(rows);
        if (error) throw error;
        return rows.length;
      } catch (e) {
        if (uploaded.length) await supabase.storage.from(ERROR_CODE_PHOTO_BUCKET).remove(uploaded);
        throw e;
      }
    },
    onSuccess: (n) => {
      qc.invalidateQueries({ queryKey: ["error-code-log"] });
      qc.invalidateQueries({ queryKey: ["repair-error-codes"] });
      toast({ title: `에러코드 ${n}개와 해결 방법을 기록했어요` });
      onOpenChange(false);
    },
    onError: (e: Error) => toast({ title: "저장하지 못했어요", description: e.message, variant: "destructive" }),
  });

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <Dialog open={open} onOpenChange={(v) => !save.isPending && onOpenChange(v)}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-2xl max-h-[92dvh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {mode !== "choose" && <Button variant="ghost" size="icon" className="h-8 w-8 -ml-1" onClick={() => setMode(mode === "form" && repair ? "repair" : "choose")} aria-label="뒤로"><ArrowLeft className="h-4 w-4" /></Button>}
            <Wrench className="h-5 w-5 text-primary" /> 에러코드 기록
          </DialogTitle>
          <DialogDescription>무슨 에러가 났고 어떻게 해결했는지 남겨 두면, 다음에 같은 코드가 뜰 때 바로 찾아봐요.</DialogDescription>
        </DialogHeader>

        {mode === "choose" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => setMode("repair")} className="rounded-3xl border p-5 text-left hover:border-primary hover:bg-primary/5 transition-colors space-y-2">
              <History className="h-7 w-7 text-primary" />
              <p className="font-bold text-lg">수리 이력에서 가져오기</p>
              <p className="text-sm text-muted-foreground">이미 등록한 수리를 고르면 기계·날짜·담당과 수리 내용·쓴 부품이 해결 방법으로 채워져요.</p>
            </button>
            <button type="button" onClick={() => setMode("form")} className="rounded-3xl border p-5 text-left hover:border-primary hover:bg-primary/5 transition-colors space-y-2">
              <PenLine className="h-7 w-7 text-primary" />
              <p className="font-bold text-lg">바로 기록하기</p>
              <p className="text-sm text-muted-foreground">수리 등록 없이 지금 에러코드와 어떻게 해결했는지(원인·조치·교체 부품)를 바로 적어요.</p>
            </button>
          </div>
        )}

        {mode === "repair" && <RepairPicker open={open && mode === "repair"} onPick={pickRepair} />}

        {mode === "form" && (
          <fieldset disabled={save.isPending} className="space-y-4 min-w-0">
            {repair ? (
              <div className="rounded-2xl bg-muted/50 px-4 py-3 text-sm">
                <p className="font-semibold flex items-center gap-1.5"><ClipboardList className="h-4 w-4 text-primary" /> 수리 이력에서 가져옴</p>
                <p>{repair.machines?.model_name} <span className="font-mono text-xs text-muted-foreground">{repair.machines?.serial_number}</span> · {repair.machines?.customers?.name ?? "고객 미지정"}</p>
                <p className="text-xs text-muted-foreground">{formatDate(repair.repair_date)} · {repair.technician ?? "담당 미지정"}</p>
              </div>
            ) : (
              <MachineField machine={machine} onMachine={setMachine} modelName={f.modelName} onModelName={(v) => setF({ ...f, modelName: v })} />
            )}

            <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
              <div className="space-y-1.5 min-w-0">
                <Label>에러코드 *</Label>
                <Input value={f.codes} onChange={set("codes")} className="font-mono" placeholder="예: 03 02000 03, C1-220 (여러 개는 쉼표)" />
                {codes.length > 0 && <div className="flex flex-wrap gap-1">{codes.map((c) => <Badge key={c} variant="secondary" className="font-mono">{c}</Badge>)}</div>}
              </div>
              <div className="space-y-1.5"><Label>발생일</Label><Input type="date" value={f.occurredOn} onChange={set("occurredOn")} /></div>
            </div>
            {manual && (manual.remedy || manual.cause) && (
              <p className="text-xs rounded-2xl bg-sky-500/10 text-sky-900 dark:text-sky-200 px-3 py-2 flex gap-1.5">
                <BookOpen className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span><b>매뉴얼</b> {manual.symptom ? `${manual.symptom} · ` : ""}{manual.cause ? `원인: ${manual.cause} · ` : ""}{manual.remedy ? `조치: ${manual.remedy}` : ""}</span>
              </p>
            )}
            <div className="space-y-1.5"><Label>증상</Label><Textarea rows={2} value={f.symptom} onChange={set("symptom")} placeholder="예: 작업 중 출력 떨어지고 경고등" /></div>
            <div className="space-y-1.5"><Label>원인</Label><Textarea rows={2} value={f.cause} onChange={set("cause")} placeholder="예: 연료 압력 센서 커넥터 부식" /></div>
            <div className="space-y-1.5 rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/5 p-3">
              <Label className="text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" /> 어떻게 해결했나요? *</Label>
              <Textarea rows={4} value={f.action} onChange={set("action")} placeholder="예: 커넥터 청소 후 접점 부활제, 센서 교체 → 학습값 초기화 → 시운전 30분 이상 없음" className="bg-background" />
            </div>
            <div className="space-y-1.5"><Label>교체 부품</Label><Input value={f.parts} onChange={set("parts")} placeholder="예: 1E8420-55430 연료 압력 센서 ×1" /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>담당</Label><StaffPicker value={f.technician} onChange={(v) => setF({ ...f, technician: v })} multiple placeholder="담당 기사" /></div>
              <div className="space-y-1.5"><Label>비고</Label><Input value={f.notes} onChange={set("notes")} placeholder="추가 참고" /></div>
            </div>
            <div className="space-y-2">
              <Label>사진 (에러 화면·고친 부분)</Label>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => cameraRef.current?.click()}><Camera className="mr-1 h-4 w-4" />촬영</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => galleryRef.current?.click()}><Images className="mr-1 h-4 w-4" />갤러리</Button>
              </div>
              <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); setPhotos((p) => [...p, ...fl.map((file) => ({ file, url: URL.createObjectURL(file) }))]); e.target.value = ""; }} />
              <input ref={galleryRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); setPhotos((p) => [...p, ...fl.map((file) => ({ file, url: URL.createObjectURL(file) }))]); e.target.value = ""; }} />
              {photos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {photos.map((p) => (
                    <div key={p.url} className="relative h-20 w-20">
                      <img src={p.url} alt="고른 사진" className="h-full w-full rounded-md object-cover border" />
                      <button type="button" className="absolute right-0.5 top-0.5 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center" aria-label="사진 빼기"
                        onClick={() => { URL.revokeObjectURL(p.url); setPhotos((x) => x.filter((y) => y.url !== p.url)); }}><X className="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer w-fit">
              <Checkbox checked={f.resolved} onCheckedChange={(v) => setF({ ...f, resolved: !!v })} /> 해결됨 (아직 지켜보는 중이면 빼 주세요)
            </label>
          </fieldset>
        )}

        {mode === "form" && (
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>취소</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || !codes.length || !f.action.trim()} className="gap-1.5">
              {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} {codes.length > 1 ? `${codes.length}개 기록` : "기록"}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RepairPicker({ open, onPick }: { open: boolean; onPick: (r: RepairPick) => void }) {
  const [q, setQ] = useState("");
  const { data = [], isLoading } = useQuery({
    queryKey: ["error-code-repair-picker"],
    enabled: open,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("repairs")
        .select("id, repair_date, technician, repair_content, machines(id, model_name, serial_number, customers(name))")
        .order("repair_date", { ascending: false }).limit(300);
      if (error) throw error;
      return (data ?? []) as RepairPick[];
    },
  });
  const list = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return (kw ? data.filter((r) => [r.machines?.customers?.name, r.machines?.model_name, r.machines?.serial_number, r.technician, r.repair_content, r.repair_date].filter(Boolean).join(" ").toLowerCase().includes(kw)) : data).slice(0, 50);
  }, [data, q]);
  return (
    <div className="space-y-2 min-w-0">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="고객 · 기계 · 제조번호 · 담당 · 수리 내용" className="pl-9" />
      </div>
      {isLoading ? <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        : list.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">찾는 수리가 없어요. 뒤로 가서 「바로 기록하기」를 써 주세요.</p>
        : (
          <div className="space-y-1.5">
            {list.map((r) => (
              <button key={r.id} type="button" onClick={() => onPick(r)} className="w-full text-left rounded-xl border bg-card hover:border-primary/60 px-3 py-2.5">
                <p className="text-sm font-medium truncate">{r.machines?.model_name ?? "기계 미지정"} <span className="font-mono text-xs text-muted-foreground">{r.machines?.serial_number}</span></p>
                <p className="text-xs text-muted-foreground truncate">{formatDate(r.repair_date)} · {r.machines?.customers?.name ?? "고객 미지정"} · {r.technician ?? "담당 미지정"}</p>
                {r.repair_content && <p className="text-xs text-muted-foreground line-clamp-1">{r.repair_content}</p>}
              </button>
            ))}
          </div>
        )}
    </div>
  );
}

/** 바로 기록: 등록된 기계를 찾아 고르거나, 기종만 적기 */
function MachineField({ machine, onMachine, modelName, onModelName }: {
  machine: MachinePick | null; onMachine: (m: MachinePick | null) => void; modelName: string; onModelName: (v: string) => void;
}) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { data = [], isFetching } = useQuery({
    queryKey: ["error-code-machine-search", debounced],
    enabled: debounced.length >= 2 && !machine,
    queryFn: async () => {
      const t = debounced.replace(/[,()%]/g, "");
      const { data } = await db.from("machines").select("id, model_name, serial_number, customers(name)")
        .or(`model_name.ilike.%${t}%,serial_number.ilike.%${t}%`).limit(8);
      return (data ?? []) as MachinePick[];
    },
  });
  if (machine) {
    return (
      <div className="flex items-center gap-2 rounded-2xl bg-muted/50 px-4 py-3 text-sm">
        <span className="flex-1 min-w-0"><b>{machine.model_name}</b> <span className="font-mono text-xs text-muted-foreground">{machine.serial_number}</span>{machine.customers?.name ? ` · ${machine.customers.name}` : ""}</span>
        <Button size="sm" variant="ghost" onClick={() => onMachine(null)}>바꾸기</Button>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <Label>기계 (선택)</Label>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input value={q} onChange={(e) => { setQ(e.target.value); onModelName(e.target.value); }} placeholder="모델명·제조번호로 찾기 (없으면 기종만 적어도 돼요)" className="pl-9" />
      </div>
      {debounced.length >= 2 && (data.length > 0 || isFetching) && (
        <div className="rounded-xl border divide-y max-h-52 overflow-y-auto">
          {data.map((m) => (
            <button key={m.id} type="button" onClick={() => { onMachine(m); onModelName(""); }} className="w-full text-left px-3 py-2 hover:bg-muted/60 text-sm">
              <b>{m.model_name}</b> <span className="font-mono text-xs text-muted-foreground">{m.serial_number}</span>{m.customers?.name ? ` · ${m.customers.name}` : ""}
            </button>
          ))}
        </div>
      )}
      {modelName && !data.length && !isFetching && debounced.length >= 2 && <p className="text-xs text-muted-foreground">등록된 기계가 없어 「{modelName}」 기종으로만 남겨요.</p>}
    </div>
  );
}
