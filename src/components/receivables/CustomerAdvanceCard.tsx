import { useState } from "react";
import { HandCoins, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AdvanceDialog, type AdvanceMode } from "@/components/receivables/AdvanceDialog";
import { AdvanceItem } from "@/components/receivables/AdvanceItem";
import { leftOf, useAdvances, type Advance } from "@/components/receivables/advanceData";
import { cn } from "@/lib/utils";

/** 고객 상세 「맡아 둔 계약금」: 미수금(거래 원장)과 따로 둔 돈. 기록이 없으면 한 줄만 */
export function CustomerAdvanceCard({ customer, canManage }: { customer: { id: string; name: string }; canManage: boolean }) {
  const { data: rows, error } = useAdvances(customer.id);
  const [open, setOpen] = useState<{ mode: AdvanceMode; advances: Advance[] } | null>(null);
  const [all, setAll] = useState(false);
  if (error || !rows || (!rows.length && !canManage)) return null;
  const left = leftOf(rows), live = rows.filter((a) => Number(a.left) > 0);
  const shown = all ? rows : live;
  return (
    <Card className="mb-6">
      <CardHeader className={cn("flex flex-row flex-wrap items-center justify-between gap-3 space-y-0", shown.length ? "pb-3" : "py-4")}>
        <CardTitle className="min-w-0 text-base font-semibold flex flex-wrap items-center gap-x-2">
          <HandCoins className="h-4 w-4 shrink-0 text-muted-foreground" /> 맡아 둔 계약금
          {left > 0 ? <span className="tabular-nums text-violet-700 dark:text-violet-300">{left.toLocaleString("ko-KR")}원</span> : <span className="text-xs font-normal text-muted-foreground">없음</span>}
        </CardTitle>
        {canManage && <Button size="sm" variant="outline" className="gap-1" onClick={() => setOpen({ mode: "add", advances: [] })}><Plus className="h-4 w-4" />계약금 받기</Button>}
      </CardHeader>
      {(shown.length > 0 || rows.length > live.length) && (
        <CardContent className={cn("space-y-2", !shown.length && "pt-0")}>
          {left > 0 && <p className="text-xs text-muted-foreground">아직 미수금에서 빼지 않은 돈이에요. 「계약금 쓰기」를 누르면 미수금이 줄어요.</p>}
          {shown.length > 0 && <ul className="space-y-2">{shown.map((a) => <AdvanceItem key={a.id} a={a} canManage={canManage} onUse={() => setOpen({ mode: "use", advances: [a] })} onRefund={() => setOpen({ mode: "refund", advances: [a] })} />)}</ul>}
          {rows.length > live.length && <button type="button" className="min-h-9 text-sm text-primary" onClick={() => setAll((v) => !v)}>{all ? "다 쓴 계약금 접기" : `다 쓴 계약금 ${rows.length - live.length}건 보기`}</button>}
        </CardContent>
      )}
      {open && <AdvanceDialog mode={open.mode} customer={customer} advances={open.advances} onClose={() => setOpen(null)} />}
    </Card>
  );
}
