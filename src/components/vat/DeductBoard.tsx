import { useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { FilterChips, ShowMore } from "@/components/page/PageParts";
import { Note, Retry } from "@/components/accounting/AccParts";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ProofDialog, type ProofTarget } from "@/components/expenses/ProofDialog";
import { countsInPurchase, lacksProof, proofView } from "@/lib/expenseProof";
import { useUserRole } from "@/hooks/useUserRole";
import { fetchAllRows } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import { VAT_KEY, keyRange, md, useVatDetail, useRulesBoard, useVatPick, won } from "./vatData";
import { VatPick } from "./VatPick";

type Row = ProofTarget & { card_id: string | null; receipt_group: string | null };
type Kind = "ask" | "vat" | "proof" | "guest" | "no";
const KIND: Record<Kind, { label: string; hint: string }> = {
  ask: { label: "공제되는지 고르기", hint: "기름값과 차량 수리비는 트럭이면 공제되고 승용차면 안 돼요" },
  vat: { label: "부가세 안 적힌 것", hint: "카드나 현금영수증으로 냈는데 부가세 칸이 비었어요. 영수증에 있으면 적어 주세요" },
  proof: { label: "증빙 없음", hint: "3만원이 넘는데 계산서·카드·현금영수증이 없어요. 거래처에 받을 수 있는지 물어보세요" },
  guest: { label: "접대 상대", hint: "누구와 썼는지 적어 두면 나중에 설명할 수 있어요" },
  no: { label: "공제 안 되는 것", hint: "신고할 때 빼는 지출이에요. 틀린 것이 있으면 눌러서 고쳐요" },
};

/** 세무·마감 「지출 공제」: 이 기간 지출에서 사람이 봐야 할 것만 */
export function DeductBoard() {
  const { company, key, set } = useVatPick();
  const { isAdmin, hasPermission } = useUserRole();
  const [from, to] = keyRange(key);
  const { data: b } = useRulesBoard();
  const { data = [], isLoading, error, refetch, isFetching } = useQuery({
    queryKey: [...VAT_KEY, "expenses", from, to], staleTime: 30_000,
    queryFn: () => fetchAllRows<Row>((x, y) => supabase.from("expenses" as never).select("id, expense_date, vendor, description, category, source, payment_method, card_id, amount, vat, proof_type, vat_deductible, no_deduct_reason, proof_checked_by, guests, receipt_group").gte("expense_date", from).lte("expense_date", to).order("expense_date", { ascending: false }).order("id").range(x, y) as never),
  });
  // 사업자를 고르면 부가세 계산에 들어가는 그 사업자의 줄만 남긴다
  const { data: detail } = useVatDetail(company, key);
  const state = useMemo(() => (company && detail ? new Map(detail.buys.map((x) => [x.id, x.state])) : null), [company, detail]);
  const lists = useMemo(() => {
    const out: Record<Kind, Row[]> = { ask: [], vat: [], proof: [], guest: [], no: [] };
    for (const r of data) {
      if (countsInPurchase(r.category) || Number(r.amount) < 0) continue;
      const v = proofView(r);
      if (lacksProof(r)) out.proof.push(r);
      if (r.category === "접대" && !r.guests) out.guest.push(r);
      if (v.ok === false && (!state || state.has(r.id))) out.no.push(r);
      else if (state ? state.get(r.id) === "확인 필요" : v.ok === null && Number(r.vat ?? 0) > 0) out.ask.push(r);
      else if ((v.proof === "카드" || v.proof === "현금영수증") && !Number(r.vat ?? 0) && !r.proof_checked_by) out.vat.push(r);
    }
    return out;
  }, [data, state]);
  const [kind, setKind] = useState<Kind | null>(null);
  const [limit, setLimit] = useState(30);
  const [edit, setEdit] = useState<Row[] | null>(null);
  const cur = kind ?? (Object.keys(lists) as Kind[]).find((k) => lists[k].length) ?? "ask";
  const rows = lists[cur];
  const groups = cur === "ask" ? cardGroups(rows) : [];
  if (!isAdmin && !hasPermission("view_expenses")) return <p className="py-10 text-center text-sm text-muted-foreground">지출을 볼 권한이 없어요. 관리자에게 「지출 보기」를 켜 달라고 해 주세요.</p>;
  return (
    <div className="space-y-4">
      <VatPick companies={b?.companies ?? []} company={company} periodKey={key} set={set} all />
      {error ? <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry> : isLoading ? <Skeleton className="h-64 rounded-3xl" /> : (
        <>
          <FilterChips<Kind> label="무엇을 볼까요" wrap value={cur} onChange={(k) => { setKind(k); setLimit(30); }} options={(Object.keys(KIND) as Kind[]).map((k) => ({ value: k, label: KIND[k].label, count: lists[k].length }))} />
          <p className="text-sm text-muted-foreground [word-break:keep-all]">{KIND[cur].hint}{company && cur !== "ask" && cur !== "no" ? ". 사업자를 나누지 않고 모두 보여요" : ""}</p>
          {groups.map((g) => <Button key={g.key} variant="outline" className="h-auto min-h-11 w-full justify-start whitespace-normal rounded-2xl text-left" onClick={() => setEdit(g.rows)}>같은 카드의 {g.category} {g.rows.length}건을 한 번에 고르기 · {won(g.rows.reduce((s, r) => s + Number(r.amount), 0))}</Button>)}
          {!rows.length ? <p className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-emerald-600" />여기는 다 했어요.</p> : (
            <ul className="divide-y rounded-3xl border bg-card">{rows.slice(0, limit).map((r) => {
              const v = proofView(r);
              return (
                <li key={r.id}><button type="button" onClick={() => setEdit([r])} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/40">
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{r.vendor || r.description}</span><span className="block truncate text-xs text-muted-foreground">{[md(r.expense_date), r.category, r.vendor ? r.description : null, v.proof].filter(Boolean).join(" · ")}</span></span>
                  <span className="shrink-0 text-right text-sm font-semibold tabular-nums">{won(Number(r.amount))}<span className={cn("block text-[11px] font-normal text-muted-foreground")}>{r.vat ? `부가세 ${won(Number(r.vat))}` : v.reason ?? ""}</span></span>
                </button></li>
              );
            })}</ul>
          )}
          <ShowMore shown={Math.min(limit, rows.length)} total={rows.length} onMore={() => setLimit((l) => l + 100)} />
          <Note>저장할 때 전산이 증빙과 공제 여부를 채워 둬요. 여기에는 사람이 봐야 할 것만 나와요.</Note>
        </>
      )}
      <ProofDialog rows={edit} onClose={() => setEdit(null)} />
    </div>
  );
}
/** 같은 카드·같은 분류가 둘 이상이면 한 번에 고를 수 있게 */
function cardGroups(rows: Row[]) {
  const m = new Map<string, Row[]>();
  for (const r of rows) if (r.card_id) m.set(`${r.card_id}|${r.category}`, [...(m.get(`${r.card_id}|${r.category}`) ?? []), r]);
  return [...m].filter(([, v]) => v.length > 1).map(([key, v]) => ({ key, category: v[0].category, rows: v }));
}
