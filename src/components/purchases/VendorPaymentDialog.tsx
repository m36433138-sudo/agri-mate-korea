import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { supabase } from "@/integrations/supabase/client";
import { allocatePayments, isCredit, purchaseTitle, vendorBalance, type PurchaseRow, type VendorInfo, type VendorPaymentRow } from "@/lib/purchases";
import { cn } from "@/lib/utils";
import { PHOTO_BUCKET, db, invalidatePurchases, kstToday, uploadPurchasePhotos, won } from "./purchaseData";

const METHODS = ["계좌이체", "현금", "어음", "카드", "기타"];
const ACCOUNT_KEY = "purchases.lastBankAccount";
const readAccount = () => { try { return localStorage.getItem(ACCOUNT_KEY) ?? ""; } catch { return ""; } };
const digits = (s: string) => s.replace(/[^\d]/g, "");

/**
 * 출금 처리: 거래처에 보낸 돈을 적는다. 오래된 외상부터 갚은 것으로 보고, 어느 매입이 끝나는지 미리 보여 준다.
 */
export default function VendorPaymentDialog({ open, onOpenChange, vendors, purchases, payments, vendorId }: {
  open: boolean; onOpenChange: (v: boolean) => void;
  vendors: VendorInfo[]; purchases: PurchaseRow[]; payments: VendorPaymentRow[];
  /** 미지급 목록에서 누른 거래처 */ vendorId?: string | null;
}) {
  const qc = useQueryClient();
  const [vid, setVid] = useState<string>("");
  const [date, setDate] = useState(kstToday());
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState("계좌이체");
  const [account, setAccount] = useState("");
  const [notes, setNotes] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setVid(vendorId ?? ""); setDate(kstToday()); setAmount(0); setMethod("계좌이체"); setAccount(readAccount()); setNotes(""); setPhoto(null);
  }, [open, vendorId]);

  const owing = useMemo(() => vendors
    .map((v) => ({ v, b: vendorBalance(v, purchases, payments) }))
    .filter((x) => x.b.balance !== 0 || x.v.id === vendorId)
    .sort((a, b) => b.b.balance - a.b.balance), [vendors, purchases, payments, vendorId]);
  const vendor = vendors.find((v) => v.id === vid) ?? null;
  const bal = vendor ? vendorBalance(vendor, purchases, payments).balance : 0;
  useEffect(() => { if (vendor && !amount && bal > 0) setAmount(bal); }, [vid]); // eslint-disable-line react-hooks/exhaustive-deps

  // 이번 출금으로 어느 외상이 끝나는지 (오래된 것부터)
  const preview = useMemo(() => {
    if (!vendor || !amount) return [];
    const mine = purchases.filter((p) => p.vendor_id === vendor.id && isCredit(p.payment_method));
    const before = allocatePayments([vendor], mine, payments);
    const after = allocatePayments([vendor], mine, [...payments, { id: "new", vendor_id: vendor.id, paid_date: date, amount, method, notes: null }]);
    return mine
      .filter((p) => (before.get(p.id)?.remaining ?? 0) > 0)
      .sort((a, b) => a.purchase_date.localeCompare(b.purchase_date))
      .map((p) => ({ p, was: before.get(p.id)!.remaining, left: after.get(p.id)?.remaining ?? 0 }))
      .filter((x) => x.left < x.was);
  }, [vendor, amount, purchases, payments, date, method]);

  const save = async () => {
    if (!vendor) { toast.error("거래처를 골라 주세요"); return; }
    if (!(amount > 0)) { toast.error("금액을 적어 주세요"); return; }
    setSaving(true);
    let uploaded: string[] = [];
    try {
      if (photo) uploaded = await uploadPurchasePhotos([photo], `payments-${vendor.id}`);
      const { error } = await db.from("vendor_payments").insert({
        vendor_id: vendor.id, paid_date: date, amount, method, bank_account: account.trim() || null, notes: notes.trim() || null, photo_paths: uploaded,
      });
      if (error) throw new Error(error.message);
      try { if (account.trim()) localStorage.setItem(ACCOUNT_KEY, account.trim()); } catch { /* 기억 못 해도 된다 */ }
      toast.success(`${vendor.name}에 ${won(amount)} 출금을 기록했어요`, { description: `남은 미지급 ${won(bal - amount)}` });
      invalidatePurchases(qc);
      onOpenChange(false);
    } catch (e) {
      if (uploaded.length) await supabase.storage.from(PHOTO_BUCKET).remove(uploaded);
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className={`sm:max-w-lg max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="출금 처리" onClose={() => onOpenChange(false)} onSave={save} saving={saving} saveDisabled={!vendor || !(amount > 0)} saveLabel="출금" />
        <div className={`flex-1 overflow-y-auto space-y-4 pb-3 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs">거래처에 보낸 돈을 적으면 오래된 외상부터 갚은 것으로 계산해요. 지출 관리에는 매입할 때 이미 들어가 있어서 다시 넣지 않아요.</DialogDescription>
          <div>
            <Label>거래처</Label>
            <select className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm" value={vid} onChange={(e) => { setVid(e.target.value); setAmount(0); }} aria-label="거래처">
              <option value="">거래처 고르기</option>
              {owing.map(({ v, b }) => <option key={v.id} value={v.id}>{v.name} · 미지급 {won(b.balance)}</option>)}
              {vendors.filter((v) => !owing.some((o) => o.v.id === v.id)).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
            {vendor && <p className="text-sm mt-1">지금 미지급 <b className="tabular-nums">{won(bal)}</b></p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>출금일</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div>
              <Label>금액</Label>
              <Input inputMode="numeric" className="text-right tabular-nums text-lg font-semibold" value={amount ? amount.toLocaleString("ko-KR") : ""} placeholder="0"
                onChange={(e) => setAmount(Number(digits(e.target.value)) || 0)} />
            </div>
          </div>
          {vendor && bal > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant={amount === bal ? "default" : "outline"} className="h-8" onClick={() => setAmount(bal)}>미지급 전부 {won(bal)}</Button>
              {bal % 10000 > 0 && bal > 10000 && <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => setAmount(bal - (bal % 10000))}>만 원 아래 빼고</Button>}
            </div>
          )}
          <div>
            <Label>방법</Label>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {METHODS.map((m) => (
                <button key={m} type="button" onClick={() => setMethod(m)}
                  className={cn("rounded-full border px-3 py-1.5 text-sm", method === m ? "border-primary bg-primary/15 text-primary font-semibold" : "text-muted-foreground hover:bg-muted")}>{m}</button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>보낸 통장</Label><Input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="예: 농협 301-…" /></div>
            <div><Label>메모</Label><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="예: 11월분" /></div>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => fileRef.current?.click()}><Camera className="h-4 w-4" />이체 확인 사진</Button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { setPhoto(e.target.files?.[0] ?? null); e.target.value = ""; }} />
            {photo && <span className="text-xs text-muted-foreground truncate flex items-center gap-1">{photo.name}<button type="button" aria-label="사진 빼기" onClick={() => setPhoto(null)}><X className="h-3.5 w-3.5" /></button></span>}
          </div>
          {preview.length > 0 && (
            <div className="rounded-2xl border p-3 space-y-1.5">
              <p className="text-sm font-semibold">이 출금으로 갚는 외상</p>
              {preview.map(({ p, was, left }) => (
                <div key={p.id} className="flex items-center gap-2 text-sm">
                  <span className="tabular-nums text-xs text-muted-foreground w-20 shrink-0">{p.purchase_date}</span>
                  <span className="min-w-0 flex-1 truncate">{purchaseTitle(p.purchase_items ?? [], p.kind)}</span>
                  <span className="tabular-nums shrink-0">{won(was)}</span>
                  <span className={cn("text-xs font-semibold shrink-0", left === 0 ? "text-emerald-600" : "text-sky-600")}>{left === 0 ? "끝" : `${won(left)} 남음`}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
