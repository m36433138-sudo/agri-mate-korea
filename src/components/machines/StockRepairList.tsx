import { useState } from "react";
import { CheckCircle2, ChevronDown, Pencil, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { StockRepairDetail } from "@/components/machines/costData";
import { repairSum } from "@/lib/stockRepairs";
import { cn } from "@/lib/utils";

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/**
 * 재고 기계 한 대의 수리 기록: 중고 매물 「정비 · 원가」와 작업현황판 「수리 내역」이 같은 목록을 보여 준다.
 * 누르면 들어간 부품·공임·기사가 펼쳐지고, 연필로 그 수리를 고친다.
 */
export function StockRepairList({ repairs, onEdit, linkedId }: { repairs: StockRepairDetail[]; onEdit?: (r: StockRepairDetail) => void; linkedId?: string | null }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="space-y-1.5">
      {repairs.map((r) => {
        const c = repairSum(r), open = openId === r.id;
        return (
          <div key={r.id} className="rounded-xl border bg-card">
            <div className="flex items-center gap-2 px-3 py-2 text-sm">
              <button type="button" className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpenId(open ? null : r.id)} aria-expanded={open}>
                {linkedId === r.id ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-label="확인한 기록" /> : <Wrench className="h-3.5 w-3.5 shrink-0 text-primary" />}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{r.repair_content?.trim() || "정비"}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {[r.repair_date.slice(2).replace(/-/g, "."), c.count ? `부품 ${c.count}가지` : null, r.technician?.trim() || "기사 안 적음"].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{won(c.total)}</span>
                <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
              </button>
              {onEdit && <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label="이 수리 고치기" onClick={() => onEdit(r)}><Pencil className="h-3.5 w-3.5" /></Button>}
            </div>
            {open && (
              <ul className="space-y-1 border-t px-3 py-2 text-xs">
                {(r.repair_parts ?? []).map((p, i) => (
                  <li key={i} className="flex min-w-0 gap-2">
                    <span className="min-w-0 truncate">{p.parts?.part_name || "부품"} <span className="font-mono text-muted-foreground">{p.parts?.part_number}</span></span>
                    <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">{p.quantity} × {won(Number(p.unit_price) || 0)}</span>
                    <span className="w-20 shrink-0 text-right tabular-nums">{won(Number(p.quantity) * Number(p.unit_price) || 0)}</span>
                  </li>
                ))}
                {c.labor > 0 && <li className="flex gap-2"><span>공임</span><span className="ml-auto tabular-nums">{won(c.labor)}</span></li>}
                {!!r.operating_hours && <li className="text-muted-foreground">사용시간 {r.operating_hours.toLocaleString("ko-KR")}Hr</li>}
                {r.notes?.trim() && <li className="whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{r.notes}</li>}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
