import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import { Warn } from "@/components/accounting/AccParts";
import { ShowMore } from "@/components/page/PageParts";
import { won } from "@/components/purchases/purchaseData";
import { expenseChange, sortExpenses, type ExpenseAsk as AskRow } from "@/lib/aiBooks";
import { callRpc } from "@/lib/callRpc";
import { AskCard, Empty, LookLine } from "./AskCard";
import { AI_KEY, askAiBooks, expenseRange, useAiExpenses, useAiLook } from "./aiBooksData";

const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;

/** 쓴 돈: 영수증으로 적힌 지출 가운데 분류가 틀렸거나 부가세를 물어봐야 하는 것만 보여 준다 */
export function ExpenseAsk() {
  const qc = useQueryClient(), { data, error, isLoading } = useAiExpenses();
  const [later, setLater] = useState<ReadonlySet<string>>(new Set()), [limit, setLimit] = useState(10);
  const sorted = useMemo(() => sortExpenses(data ?? []), [data]);
  const [from, to] = expenseRange();
  const look = useAiLook(sorted.wait.map((r) => r.id), 50, !!data, (ids) => askAiBooks({ action: "expense", ids, from, to }));
  const asks = sorted.ask.filter((a) => !later.has(a.key)), put = sorted.ask.length - asks.length;
  // AI가 봤는데도 답을 못 낸 줄 (기름값 등): 지출 관리에서 고른다
  const unsure = sorted.wait.filter((r) => look.tried.has(r.id)).length;
  const refresh = () => { for (const k of [AI_KEY, ["expenses"], ["vat-summary"], ["accounting-close-preview"]]) void qc.invalidateQueries({ queryKey: [...k] }); };
  const undo = useMutation({
    mutationFn: (ids: string[]) => callRpc("ai_books_expense_undo", { p_ids: ids }), onSuccess: () => { refresh(); toast.success("고르기 전으로 되돌렸어요"); },
    onError: (e: Error) => toast.error("되돌리지 못했어요", { description: e.message }),
  });
  const save = useMutation({
    mutationFn: ({ a, i }: { a: AskRow; i: number | null }) => {
      const c = i === null ? null : a.tip.answers[i];
      return callRpc("ai_books_expense_save", { p: { ids: a.rows.map((r) => r.id), ...(c?.category ? { category: c.category } : {}), ...(c?.ok === undefined ? {} : { deductible: c.ok, reason: c.ok ? null : c.reason }), same: i === 0, picked: c?.label ?? "그대로 두기" } });
    },
    onSuccess: (_d, { a, i }) => {
      refresh();
      toast.success(i === null ? "그대로 뒀어요" : "고쳤어요", { description: i === null ? undefined : expenseChange(a.rows[0], a.tip.answers[i]), action: { label: "되돌리기", onClick: () => undo.mutate(a.rows.map((r) => r.id)) } });
    },
    onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
  });
  if (error) return <Warn>지출을 읽지 못했어요: {(error as Error).message}</Warn>;
  if (isLoading) return <Skeleton className="h-56 rounded-3xl" />;
  return (
    <div className="space-y-3">
      <LookLine left={look.left} error={look.error} onRetry={look.retry} />
      <ul className="space-y-3">{asks.slice(0, limit).map((a) => {
        const r = a.rows[0], sum = a.rows.reduce((n, x) => n + x.amount, 0);
        return (
          <AskCard key={a.key} title={r.vendor ?? "가게 이름 없음"} amount={won(sum)} sub={[md(r.date), r.method, `지금 분류: ${r.category}`].filter(Boolean).join(" · ")} say={a.tip.say} question={a.tip.question} busy={save.isPending}
            choices={a.tip.answers.map((c) => ({ label: c.label, hint: expenseChange(r, c) }))} onPick={(i) => save.mutate({ a, i })} onLater={() => setLater((s) => new Set(s).add(a.key))}>
            <ul className="text-sm">{a.rows.slice(0, 4).map((x) => <li key={x.id} className="flex gap-3"><span className="min-w-0 flex-1 truncate">{x.text}</span><span className="shrink-0 tabular-nums text-muted-foreground">{won(x.amount)}</span></li>)}
              {a.rows.length > 4 && <li className="text-xs text-muted-foreground">그 밖에 {a.rows.length - 4}줄</li>}</ul>
            <button type="button" disabled={save.isPending} className="text-sm text-muted-foreground underline underline-offset-2" onClick={() => save.mutate({ a, i: null })}>지금 적힌 그대로 둘게요</button>
          </AskCard>
        );
      })}</ul>
      <ShowMore shown={Math.min(limit, asks.length)} total={asks.length} onMore={() => setLimit((n) => n + 10)} />
      {put > 0 && <button type="button" className="px-1 text-sm text-primary underline-offset-2 hover:underline" onClick={() => setLater(new Set())}>나중에 하기로 한 {put}건 다시 보기</button>}
      {unsure > 0 && !look.left && <Warn>AI도 모르겠다고 한 지출이 {unsure}건 있어요. <Link to="/expenses" className="underline">지출 관리</Link>에서 골라 주세요.</Warn>}
      {!asks.length && !put && !look.left && !look.error && !unsure && <Empty><Check className="mx-auto mb-2 h-6 w-6 text-emerald-600" />{sorted.fine ? `지난달부터 쓴 ${sorted.fine.toLocaleString("ko-KR")}건을 봤는데 물어볼 것이 없어요.` : "새로 볼 지출이 없어요. 지출 관리에 영수증을 올리면 여기서 확인해 드려요."}</Empty>}
      {asks.length > 0 && sorted.fine > 0 && <p className="px-1 text-xs text-muted-foreground">나머지 {sorted.fine.toLocaleString("ko-KR")}건은 지금 적힌 그대로 괜찮아요.</p>}
    </div>
  );
}
