import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { SignaturePad } from "@/components/forms/SignaturePad";
import { wonText, type PayoutRow, type Signature } from "@/lib/payoutSheet";
import { cn } from "@/lib/utils";
import { hm } from "./OvertimeParts";

const Line = ({ label, value, was, strong }: { label: string; value: string; was?: string; strong?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3 py-1.5">
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd className={cn("text-right tabular-nums", strong ? "text-lg font-bold" : "text-sm font-medium")}>
      {was && was !== value && <span className="mr-1.5 text-xs font-normal text-muted-foreground line-through">{was}</span>}{value}
    </dd>
  </div>
);

/** 금액을 보고 서명한다: 「이 금액을 확인했어요」라는 뜻이고 지급 표시는 켜지 않는다 */
export function SignDialog({ row, before, saving, onClose, onSign }: {
  row: PayoutRow; /** 금액이 바뀌기 전에 한 서명 */ before: Signature | null; saving: boolean; onClose: () => void; onSign: (dataUrl: string) => void;
}) {
  const [ink, setInk] = useState<string | null>(null);
  const h = (v: number | null) => (v == null ? "-" : hm(Math.round(Number(v) * 60)));
  const w = (v: number | null | undefined) => (before ? wonText(v == null ? null : Number(v)) : undefined);
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !saving) onClose(); }}>
      <DialogContent hideClose className={`sm:max-w-lg max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="금액 확인 서명" onClose={onClose} onSave={() => ink && onSign(ink)} saving={saving} saveDisabled={!ink} saveLabel="서명" blockedReasons={["아래 흰 칸에 이름을 적어 주세요"]} />
        <div className={`flex-1 space-y-4 overflow-y-auto pb-3 ${formDialogBodyClass}`}>
        <DialogDescription className="text-sm">
          <b className="font-semibold text-foreground">{row.name}</b> · <span className="tabular-nums">{row.periodStart || "-"} ~ {row.periodEnd || "-"}</span>
        </DialogDescription>
        <dl className="divide-y rounded-2xl border bg-card px-4 py-1.5">
          <Line label="연장 시간" value={h(row.hours)} was={before ? h(before.hours) : undefined} />
          <Line label="추가수당" value={wonText(row.amount)} was={w(before?.overtime_amount)} />
          <Line label="보너스" value={wonText(row.bonus)} was={w(before?.bonus_amount)} />
          <Line label="총 금액" value={wonText(row.total)} was={w(before?.total_amount)} strong />
        </dl>
        <SignaturePad onChange={setInk} disabled={saving} />
        <p className="text-[13px] leading-relaxed text-muted-foreground">서명은 「이 시간과 금액을 확인했어요」라는 뜻이에요. 돈을 받았다는 표시는 관리자가 지급한 뒤 따로 해요. 금액이 이상하면 서명하지 말고 관리자에게 말해 주세요.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
