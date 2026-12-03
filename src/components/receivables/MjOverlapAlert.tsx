import type { ReactNode } from "react";
import { History } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { mjHitText, type MjHit } from "@/lib/mjOverlap";

/**
 * 저장 전 경고: 같은 고객 천년경영(장부 전환일 전) 매출에 같은 금액이 있다.
 * 같은 거래면 앱에서 또 적지 말고(기계 판매는 판매일을 그날로), 다른 거래면 표시하고 저장한다.
 */
export function MjOverlapAlert({ hits, switchDate, ok, onOk, advice, okLabel, children }: {
  hits: MjHit[]; switchDate: string | null | undefined; ok: boolean; onOk: (v: boolean) => void;
  advice: string; okLabel: string; children?: ReactNode;
}) {
  if (!hits.length) return null;
  return (
    <div role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-sm">
      <p className="font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-200"><History className="h-4 w-4 shrink-0" />천년경영에 같은 금액 거래가 이미 있어요</p>
      <ul className="space-y-0.5 text-xs">{hits.slice(0, 5).map((h) => <li key={`${h.date}:${h.kind}:${h.amount}`}>· {mjHitText(h)}</li>)}</ul>
      <p className="text-xs text-muted-foreground">
        {switchDate ? `장부 전환일(${switchDate}) 전` : "장부 전환일 전"} 거래는 천년경영 원장이 장부예요. 같은 거래를 앱에서 또 저장하면 고객 원장에 두 번 잡혀요. {advice}
      </p>
      {children}
      <label className="flex items-center gap-2 text-sm cursor-pointer w-fit"><Checkbox checked={ok} onCheckedChange={(v) => onOk(!!v)} />{okLabel}</label>
    </div>
  );
}
