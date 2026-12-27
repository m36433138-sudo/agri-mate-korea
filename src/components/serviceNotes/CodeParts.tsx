import { Suspense, useMemo, useState } from "react";
import { FileImage, Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import PartsStockList from "@/components/diagrams/PartsStockList";
import { useUserRole } from "@/hooks/useUserRole";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { cn } from "@/lib/utils";
import ServiceNotes from "./ServiceNotes";

const InventoryDiagrams = lazyWithRetry(() => import("@/components/parts/InventoryDiagrams"));
/** 번호가 더 많으면 나머지는 접어 둔다 */
const FIRST = 8;

/** 부품번호 단추들: 누르면 그 부품이 있는 도면을 찾고, 한꺼번에 창고 위치와 재고를 본다 */
export function PartButtons({ codes, className }: { codes: string[]; className?: string }) {
  const canSee = useUserRole().hasPermission("view_diagrams");
  const parts = useMemo(() => codes.map((code) => ({ code })), [codes]);
  const [stock, setStock] = useState(false), [all, setAll] = useState(false);
  const [sheet, setSheet] = useState<string | null>(null);
  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap gap-2">
        {codes.slice(0, all ? undefined : FIRST).map((code) => canSee
          ? <Button key={code} type="button" variant="outline" className="h-10 gap-1.5 px-3 font-mono text-xs" onClick={() => setSheet(code)}><FileImage className="h-3.5 w-3.5 text-primary" /> {code}</Button>
          : <span key={code} className="inline-flex h-10 items-center rounded-lg border px-3 font-mono text-xs">{code}</span>)}
        {!all && codes.length > FIRST && <Button type="button" variant="ghost" className="h-10 px-3 text-xs" onClick={() => setAll(true)}>번호 {codes.length - FIRST}개 더</Button>}
        <Button type="button" variant={stock ? "secondary" : "default"} className="h-10" onClick={() => setStock((v) => !v)}>{stock ? "재고 접기" : "재고·위치 보기"}</Button>
      </div>
      <p className="text-xs text-muted-foreground">번호를 누르면 그 부품이 있는 도면을 찾아요. 기계에 맞는 번호인지는 도면에서 꼭 확인하세요.</p>
      {stock && <PartsStockList parts={parts} showCost={false} />}
      {sheet && <Suspense fallback={null}><InventoryDiagrams code={sheet} onClose={() => setSheet(null)} /></Suspense>}
    </div>
  );
}

/** 에러코드가 가리키는 부품: 정상값(저항·전압) 확인 방법과 창고 위치, 도면을 한자리에 */
export function CodeParts({ codes }: { codes: string[] }) {
  return (
    <section className="space-y-2 border-t pt-4">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Package className="h-4 w-4 text-primary" /> 관련 부품</h3>
      <PartButtons codes={codes} />
      <ServiceNotes codes={codes} title="이 부품 점검 방법" />
    </section>
  );
}
