import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, Eye, EyeOff, IdCard, Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { db } from "@/components/partReceipts/receiptData";

export type ResidentInfo = { has: boolean; masked: string | null; can: boolean };

/** 주민번호가 있는지(직원 모두), 가린 번호(권한자만) */
export function useResidentInfo(customerId: string | undefined) {
  return useQuery<ResidentInfo | null>({
    queryKey: ["customer-resident", customerId],
    enabled: !!customerId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("customer_resident_info", { p_customer: customerId });
      if (error) return null;
      return data as ResidentInfo | null;
    },
  });
}

/**
 * 고객 상세의 추가 정보: 다른 연락처·이메일·사업자등록번호·주민등록번호.
 * 주민번호는 가린 채로 보이고, 권한 있는 사람이 「보기」를 누를 때만 다 보인다(본 기록이 남는다, 20초 뒤 다시 가림).
 */
export function CustomerExtraInfo({ customer, resident }: {
  customer: { id: string; phone2?: string | null; email?: string | null; business_number?: string | null };
  resident: ResidentInfo | null | undefined;
}) {
  const [full, setFull] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reveal = async () => {
    if (full) { setFull(null); return; }
    setBusy(true);
    const { data, error } = await db.rpc("get_customer_resident", { p_customer: customer.id });
    setBusy(false);
    if (error) return toast.error(error.message);
    setFull((data as string | null) ?? null);
    window.setTimeout(() => setFull(null), 20_000);
  };

  const items: { icon: typeof Phone; label: string; value: React.ReactNode; href?: string }[] = [];
  if (customer.phone2) items.push({ icon: Phone, label: "다른 연락처", value: customer.phone2, href: `tel:${customer.phone2}` });
  if (customer.email) items.push({ icon: Mail, label: "이메일", value: customer.email, href: `mailto:${customer.email}` });
  if (customer.business_number) items.push({ icon: Building2, label: "사업자등록번호", value: customer.business_number });
  if (resident?.has) {
    items.push({
      icon: IdCard, label: "주민등록번호",
      value: resident.can ? (
        <span className="flex items-center gap-1.5">
          <span className="tabular-nums">{full ?? resident.masked}</span>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 gap-1 text-xs" onClick={reveal} disabled={busy}>
            {full ? <><EyeOff className="h-3.5 w-3.5" />가리기</> : <><Eye className="h-3.5 w-3.5" />보기</>}
          </Button>
        </span>
      ) : <span className="text-muted-foreground text-sm">등록됨 (권한 있는 사람만 봐요)</span>,
    });
  }
  if (!items.length) return null;

  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 mt-2">
      {items.map(({ icon: Icon, label, value, href }) => {
        const body = (
          <>
            <Icon className="h-4 w-4 text-primary shrink-0" />
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">{label}</span>
              <span className="block font-semibold truncate">{value}</span>
            </span>
          </>
        );
        return href
          ? <a key={label} href={href} className="flex items-center gap-3 rounded-2xl bg-muted/60 px-4 py-3 min-w-0 hover:bg-muted transition-colors">{body}</a>
          : <div key={label} className="flex items-center gap-3 rounded-2xl bg-muted/60 px-4 py-3 min-w-0">{body}</div>;
      })}
    </div>
  );
}
