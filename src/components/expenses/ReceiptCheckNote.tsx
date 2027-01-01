import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { ReceiptCheck } from "@/lib/receiptCheck";

/** AI가 읽은 명세서·영수증 검산 결과: 맞으면 한 줄, 안 맞으면 어디가 다른지 */
export default function ReceiptCheckNote({ check }: { check?: ReceiptCheck | null }) {
  if (!check) return null;
  const { problems, sumOk, reread, same, degraded } = check;
  if (!problems.length && !degraded) {
    return sumOk ? (
      <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
        <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
        <span>검산했어요: 줄 합계와 찍힌 합계가 맞아요{reread ? " (한 번 더 읽어 바로잡았어요)" : ""}</span>
      </p>
    ) : (
      <p className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">합계를 못 읽어 맞춰 보지 못했어요. 금액을 종이와 한 번 맞춰 봐 주세요.</p>
    );
  }
  return (
    <div role="alert" className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300 space-y-1">
      <p className="font-semibold flex items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0" />저장하기 전에 종이와 맞춰 봐 주세요</p>
      {problems.length > 0 && <ul className="list-disc pl-6 space-y-0.5">{problems.map((p, i) => <li key={i}>{p.text}</li>)}</ul>}
      {reread && problems.length > 0 && (
        <p className="text-xs">{same ? "AI가 두 번 읽어도 같은 숫자였어요. 할인·끝자리 정리라면 그대로 두면 돼요." : "AI가 두 번 읽었는데도 안 맞는 곳이에요."}</p>
      )}
      {degraded && <p className="text-xs">가장 좋은 AI가 지금 안 돼서 한 단계 아래 AI로 읽었어요. 숫자를 하나씩 확인해 주세요.</p>}
    </div>
  );
}
