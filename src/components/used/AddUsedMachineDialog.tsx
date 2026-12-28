import { useEffect, useRef, useState } from "react";
import { callRpc } from "@/lib/callRpc";
import { saveErrorText, useSaveKey } from "@/lib/saveKey";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MachineModelField } from "@/components/machines/MachineModelField";
import { classificationChoices, classificationForTyped, classificationLabel } from "@/lib/machineModels";
import { isYanmar, machineFormReady, serialForSave, validateMachineTypeClassification } from "@/lib/machineValidation";
import { StorageLocationChips } from "@/components/machines/StorageLocation";
import { storageLocationForSave } from "@/lib/storageLocation";
import { invalidateUsed, kstToday } from "./usedData";
import { cleanPrefill, type MachinePrefill } from "@/lib/machinePlate";
import { uploadMachinePhotos } from "@/components/machines/machinePhotoUpload";

const MANUFACTURERS = ["얀마", "구보다", "LS", "TYM", "대동", "국제", "존디어", "기타"];
const blank = () => ({ manufacturer: "얀마", model_name: "", serial_number: "", classification: "농업용트랙터", entry_date: kstToday(), purchase_price: "", notes: "", prev_owner_name: "", prev_owner_phone: "", storage_location: "" });

/**
 * 중고 입고: 사 온 중고기계를 기계관리 재고(중고기계·재고중)로 등록한다 → 매물 「판매 준비」가 저절로 생기고 바로 연다.
 * 손님 기계를 받아 오는 경우는 기계 상세의 「중고 인수」를 쓴다 (수리 이력이 이어진다).
 */
