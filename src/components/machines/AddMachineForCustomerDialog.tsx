import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { customerMachineProblems, isYanmar, keyNumberForSave, machineTypeForMaker, serialForSave, validateMachineTypeClassification } from "@/lib/machineValidation";
import { classificationChoices, classificationLabel } from "@/lib/machineModels";
import { todayKst } from "@/lib/kstDate";
import { machineKindFor } from "@/lib/machineKind";
import { MachineModelField } from "./MachineModelField";

/** 입고일은 오늘로 두고 시작한다 (손님이 산 날을 알면 고친다) */
const blank = () => ({
  manufacturer: "얀마", model_name: "", serial_number: "", machine_type: "새기계", classification: "농업용트랙터",
  entry_date: todayKst(), purchase_price: "", notes: "", key_number: "",
});
const MANUFACTURERS = ["얀마", "구보다", "LS", "TYM", "대동", "존디어", "펜트", "도이치바", "기타"];

/**
 * 고객에게 기계 한 대를 등록한다 (고객 상세 「기계 추가」, 수리 이력 추가에서 이 고객 기계가 없을 때).
 * 등록한 기계는 onCreated로 넘겨 바로 고를 수 있게 한다.
 */
export function AddMachineForCustomerDialog({ open, onOpenChange, customerId, initialModel, onCreated }: {
  open: boolean; onOpenChange: (v: boolean) => void; customerId: string;
  /** 검색칸에 적던 모델명으로 미리 채운다 */ initialModel?: string;
  onCreated?: (m: { id: string; model_name: string; serial_number: string; machine_type: string | null }) => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState(blank);

  useEffect(() => {
    if (open && initialModel) setForm((f) => (f.model_name ? f : { ...f, model_name: initialModel.trim().toUpperCase() }));
  }, [open, initialModel]);

  const problems = customerMachineProblems(form);
  const yanmar = isYanmar(form.manufacturer);

  const mutation = useMutation({
    mutationFn: async () => {
      const check = validateMachineTypeClassification(form);
      if (check.ok === false) throw new Error(check.message);
      const serial = serialForSave(form.serial_number, form.manufacturer);
      if (!serial) throw new Error("얀마 기계는 제조번호를 적어 주세요");
      const { data, error } = await supabase.from("machines").insert({
        model_name: form.model_name, serial_number: serial,
        machine_type: form.machine_type, manufacturer: form.manufacturer, classification: form.classification,
        entry_date: form.entry_date, purchase_price: form.purchase_price ? parseInt(form.purchase_price) : null,
        notes: form.notes || null, customer_id: customerId, status: "판매완료",
        key_number: keyNumberForSave(form.key_number),
        kind: machineKindFor(form.classification, form.model_name),
      }).select("id, model_name, serial_number, machine_type").single();
      if (error) throw error;
      return data;
    },
    onSuccess: (m) => {
      qc.invalidateQueries({ queryKey: ["customer-machines", customerId] });
      qc.invalidateQueries({ queryKey: ["machines"] });
      qc.invalidateQueries({ queryKey: ["other-machines"] });
      toast({ title: "기계가 등록되었습니다." });
      onOpenChange(false);
      if (m) onCreated?.(m);
      setForm(blank());
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>기계 추가 (고객 연결)</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>모델명 *</Label>
            <MachineModelField value={form.model_name} onChange={v => setForm(f => ({ ...f, model_name: v }))}
              onPick={m => setForm(f => ({ ...f, model_name: m.model, classification: m.classification, ...(m.manufacturer && MANUFACTURERS.includes(m.manufacturer) ? { manufacturer: m.manufacturer, machine_type: machineTypeForMaker(m.manufacturer, f.machine_type) } : {}) }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>제조사</Label>
              <Select value={form.manufacturer} onValueChange={v => setForm(f => ({ ...f, manufacturer: v, machine_type: machineTypeForMaker(v, f.machine_type) }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{MANUFACTURERS.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>기종 *</Label>
              <Select value={form.classification} onValueChange={classification => setForm(f => ({ ...f, classification }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{classificationChoices(form.classification).map(c => <SelectItem key={c} value={c}>{classificationLabel(c)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div><Label>제조번호 {yanmar ? "*" : <span className="text-xs font-normal text-muted-foreground">(다른 회사 기계·중고는 모르면 비워 두세요)</span>}</Label><Input value={form.serial_number} onChange={e => setForm(f => ({ ...f, serial_number: e.target.value }))} placeholder={yanmar ? "예: YT5101-001" : "모르면 비워 두면 「미확인-…」으로 들어가요"} /></div>
          <div><Label>키 번호 <span className="text-xs font-normal text-muted-foreground">(열쇠·키 봉투에 적힌 번호, 선택)</span></Label><Input value={form.key_number} onChange={e => setForm(f => ({ ...f, key_number: e.target.value }))} placeholder="예: A5127" autoCapitalize="characters" /></div>
          <div>
            <Label>구분</Label>
            <Select value={form.machine_type} onValueChange={v => setForm(f => ({ ...f, machine_type: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="새기계">새기계</SelectItem>
                <SelectItem value="중고기계">중고기계</SelectItem>
                <SelectItem value="타사기계">타사기계</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div><Label>입고일 *</Label><Input type="date" value={form.entry_date} onChange={e => setForm(f => ({ ...f, entry_date: e.target.value }))} /></div>
          <div><Label>매입가 (원) <span className="text-xs font-normal text-muted-foreground">(우리가 산 기계가 아니면 비워 두세요)</span></Label><Input type="number" value={form.purchase_price} onChange={e => setForm(f => ({ ...f, purchase_price: e.target.value }))} /></div>
          <div><Label>특이사항</Label><Input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} /></div>
        </div>
        {problems.length > 0 && <p className="text-xs text-muted-foreground">아직: {problems.join(" · ")}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={problems.length > 0 || mutation.isPending}>
            {mutation.isPending ? "등록 중..." : "등록"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
