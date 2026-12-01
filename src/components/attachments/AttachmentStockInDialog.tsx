import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { serialForSave } from "@/lib/machineValidation";
import { kstToday } from "@/components/receivables/receivableData";
import { db, invalidateAttachmentUnits, type CatalogItem } from "./attachmentData";

const digits = (s: string) => s.replace(/[^\d]/g, "");
const won = (s: string) => (digits(s) ? Number(digits(s)).toLocaleString("ko-KR") : "");

/**
 * 작업기 입고: 들어온 대수만큼 기계관리에 「재고중」으로 한 대씩 넣는다 (모델·제조사·작업기 연결은 이 작업기에서).
 * 팔 때는 그 기계의 「판매 처리」로 고객·판매가·판매일을 적는다.
 */
export default function AttachmentStockInDialog({ item, open, onOpenChange }: { item: CatalogItem; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(kstToday());
  const [count, setCount] = useState(1);
  const [price, setPrice] = useState("");
  const [serials, setSerials] = useState<string[]>([""]);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    setDate(kstToday()); setCount(1); setPrice(""); setSerials([""]); setNotes("");
  }, [open]);
  useEffect(() => { setSerials((s) => Array.from({ length: count }, (_, i) => s[i] ?? "")); }, [count]);

  const save = useMutation({
    mutationFn: async () => {
      const typed = serials.map((s) => s.trim()).filter(Boolean);
      if (new Set(typed).size !== typed.length) throw new Error("같은 제조번호를 두 번 적었어요");
      const rows = serials.map((s) => {
        const serial = serialForSave(s, item.brand);
        if (!serial) throw new Error("얀마 작업기는 제조번호를 적어야 해요");
        return {
          model_name: (item.model || item.name).trim(),
          serial_number: serial,
          manufacturer: item.brand,
          classification: "기타",
          machine_type: "새기계",
          status: "재고중",
          entry_date: date,
          purchase_price: digits(price) ? Number(digits(price)) : null,
          notes: [`작업기 입고 · ${item.brand} ${item.name}`, notes.trim()].filter(Boolean).join("\n"),
          catalog_id: item.id,
        };
      });
      const { error } = await db.from("machines").insert(rows);
      if (error) throw new Error(/duplicate|unique/i.test(error.message) ? "이미 등록된 제조번호가 있어요" : error.message);
      return rows.length;
    },
    onSuccess: (n) => {
      toast.success(`${item.name} ${n}대를 재고로 넣었어요`);
      invalidateAttachmentUnits(qc);
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className={`sm:max-w-md max-h-[90vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="작업기 입고" onClose={() => onOpenChange(false)} onSave={() => save.mutate()} saving={save.isPending}
          saveDisabled={!date || count < 1} saveLabel="입고" />
        <div className={`flex-1 space-y-4 overflow-y-auto pb-2 ${formDialogBodyClass}`}>
          <DialogDescription className="text-sm">
            <span className="font-semibold text-foreground">{item.brand} {item.name}</span>{item.model && !item.name.includes(item.model) ? ` · ${item.model}` : ""}
            <span className="block text-xs mt-0.5">기계관리에 「재고중」으로 한 대씩 들어가요. 팔 때는 그 기계의 「판매 처리」를 눌러요.</span>
          </DialogDescription>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>입고일</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div>
              <Label>대수</Label>
              <div className="flex items-center gap-1">
                <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => setCount((c) => Math.max(1, c - 1))}>−</Button>
                <Input inputMode="numeric" className="text-center tabular-nums" value={count} onChange={(e) => setCount(Math.min(20, Math.max(1, Number(digits(e.target.value)) || 1)))} />
                <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => setCount((c) => Math.min(20, c + 1))}>+</Button>
              </div>
            </div>
          </div>
          <div>
            <Label>매입가 (한 대, 원)</Label>
            <Input inputMode="numeric" className="tabular-nums" value={won(price)} onChange={(e) => setPrice(digits(e.target.value))} placeholder="예: 2,300,000" />
          </div>
          <div className="space-y-1.5">
            <Label>제조번호 <span className="font-normal text-xs text-muted-foreground">(모르면 비워 두세요{item.brand === "얀마" ? ", 얀마는 꼭 적어요" : ""})</span></Label>
            {serials.map((s, i) => (
              <Input key={i} value={s} onChange={(e) => setSerials((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))}
                placeholder={count > 1 ? `${i + 1}번째 제조번호` : "제조번호"} />
            ))}
          </div>
          <div><Label>메모</Label><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="매입처, 계산서 번호 등" /></div>
          {digits(price) && count > 1 && (
            <p className="text-sm text-muted-foreground">매입 합계 <span className="font-semibold text-foreground tabular-nums">{(Number(digits(price)) * count).toLocaleString("ko-KR")}원</span></p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
