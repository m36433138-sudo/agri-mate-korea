import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { isOtherMachine } from "@/lib/otherMachine";
import { cn } from "@/lib/utils";

export function StatusBadge({ status }: { status: string }) {
  if (status === "재고중") return <Badge variant="stock">재고중</Badge>;
  if (status === "판매완료") return <Badge variant="sold">판매완료</Badge>;
  return <Badge variant="secondary">{status}</Badge>;
}

/** 타사기계(다른 곳에서 산 손님 기계): 우리가 판 기계가 아니라는 걸 꽉 찬 색으로 */
export function OtherMachineBadge({ className }: { className?: string }) {
  return (
    <Badge variant="otherMachine" className={cn("gap-1 whitespace-nowrap", className)} title="우리가 판매하지 않은 기계예요 (다른 곳에서 산 손님 기계)">
      <AlertTriangle className="h-3 w-3" />타사기계
    </Badge>
  );
}

export function TypeBadge({ type }: { type: string }) {
  if (type === "새기계") return <Badge variant="newMachine">새기계</Badge>;
  if (type === "중고기계") return <Badge variant="usedMachine">중고기계</Badge>;
  if (isOtherMachine(type)) return <OtherMachineBadge />;
  return <Badge variant="secondary">{type}</Badge>;
}

/** 기계를 고른 자리 아래에 붙이는 안내: 접수·수리 때 타사기계임을 바로 알아보게 */
export function OtherMachineNote({ className }: { className?: string }) {
  return (
    <p className={cn("mt-2 flex items-start gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm font-medium text-rose-800 dark:text-rose-200", className)}>
      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
      <span><b className="font-bold">타사기계</b> — 다른 곳에서 산 손님 기계예요. 우리가 판매한 기계가 아니에요.</span>
    </p>
  );
}

/** 구분 + 상태. 타사기계는 고객에게 연결돼 있어도 「판매완료」를 띄우지 않고 「타사기계」 하나만 보인다 */
export function MachineBadges({ type, status }: { type: string; status: string }) {
  if (isOtherMachine(type)) return <OtherMachineBadge />;
  return <><TypeBadge type={type} /><StatusBadge status={status} /></>;
}
