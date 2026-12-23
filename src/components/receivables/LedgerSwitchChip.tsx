import { useState } from "react";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dayBefore, useLedgerSwitchDate } from "@/components/receivables/receivableData";
import { LedgerSwitchDialog, MjAheadNotice } from "@/components/receivables/LedgerSwitchDialog";

/**
 * 장부 전환일 안내: 이 날 전은 천년경영 잔액(고객마다 이월), 이 날부터는 CSGM 거래 원장이 장부.
 * 관리자는 날짜를 바꿀 수 있다 (바꾸면 원장 줄·잔액을 다시 만든다). 올린 천년경영이 전환일을 넘었으면 먼저 알려 준다.
 */
export function LedgerSwitchChip({ isAdmin }: { isAdmin: boolean }) {
  const { data: switchDate } = useLedgerSwitchDate();
  const [open, setOpen] = useState(false);
  if (!switchDate) return null;
  const [, m, d] = switchDate.split("-").map(Number);
  return (
    <div className="space-y-2">
      <MjAheadNotice isAdmin={isAdmin} />
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-muted/50 px-4 py-2.5 text-xs text-muted-foreground">
        <CalendarClock className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1">
          <b className="text-foreground">장부 전환일 {m}월 {d}일</b> · {dayBefore(switchDate).slice(5).replace("-", "/")}까지는 천년경영 잔액이 이월이고, 그날부터는 수리·부품 판매·기계 판매·거래 입력·입금이 저장되는 순간 고객 거래 원장에 적혀 여기 잔액이 돼요.
        </span>
        {isAdmin && <Button size="sm" variant="ghost" className="h-7" onClick={() => setOpen(true)}>바꾸기</Button>}
        {isAdmin && <LedgerSwitchDialog open={open} onOpenChange={setOpen} />}
      </div>
    </div>
  );
}
