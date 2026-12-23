import { AlertTriangle, Check, Undo2 } from "lucide-react";
import type { WorkGuide } from "@/lib/workGuide";

/** 순서 1·2·3 */
export function StepList({ steps }: { steps: string[] }) {
  return (
    <ol className="space-y-2.5">
      {steps.map((s, i) => (
        <li key={s} className="flex gap-3 text-[15px] leading-relaxed">
          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/15 text-[13px] font-bold text-primary tabular-nums">{i + 1}</span>
          <span className="min-w-0 flex-1">{s}</span>
        </li>
      ))}
    </ol>
  );
}

/** 전산이 저절로 하는 일 */
export function AutoList({ items }: { items: string[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((s) => (
        <li key={s} className="flex gap-2 text-sm leading-relaxed">
          <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
          <span className="min-w-0 flex-1">{s}</span>
        </li>
      ))}
    </ul>
  );
}

/** 일감 하나의 설명 전부: 순서 → 저절로 → 주의 → 잘못 넣었으면 */
export function GuideBody({ g }: { g: WorkGuide }) {
  return (
    <div className="space-y-4">
      <section aria-label="순서">
        <h3 className="mb-2.5 text-sm font-semibold text-muted-foreground">이렇게 하세요</h3>
        <StepList steps={g.steps} />
      </section>
      <section aria-label="전산이 저절로 하는 일" className="rounded-2xl bg-emerald-500/10 px-4 py-3.5">
        <h3 className="mb-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">그러면 전산이 저절로</h3>
        <AutoList items={g.auto} />
      </section>
      {g.careful && (
        <p className="flex gap-2 rounded-2xl bg-amber-500/10 px-4 py-3 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1">{g.careful}</span>
        </p>
      )}
      {g.undo && (
        <p className="flex gap-2 px-1 text-sm leading-relaxed text-muted-foreground">
          <Undo2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1">{g.undo}</span>
        </p>
      )}
    </div>
  );
}
