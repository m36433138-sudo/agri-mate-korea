import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, MapPinned, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { addressFromPostcode, formatBusinessNumber, formatResident, splitAddress, composeAddress, type PostcodeResult } from "@/lib/address";
import { asTaxType, TAX_TYPE_HINT, TAX_TYPE_LABEL, TAX_TYPES, type TaxType } from "@/lib/taxType";
import { cn } from "@/lib/utils";

/** 고객 등록·수정 칸 값 (주소는 우편번호·기본 주소·상세주소로 나눠 적는다) */
export type CustomerFormValue = {
  name: string; phone: string; phone2: string; zip: string; base: string; detail: string;
  email: string; business_number: string; resident: string; notes: string;
  /** 부가세 구분 (과세 · 영세율 · 면세) */
  tax_type: TaxType;
};

export const emptyCustomerForm = (): CustomerFormValue => ({ name: "", phone: "", phone2: "", zip: "", base: "", detail: "", email: "", business_number: "", resident: "", notes: "", tax_type: "과세" });

export function customerFormFrom(c: { name: string; phone: string | null; phone2?: string | null; zip_code?: string | null; address: string | null; address_detail?: string | null; email?: string | null; business_number?: string | null; notes: string | null; tax_type?: string | null }): CustomerFormValue {
  const { base, detail } = splitAddress(c.address, c.address_detail);
  return { name: c.name, phone: c.phone ?? "", phone2: c.phone2 ?? "", zip: c.zip_code ?? "", base, detail, email: c.email ?? "", business_number: c.business_number ?? "", resident: "", notes: c.notes ?? "", tax_type: asTaxType(c.tax_type) };
}

/** customers 표에 넣을 값 (주민번호는 따로 set_customer_resident) */
export function customerRowFrom(v: CustomerFormValue) {
  const t = (s: string) => (s.trim() ? s.trim() : null);
  return {
    name: v.name.trim(), phone: v.phone.trim(), phone2: t(v.phone2), zip_code: t(v.zip),
    address: t(composeAddress(v.base, v.detail)), address_detail: t(v.detail), email: t(v.email),
    business_number: t(v.business_number), notes: t(v.notes), tax_type: v.tax_type,
  };
}

/** 주민등록번호를 보고 넣을 수 있는 사람인지 (관리자 또는 「주민등록번호 보기·입력」 권한) */
export function useResidentAccess() {
  const { data = false } = useQuery({
    queryKey: ["can-see-resident"],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("can_see_resident_numbers");
      return !error && !!data;
    },
  });
  return data;
}

/** 주민번호를 고쳤으면 저장 (빈칸으로 두면 그대로, 「지우기」는 따로) */
export async function saveResident(customerId: string, resident: string) {
  if (!resident.trim()) return;
  const { error } = await db.rpc("set_customer_resident", { p_customer: customerId, p_value: resident });
  if (error) throw new Error(error.message);
}

const POSTCODE_SRC = "https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
type DaumPostcode = new (o: { oncomplete: (d: PostcodeResult) => void; width: string; height: string }) => { embed: (el: HTMLElement) => void };
let postcodeLoading: Promise<void> | null = null;
function loadPostcode(): Promise<void> {
  const w = window as unknown as { daum?: { Postcode?: DaumPostcode } };
  if (w.daum?.Postcode) return Promise.resolve();
  postcodeLoading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = POSTCODE_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { postcodeLoading = null; reject(new Error("우편번호 검색을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.")); };
    document.head.appendChild(s);
  });
  return postcodeLoading;
}

