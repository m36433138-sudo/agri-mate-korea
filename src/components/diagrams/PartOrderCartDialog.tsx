import { confirmAction } from "@/components/ui/confirmAction";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Download, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import PartOrderCartContents from "./PartOrderCartContents";
import { cart, useCart, toOrderRows } from "@/lib/partOrderCart";
import { todayKst } from "@/lib/kstDate";
import { toast } from "sonner";

/** 담은 부품: 여러 부품의 창고 위치를 한꺼번에 본다. 발주 엑셀은 아래쪽 보조 버튼 */
export default function PartOrderCartDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const items = useCart();
  const download = async () => {
    try {
      const XLSX = await import("xlsx");
      const ws = XLSX.utils.json_to_sheet(toOrderRows(items));
      ws["!cols"] = [{ wch: 6 }, { wch: 18 }, { wch: 30 }, { wch: 6 }, { wch: 18 }, { wch: 10 }, { wch: 12 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "발주");
      XLSX.writeFile(wb, `얀마_부품발주_${todayKst().replace(/-/g, "")}.xlsx`);
    } catch { toast.error("엑셀을 만들지 못했어요. 다시 눌러 주세요."); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto overflow-x-hidden px-4 sm:px-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" /> 고른 부품 {items.length}가지 한번에 보기</DialogTitle>
          <DialogDescription className="text-left text-xs">설계 변경으로 번호가 한두 자리 바뀐 부품도 같이 보여 줘요. 맞는 부품인지는 도면에서 확인하세요.</DialogDescription>
        </DialogHeader>
        {items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">도면에서 부품을 눌러 「담기」를 하면 여기에서 위치를 한꺼번에 볼 수 있어요.</p>
        ) : (
          <div className="min-w-0 space-y-3">
            <PartOrderCartContents />
            <div className="flex items-center justify-between gap-2 border-t pt-2">
              <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={async () => { if (await confirmAction("담은 부품을 모두 비울까요?", "discard")) cart.clear(); }}>모두 비우기</Button>
              <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={() => void download()}><Download className="h-4 w-4" /> 발주 엑셀</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** 「담은 부품 N」 버튼과 창. 도면 목록과 도면 안에서 같이 쓴다. */
export function CartButton({ className, size = "default" }: { className?: string; size?: "default" | "sm" }) {
  const items = useCart();
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="outline" size={size} className={cn("gap-1.5", className)} onClick={() => setOpen(true)}>
      <MapPin className="h-4 w-4" /> 담은 부품{items.length > 0 && <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular-nums">{items.length}</span>}
    </Button>
    <PartOrderCartDialog open={open} onOpenChange={setOpen} />
  </>;
}