export default function AddUsedMachineDialog({ open, onOpenChange, onCreated, prefill, photos }: {
  open: boolean; onOpenChange: (v: boolean) => void; onCreated: (machineId: string) => void;
  /** 홈 「사진으로 등록」에서 명판 사진으로 읽은 값 */ prefill?: MachinePrefill | null;
  /** 등록한 뒤 이 기계 사진으로 올릴 사진 (명판 등) */ photos?: File[];
}) {
  const qc = useQueryClient();
  const [f, setF] = useState(blank);
  const [saving, setSaving] = useState(false);
  const saveKey = useSaveKey(open);
  /** 비운 제조번호에 붙인 「미확인-…」: 다시 눌러도 같은 저장이 되게 기억한다 */
  const blankSerial = useRef<string | null>(null);
  useEffect(() => {
    blankSerial.current = null;
    if (open) setF({ ...blank(), ...cleanPrefill(prefill, MANUFACTURERS) });
  }, [open, prefill]);
  const ready = machineFormReady(f, true);
  const yanmar = isYanmar(f.manufacturer);

  const save = async () => {
    const check = validateMachineTypeClassification({ machine_type: "중고기계", classification: f.classification });
    if (check.ok === false) { toast.error(check.message); return; }
    const serial = serialForSave(f.serial_number, f.manufacturer);
    if (!serial) { toast.error("얀마 기계는 제조번호를 적어 주세요"); return; }
    setSaving(true);
    // 기계와 전 주인을 한 거래로 (0156). 매물은 기계를 넣을 때 DB가 만들어 둔다
    let data: { id: string };
    try {
      data = await callRpc<{ id: string }>("add_used_machine", { p: {
        client_key: saveKey.get(),
        machine: {
          model_name: f.model_name.trim().toUpperCase(), serial_number: isYanmar(f.manufacturer) || f.serial_number.trim() ? serial : (blankSerial.current ??= serial),
          manufacturer: f.manufacturer, classification: f.classification, entry_date: f.entry_date,
          purchase_price: Number(f.purchase_price) || 0, notes: f.notes.trim() || null, storage_location: storageLocationForSave(f.storage_location),
        },
        prev_owner_name: f.prev_owner_name.trim() || null, prev_owner_phone: f.prev_owner_phone.trim() || null,
      } });
    } catch (e) {
      const m = saveErrorText(e);
      toast.error(/duplicate|unique/i.test(m) ? "같은 제조번호 기계가 이미 있어요. 손님 기계를 받아 온 거면 그 기계 상세에서 「중고 인수」를 해 주세요." : m);
      return;
    } finally { setSaving(false); }
    let photoNote = "매물 정보와 사진을 넣어 주세요.";
    if (photos?.length) {
      try { await uploadMachinePhotos(data.id as string, photos); photoNote = `찍은 사진 ${photos.length}장은 기계 사진에 넣었어요. 매물 정보를 넣어 주세요.`; }
      catch (e) { toast.error(`사진은 못 올렸어요: ${(e as Error).message}`, { description: "매물 창 「사진 올리기」로 다시 올려 주세요." }); }
    }
    toast.success("중고 재고로 등록했어요", { description: photoNote });
    invalidateUsed(qc);
    onOpenChange(false);
    onCreated(data.id as string);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>중고 입고</DialogTitle>
          <DialogDescription className="text-xs">사 온 중고기계를 재고로 등록해요. 우리 손님 기계를 받아 온 경우는 그 기계 상세의 「중고 인수」를 쓰면 수리 이력이 이어져요.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div><Label>모델명 *</Label>
            <MachineModelField value={f.model_name} onChange={(v) => setF((x) => ({ ...x, model_name: v, classification: classificationForTyped(v) ?? x.classification }))}
              onPick={(m) => setF((x) => ({ ...x, model_name: m.model, classification: m.classification, manufacturer: m.manufacturer && MANUFACTURERS.includes(m.manufacturer) ? m.manufacturer : x.manufacturer }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>제조사</Label>
              <Select value={f.manufacturer} onValueChange={(v) => setF((x) => ({ ...x, manufacturer: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{MANUFACTURERS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>기종 *</Label>
              <Select value={f.classification} onValueChange={(v) => setF((x) => ({ ...x, classification: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{classificationChoices(f.classification).map((c) => <SelectItem key={c} value={c}>{classificationLabel(c)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div><Label>제조번호 {yanmar ? "*" : <span className="text-xs font-normal text-muted-foreground">(모르면 비워 두세요)</span>}</Label>
            <Input value={f.serial_number} onChange={(e) => setF((x) => ({ ...x, serial_number: e.target.value }))} placeholder={yanmar ? "예: TJB14821" : "비우면 「미확인-…」으로 들어가요"} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>입고일 *</Label><Input type="date" value={f.entry_date} onChange={(e) => setF((x) => ({ ...x, entry_date: e.target.value }))} /></div>
            <div><Label>매입가 (원) *</Label><Input inputMode="numeric" className="text-right tabular-nums" value={f.purchase_price ? Number(f.purchase_price).toLocaleString("ko-KR") : ""}
              onChange={(e) => setF((x) => ({ ...x, purchase_price: e.target.value.replace(/[^\d]/g, "") }))} placeholder="예: 15,000,000" /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>전 주인 (판 사람)</Label><Input value={f.prev_owner_name} onChange={(e) => setF((x) => ({ ...x, prev_owner_name: e.target.value }))} placeholder="면세유 카드 정리용" maxLength={40} /></div>
            <div><Label>전 주인 연락처</Label><Input inputMode="tel" value={f.prev_owner_phone} onChange={(e) => setF((x) => ({ ...x, prev_owner_phone: e.target.value }))} placeholder="010-" maxLength={30} /></div>
          </div>
          <div><Label>보관 위치 <span className="text-xs font-normal text-muted-foreground">(지금 어디 있는지)</span></Label>
            <StorageLocationChips value={f.storage_location} onChange={(v) => setF((x) => ({ ...x, storage_location: v }))} />
          </div>
          <div><Label>특이사항</Label><Input value={f.notes} onChange={(e) => setF((x) => ({ ...x, notes: e.target.value }))} placeholder="어디서 샀는지, 상태 등" /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={save} disabled={!ready || saving}>{saving ? "등록 중…" : "재고로 등록"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