/** 우편번호 검색 창 (다음 우편번호 서비스를 창 안에 띄운다) */
export function AddressSearchDialog({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (v: boolean) => void; onPick: (r: { zip: string; base: string }) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // 부모가 다시 그려져도 검색 창을 다시 띄우지 않게 콜백은 ref로
  const cb = useRef({ onPick, onOpenChange });
  cb.current = { onPick, onOpenChange };
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError(null); setLoading(true);
    // 창이 그려진 뒤에 넣는다
    const t = window.setTimeout(() => {
      loadPostcode().then(() => {
        if (!alive || !box.current) return;
        const P = (window as unknown as { daum: { Postcode: DaumPostcode } }).daum.Postcode;
        box.current.innerHTML = "";
        new P({ width: "100%", height: "100%", oncomplete: (d) => { cb.current.onPick(addressFromPostcode(d)); cb.current.onOpenChange(false); } }).embed(box.current);
        setLoading(false);
      }).catch((e: Error) => { if (alive) { setError(e.message); setLoading(false); } });
    }, 50);
    return () => { alive = false; window.clearTimeout(t); };
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg p-4 gap-3">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2"><MapPinned className="h-5 w-5 text-primary" />주소 찾기</DialogTitle>
          <DialogDescription>도로명·지번·건물명으로 찾아 고르면 우편번호와 주소가 들어가요. 리·번지(예: 부산면 기동리 123)로도 찾을 수 있어요.</DialogDescription>
        </DialogHeader>
        {error ? <p className="text-sm text-destructive">{error}</p> : (
          <div className="relative h-[60vh] min-h-[420px] rounded-xl border overflow-hidden">
            {loading && <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground gap-2"><Loader2 className="h-4 w-4 animate-spin" />불러오는 중…</div>}
            <div ref={box} className="h-full w-full" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * 고객 등록·수정 칸: 이름·연락처·다른 연락처, 우편번호 검색으로 주소, 상세주소, 이메일, 사업자등록번호,
 * 주민등록번호(권한 있는 사람만, 암호화해 따로 보관), 부가세 구분(과세·영세율·면세), 비고.
 */
export function CustomerInfoFields({ value, onChange, canResident, residentMasked }: {
  value: CustomerFormValue; onChange: (v: CustomerFormValue) => void; canResident: boolean;
  /** 이미 저장된 주민번호 (가린 것) */
  residentMasked?: string | null;
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const set = (patch: Partial<CustomerFormValue>) => onChange({ ...value, ...patch });
  const detailRef = useRef<HTMLInputElement>(null);
  const pick = (r: { zip: string; base: string }) => { onChange({ ...value, zip: r.zip, base: r.base }); window.setTimeout(() => detailRef.current?.focus(), 200); };

  return (
    <div className="space-y-3 min-w-0">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><Label>고객명 *</Label><Input value={value.name} onChange={(e) => set({ name: e.target.value })} /></div>
        <div><Label>연락처 *</Label><Input inputMode="tel" value={value.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="010-0000-0000" /></div>
        <div><Label>다른 연락처</Label><Input inputMode="tel" value={value.phone2} onChange={(e) => set({ phone2: e.target.value })} placeholder="집 전화, 가족 연락처" /></div>
      </div>

      <div className="space-y-1.5">
        <Label>주소</Label>
        <div className="flex gap-2">
          <Input value={value.zip} onChange={(e) => set({ zip: e.target.value.replace(/\D/g, "").slice(0, 5) })} placeholder="우편번호" className="w-28 tabular-nums" inputMode="numeric" />
          <Button type="button" variant="outline" className="gap-1.5" onClick={() => setSearchOpen(true)}><Search className="h-4 w-4" />주소 검색</Button>
        </div>
        <Input value={value.base} onChange={(e) => set({ base: e.target.value })} placeholder="주소 검색으로 고르면 들어가요 (직접 적어도 돼요)" />
        <Input ref={detailRef} value={value.detail} onChange={(e) => set({ detail: e.target.value })} placeholder="상세주소 (동·호수, 마을 이름 등)" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><Label>이메일</Label><Input type="email" value={value.email} onChange={(e) => set({ email: e.target.value })} placeholder="선택" /></div>
        <div><Label>사업자등록번호</Label><Input inputMode="numeric" value={value.business_number} onChange={(e) => set({ business_number: formatBusinessNumber(e.target.value) })} placeholder="000-00-00000" /></div>
      </div>

      {canResident && (
        <div className="space-y-1">
          <Label>주민등록번호 <span className="font-normal text-xs text-muted-foreground">(암호화해 따로 보관, 볼 때마다 기록)</span></Label>
          <Input inputMode="numeric" autoComplete="off" value={value.resident} onChange={(e) => set({ resident: formatResident(e.target.value) })}
            placeholder={residentMasked ? `저장됨 ${residentMasked} — 바꿀 때만 적어요` : "000000-0000000"} className="tabular-nums" />
        </div>
      )}

      <div className="space-y-1.5">
        <Label>부가세</Label>
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="부가세 구분">
          {TAX_TYPES.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={value.tax_type === t} onClick={() => set({ tax_type: t })}
              className={cn("rounded-xl border px-2 py-2 text-left", value.tax_type === t ? "border-primary bg-primary/10" : "text-muted-foreground")}>
              <span className={cn("block text-sm", value.tax_type === t && "font-semibold text-primary")}>{TAX_TYPE_LABEL[t]}</span>
              <span className="block text-[11px] leading-tight text-muted-foreground">{TAX_TYPE_HINT[t]}</span>
            </button>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">농업인 영세율 대상(천년경영에서 부가세 0으로 받던 고객)이면 영세율. 금액은 같고 명세서·원장의 공급가·부가세만 달라져요.</p>
      </div>

      <div><Label>비고</Label><Input value={value.notes} onChange={(e) => set({ notes: e.target.value })} /></div>
      <AddressSearchDialog open={searchOpen} onOpenChange={setSearchOpen} onPick={pick} />
    </div>
  );
}
