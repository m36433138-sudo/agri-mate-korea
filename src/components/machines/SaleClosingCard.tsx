import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, ClipboardCheck, Circle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FilingStepDialog, FlawsDialog, FuelDialog, HandoverDialog } from "@/components/machines/SaleClosingDialogs";
import { useSaleClosing } from "@/components/machines/saleClosingData";
import { useFlowActions } from "@/hooks/useFlow";
import { useOpenParam } from "@/hooks/useOpenParam";
import { runPath } from "@/lib/flows";
import { leftText, type SaleClosing } from "@/lib/saleClosing";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";

type Part = "flaws" | "handover" | "filing" | "fuel";
const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
function lines(s: SaleClosing): { key: Part; title: string; done: boolean; text: string; late?: boolean }[] {
  const c = s.closing, todo = s.filings.filter((f) => f.status === "할 일"), left = todo[0] && leftText(todo[0].due_on, todayKst());
  return [
    { key: "flaws", title: "알릴 고장·흠집", done: !!c?.flaws_at, text: c?.flaws_at ? (c.flaws_none ? "알릴 것이 없었어요" : "손님께 알렸어요") : s.hints.returns.length ? "돌아왔던 기계예요. 이유를 알려야 해요" : s.hints.repairs.length ? `재고일 때 고친 기록 ${s.hints.repairs.length}건` : "아직 안 적었어요" },
    { key: "handover", title: "넘겨주기·인수증", done: !!c?.handover_at, text: c?.handover_at ? `${md(c.delivered_on!)}, ${c.receiver_name}(${c.receiver_rel})님이 받았어요` : "인수증을 뽑아 서명받아요" },
    ...(s.filings.length ? [{ key: "filing" as const, title: "농기계 신고", done: !todo.length, late: left?.tone !== "ok", text: left ? `${todo.length}건 · ${left.text}` : "다 적었어요" }] : []),
    ...(s.fuel.length ? [{ key: "fuel" as const, title: "면세유 카드", done: !s.fuel.some((f) => f.status === "pending"), text: s.fuel.some((f) => f.status === "pending") ? "전 주인 카드에서 뺐는지 확인해요" : "정리됐어요" }] : []),
  ];
}

/** 기계 화면: 마지막 판매의 마무리. 순서대로 하거나 한 칸만 바로 연다 */
export function SaleClosingCard({ historyId }: { historyId: string }) {
  const { data: s } = useSaleClosing(historyId);
  const { open } = useFlowActions();
  const navigate = useNavigate();
  const [part, setPart] = useState<Part | null>(null);
  const start = () => open.mutate({ flow: "sale_close", subject: historyId, title: [s?.machine.model, s?.buyer?.name].filter(Boolean).join(" · ").slice(0, 80), due: s?.filings.find((f) => f.status === "할 일")?.due_on ?? null },
    { onSuccess: (id) => navigate(runPath(id)), onError: (e) => toast.error((e as Error).message) });
  // 저장 뒤 결과 창 「판매 마무리」에서 넘어오면 순서를 바로 연다
  useOpenParam("closing", !!s, start);
  if (!s || s.returned) return null;
  const list = lines(s), left = list.filter((l) => !l.done).length;
  const props = { historyId, onClose: () => setPart(null), onSaved: () => setPart(null) };
  return (
    <section aria-labelledby="sale-closing" className="mb-4 rounded-2xl border bg-card p-4 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <ClipboardCheck className="h-5 w-5 shrink-0 text-primary" aria-hidden /><h2 id="sale-closing" className="min-w-0 flex-1 font-semibold">판매 마무리<span className="ml-2 text-sm font-normal text-muted-foreground">{left ? `${left}가지 남음` : "다 했어요"}</span></h2>
        <Button className="h-11 gap-1.5 rounded-xl max-sm:w-full max-sm:order-last" disabled={open.isPending} onClick={start}>{s.run ? "순서 이어서 보기" : "순서대로 하기"}<ArrowRight className="h-4 w-4" /></Button>
      </div>
      <ul className="mt-2 divide-y">
        {list.map((l) => (
          <li key={l.key}><button type="button" onClick={() => setPart(l.key)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left hover:bg-muted/40">
            {l.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="끝남" /> : <Circle className="h-5 w-5 shrink-0 text-muted-foreground/50" aria-label="남음" />}
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{l.title}</span><span className={cn("block text-[13px] text-muted-foreground [word-break:keep-all]", l.late && !l.done && "font-medium text-red-700 dark:text-red-300")}>{l.text}</span></span>
            <span className="shrink-0 text-sm font-medium text-primary">{l.done ? "보기" : "적기"}</span>
          </button></li>
        ))}
      </ul>
      {part === "flaws" && <FlawsDialog {...props} />}{part === "handover" && <HandoverDialog {...props} />}{part === "filing" && <FilingStepDialog {...props} />}{part === "fuel" && <FuelDialog {...props} />}
    </section>
  );
}
