import { useState } from "react";
import { createPortal } from "react-dom";
import { ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCart } from "@/lib/partOrderCart";
import PartOrderCartDialog from "./PartOrderCartDialog";

/** 3D 화면 아래에 붙어 다니는 줄: 고른 부품이 있으면 한번에 보고 인쇄한다 */
export default function CartBar() {
  const items = useCart(), [open, setOpen] = useState(false);
  return <>
    {items.length > 0 && (
      <>
      <div className="h-16" aria-hidden />
      {/* 화면 틀에 움직임 효과가 걸려 있어 그 안에서는 아래에 붙지 않는다 */}
      {createPortal(<div className="fixed inset-x-3 bottom-[calc(4.25rem+var(--sab,0px))] z-30 flex items-center gap-3 rounded-2xl border bg-card/95 p-2 pl-4 shadow-lg backdrop-blur md:bottom-5 md:left-auto md:right-6 md:w-[30rem]">
        <p className="min-w-0 flex-1 truncate text-sm">고른 부품 <b className="tabular-nums text-primary">{items.length}가지</b><span className="hidden text-muted-foreground sm:inline"> · {items.map((x) => x.partName || x.partCode).slice(-2).reverse().join(", ")}{items.length > 2 && " …"}</span></p>
        <Button type="button" className="h-11 shrink-0 gap-1.5 rounded-xl" onClick={() => setOpen(true)}><ListChecks className="h-4 w-4" /> 한번에 보기 · 인쇄</Button>
      </div>, document.body)}
      </>
    )}
    <PartOrderCartDialog open={open} onOpenChange={setOpen} />
  </>;
}
