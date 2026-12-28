import { showAfterSave } from "@/lib/guideBus";
import { isOtherMachine } from "@/lib/otherMachine";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { isYanmar, keyNumberForSave, machineFormReady, serialForSave, validateMachineTypeClassification } from "@/lib/machineValidation";
import { planterAttachment } from "@/lib/attachments";
import { classificationChoices, classificationLabel } from "@/lib/machineModels";
import { cleanPrefill, type MachinePrefill } from "@/lib/machinePlate";
import { MachineModelField } from "./MachineModelField";
import { uploadMachinePhotos } from "./machinePhotoUpload";

const MANUFACTURERS = ["얀마", "구보다", "LS", "TYM", "대동", "존디어", "펜트", "도이치바", "기타"];
const blankForm = () => ({ model_name: "", serial_number: "", machine_type: "새기계", classification: "농업용트랙터", manufacturer: "얀마", entry_date: "", purchase_price: "", notes: "", key_number: "" });

/**
 * 기계 등록 (기계관리 「기계 등록」, 홈 「사진으로 등록」 → 명판 사진).
 * prefill이 있으면 열 때 그 값으로 채우고, photos는 등록한 뒤 그 기계 사진으로 올린다.
 */
export default function AddMachineDialog({ open, onOpenChange, prefill, photos, onCreated }: {
  open: boolean; onOpenChange: (v: boolean) => void;
  prefill?: MachinePrefill | null; photos?: File[]; onCreated?: (machineId: string) => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState(blankForm);
  // 사진으로 읽은 값은 열 때 한 번 채운다 (입고일은 오늘, 직원이 고칠 수 있다)
  useEffect(() => {
    if (open && prefill) setForm({ ...blankForm(), entry_date: new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10), ...cleanPrefill(prefill, MANUFACTURERS) });
  }, [open, prefill]);

  const mutation = useMutation({
    mutationFn: async () => {
      const check = validateMachineTypeClassification({ machine_type: form.machine_type, classification: form.classification });
      if (check.ok === false) throw new Error(check.message);
      const price = form.purchase_price ? parseInt(form.purchase_price) : null;
      const serial = serialForSave(form.serial_number, form.manufacturer);
      if (!serial) throw new Error("얀마 기계는 제조번호를 적어 주세요");
      const { data, error } = await supabase.from("machines").insert({
        model_name: form.model_name, serial_number: serial,
        machine_type: form.machine_type, classification: form.classification, manufacturer: form.manufacturer,
        entry_date: form.entry_date,
        purchase_price: price, notes: form.notes || null,
        key_number: keyNumberForSave(form.key_number),
      } as any).select("id").single();
      if (error) throw error;
      const id = (data as { id: string }).id;
      // 찍어 둔 명판 사진은 이 기계 사진으로 (실패해도 기계는 이미 등록됨)
      let photoError: string | null = null;
      if (photos?.length) {
        try { await uploadMachinePhotos(id, photos); } catch (e) { photoError = (e as Error).message; }
      }
      return { id, photoError };
    },
    onSuccess: ({ id, photoError }) => {
      qc.invalidateQueries({ queryKey: ["machines"] });
      qc.invalidateQueries({ queryKey: ["other-machines"] });
      // 손님의 타사기계는 재고로 들어온 게 아니라 결과 창 없이 짧게
      if (isOtherMachine(form.machine_type) || !showAfterSave({ kind: "machine_in", id, from: "new" })) toast({ title: "기계가 성공적으로 등록되었습니다.", description: photos?.length && !photoError ? `사진 ${photos.length}장도 기계 사진에 넣었어요.` : undefined });
      if (photoError) toast({ title: "사진은 못 올렸어요", description: `기계 상세 「기계 사진」에서 다시 올려 주세요. (${photoError})`, variant: "destructive" });
      onOpenChange(false);
      setForm(blankForm());
      onCreated?.(id);
    },
    onError: (e: any) => toast({ title: "오류 발생", description: e.message, variant: "destructive" }),
  });

  const valid = machineFormReady(form);
  const yanmar = isYanmar(form.manufacturer);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>기계 등록</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div><Label>모델명 *</Label>
            <MachineModelField value={form.model_name} onChange={v => setForm(f => ({...f, model_name: v}))}
              onPick={m => setForm(f => ({ ...f, model_name: m.model, classification: m.classification, manufacturer: m.manufacturer && MANUFACTURERS.includes(m.manufacturer) ? m.manufacturer : f.manufacturer }))} />
            <AttachmentHint model={form.model_name} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>제조사 *</Label>
              <Select value={form.manufacturer} onValueChange={v => setForm(f => ({...f, manufacturer: v}))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{MANUFACTURERS.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>기종 *</Label>
              <Select value={form.classification} onValueChange={v => setForm(f => ({...f, classification: v}))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{classificationChoices(form.classification).map(c => <SelectItem key={c} value={c}>{classificationLabel(c)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div><Label>제조번호 {yanmar ? "*" : <span className="text-xs font-normal text-muted-foreground">(다른 회사 기계는 모르면 비워 두세요)</span>}</Label><Input value={form.serial_number} onChange={e => setForm(f => ({...f, serial_number: e.target.value}))} placeholder={yanmar ? "예: YT5101-2023001" : "모르면 비워 두면 「미확인-…」으로 들어가요"} /></div>
          <div><Label>키 번호 <span className="text-xs font-normal text-muted-foreground">(열쇠·키 봉투에 적힌 번호, 선택)</span></Label><Input value={form.key_number} onChange={e => setForm(f => ({...f, key_number: e.target.value}))} placeholder="예: A5127" autoCapitalize="characters" /></div>
          <div>
            <Label>구분 * <span className="text-xs text-muted-foreground">(새기계/중고기계)</span></Label>
            <Select value={form.machine_type} onValueChange={v => setForm(f => ({...f, machine_type: v}))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="새기계">새기계</SelectItem><SelectItem value="중고기계">중고기계</SelectItem><SelectItem value="타사기계">타사기계</SelectItem></SelectContent>
            </Select>
          </div>
          <div><Label>입고일 *</Label><Input type="date" value={form.entry_date} onChange={e => setForm(f => ({...f, entry_date: e.target.value}))} /></div>
          <div><Label>매입가 (원) {!yanmar && "*"}</Label><Input type="number" value={form.purchase_price} onChange={e => setForm(f => ({...f, purchase_price: e.target.value}))} placeholder={yanmar ? "선택 사항" : "예: 15000000"} /></div>
          <div><Label>특이사항</Label><Input value={form.notes} onChange={e => setForm(f => ({...f, notes: e.target.value}))} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={!valid || mutation.isPending}>{mutation.isPending ? "등록 중..." : "등록"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AttachmentHint({ model }: { model: string }) {
  const att = planterAttachment(model);
  if (!att) return null;
  return (
    <p className="mt-1 rounded-xl bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300">
      {att.name}는 작업기예요. 기계로 등록하지 말고 고객의 {att.rows}조 이앙기({att.hosts.join("·")}) 상세 → 「작업기 추가」에서 등록해 주세요.
    </p>
  );
}
