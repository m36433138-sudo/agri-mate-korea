import { MapPin } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import PartsStockList, { type ListedPart } from "./PartsStockList";

/** 고른 부품을 한 화면에서: 두 창고 위치, 재고, 설계 변경 번호. 그대로 인쇄한다 */
export default function PartsAtOnceDialog({ open, onOpenChange, parts, title }: { open: boolean; onOpenChange: (o: boolean) => void; parts: ListedPart[]; title: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto overflow-x-hidden px-4 sm:px-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6 text-left"><MapPin className="h-4 w-4 shrink-0 text-primary" /> {title} {parts.length}가지 한번에 보기</DialogTitle>
          <DialogDescription className="text-left text-xs">설계 변경으로 번호가 바뀐 부품도 같이 보여 줘요. 맞는 부품인지는 도면에서 확인하세요.</DialogDescription>
        </DialogHeader>
        {open && <PartsStockList parts={parts} showCost={false} printTitle={title} />}
      </DialogContent>
    </Dialog>
  );
}
