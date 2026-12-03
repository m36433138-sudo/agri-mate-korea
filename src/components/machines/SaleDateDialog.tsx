import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { invalidateReceivables, kstToday, useLedgerSwitchDate } from "@/components/receivables/receivableData";
import { invalidateUsed } from "@/components/used/usedData";

export type SaleDateTarget = { historyId: string; date: string; label: string; price?: number | null; suggest?: string | null };

/**
 * 판매일 고치기: 판매 기록(과 그 판매 때 받은 보상 중고)의 날짜를 옮긴다.
 * 장부 전환일 전 날짜로 옮기면 그 판매는 고객 거래 원장에서 빠진다 (그때 거래는 천년경영 원장이 장부).
 * 천년경영에 이미 적힌 판매를 앱에서 오늘 날짜로 또 처리했을 때 쓰는 길.
 */
export function SaleDateDialog({ target, onOpenChange }: { target: SaleDateTarget | null; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const { data: switchDate } = useLedgerSwitchDate();
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const today = kstToday();
  useEffect(() => { if (target) setDate(target.suggest ?? target.date); }, [target]);

  const from = target?.date ?? "";
  const was = !!switchDate && from >= switchDate;
  const will = !!switchDate && !!date && date >= switchDate;
  const effect = !switchDate || !date || date === from ? null
    : was && !will ? `장부 전환일(${switchDate}) 전이라 이 판매는 고객 거래 원장에서 빠져요. 그때 거래는 천년경영 원장이 장부예요.`
    : !was && will ? `장부 전환일(${switchDate}) 뒤라 이 판매가 고객 거래 원장에 새로 적혀요 (잔액에 더해져요).`
    : was && will ? "거래 원장 줄도 그 날짜로 옮겨져요."
    : "둘 다 장부 전환일 전이라 거래 원장은 그대로예요.";
  const problem = !date ? "날짜를 넣어 주세요" : date > today ? "오늘 뒤 날짜는 안 돼요" : null;

  const save = async () => {
    if (!target || problem) return;
    setSaving(true);
    const { data, error } = await supabase.rpc("set_machine_sale_date" as never, { p_history: target.historyId, p_date: date } as never);
    setSaving(false);
    if (error) { toast.error("판매일을 고치지 못했어요", { description: error.message }); return; }
    const r = (data ?? {}) as { changed?: boolean; trade_ins?: number; before_switch?: boolean };
    for (const k of ["machine", "machines", "machine-sales-history", "sale-costs", "sale-profits", "customer-machine-history"]) qc.invalidateQueries({ queryKey: [k] });
    invalidateReceivables(qc);
    invalidateUsed(qc);
    toast.success(r.changed === false ? "판매일이 그대로예요" : `판매일을 ${date}로 고쳤어요`, {
      description: [r.before_switch ? "고객 거래 원장에서는 빠졌어요 (천년경영 기록이 장부)." : "", r.trade_ins ? `보상 중고 ${r.trade_ins}대도 같은 날로 옮겼어요.` : ""].filter(Boolean).join(" ") || undefined,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={!!target} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>판매일 고치기</DialogTitle>
          <DialogDescription>{target?.label}{target?.price ? ` · ${Math.round(target.price).toLocaleString("ko-KR")}원` : ""} · 지금 판매일 {from}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>새 판매일</Label>
            <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="w-44" />
            {target?.suggest && date !== target.suggest && (
              <button type="button" onClick={() => setDate(target.suggest!)} className="h-8 px-3 rounded-full border text-xs text-primary border-primary/40">천년경영 날짜 {target.suggest}로</button>
            )}
          </div>
          {effect && <p className="rounded-xl bg-muted/60 p-3 text-sm">{effect}</p>}
          <p className="text-[11px] text-muted-foreground">그 판매 때 받은 보상 중고가 있으면 같이 옮겨요. 판매 실적·판매 손익도 새 날짜로 잡혀요.</p>
          {problem && date && <p className="text-xs text-destructive">{problem}</p>}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>취소</Button>
          <Button onClick={save} disabled={saving || !!problem || date === from}>{saving ? "고치는 중…" : "판매일 고치기"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
