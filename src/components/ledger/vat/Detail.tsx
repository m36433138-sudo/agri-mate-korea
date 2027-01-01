import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import type { BuyRow } from "@/lib/vatPrep";
import type { BookCol } from "../frame";
import { bizNo } from "./parts";

/** 줄을 눌렀을 때 그 줄을 이룬 거래를 보이는 창: 넓은 화면은 오른쪽, 휴대폰은 아래에서 올라온다 */
export function DetailSheet({ open, onClose, title, sub, children }: { open: boolean; onClose: () => void; title: ReactNode; sub: string; children: ReactNode }) {
  const phone = useIsMobile();
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side={phone ? "bottom" : "right"} className={phone ? "max-h-[85dvh] overflow-y-auto rounded-t-2xl" : "w-full overflow-y-auto sm:max-w-2xl"}>
        <SheetHeader className="text-left"><SheetTitle className="pr-10 text-base">{title}</SheetTitle><SheetDescription>{sub}</SheetDescription></SheetHeader>
        <div className="mt-3 space-y-3">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
const stateText = (b: BuyRow) => (b.state === "공제" ? "공제" : b.state === "확인 필요" ? "공제되는지 안 정함" : b.state === "공제 안 됨" ? `공제 안 됨${b.reason ? ` · ${b.reason}` : ""}` : b.state);
/** 매입 쪽 한 줄씩 (vat_detail.buys): 일자 · 거래처 · 증빙 · 내용 · 공급가액 · 세액 · 공제 */
export const buyCols = (rows: BuyRow[], o: { state?: boolean } = {}): BookCol<BuyRow>[] => [
  { key: "d", head: "일자", width: "6.75rem", value: (r) => r.d, card: "sub" },
  { key: "party", head: "거래처", grow: true, value: (r) => r.party ?? "" },
  { key: "biz", head: "사업자번호", width: "7.25rem", value: (r) => bizNo(r.biz_no), card: "sub" },
  { key: "src", head: "증빙", width: "5.5rem", value: (r) => r.src, card: "sub" },
  { key: "item", head: "내용", width: "8rem", value: (r) => r.item ?? r.category ?? "", card: "sub" },
  { key: "supply", head: "공급가액", num: true, width: "7rem", value: (r) => r.supply, foot: rows.reduce((a, x) => a + x.supply, 0), card: "value" },
  { key: "vat", head: "세액", num: true, width: "6.25rem", value: (r) => r.vat, foot: rows.reduce((a, x) => a + x.vat, 0), card: "main" },
  ...(o.state ? [{ key: "state", head: "공제", width: "9rem", value: stateText, card: "sub" } as BookCol<BuyRow>] : []),
];
export const buyKey = (r: BuyRow) => `${r.src}|${r.id}|${r.state}|${r.vat}`;
