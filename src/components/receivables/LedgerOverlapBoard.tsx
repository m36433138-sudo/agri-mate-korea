import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeftRight, BookOpenText, CalendarClock, EyeOff, Minus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateReceivables, useLedgerOverlaps, useLedgerSwitchDate } from "@/components/receivables/receivableData";
import { LedgerSlipDialog } from "@/components/customers/LedgerEntryDialogs";
import { SaleDateDialog, type SaleDateTarget } from "@/components/machines/SaleDateDialog";
import { originLabel, overlapAdvice, overlapMinusPreset, type OverlapRow } from "@/lib/mjOverlap";
import type { SlipPreset } from "@/lib/ledgerSlip";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

type Group = { key: string; first: OverlapRow; matches: OverlapRow[] };

/**
 * 겹침 검토: 장부 전환일 전 천년경영(신천년) 원장에 이미 적힌 거래를 앱에서 전환일 뒤 날짜로 또 저장해
 * 고객 원장에 두 번 잡힌 것 같은 짝 (같은 고객·같은 금액 10만원 이상, 전환일 전 1년).
 * 기계 판매는 판매일을 천년경영 날짜로 고치고, 나머지는 같은 금액 빼기(−) 줄로 지운다. 다른 거래면 숨긴다.
 */
export function LedgerOverlapBoard({ canManage, canFixDate }: { canManage: boolean; canFixDate: boolean }) {
  const qc = useQueryClient();
  const [showHidden, setShowHidden] = useState(false);
  const { data: rows = [], isLoading, error } = useLedgerOverlaps(showHidden);
  const { data: switchDate } = useLedgerSwitchDate();
  const [minus, setMinus] = useState<{ customer: { id: string; name: string }; preset: SlipPreset } | null>(null);
  const [dateFix, setDateFix] = useState<SaleDateTarget | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // 앱 거래 하나가 천년경영 줄 여러 개와 맞을 수 있어 거래마다 묶는다
  const groups = useMemo(() => {
    const m = new Map<string, Group>();
    for (const r of rows) {
      const k = `${r.origin_type}:${r.origin_id}:${r.amount}`;
      const g = m.get(k);
      if (g) g.matches.push(r); else m.set(k, { key: k, first: r, matches: [r] });
    }
    return [...m.values()];
  }, [rows]);
  const open = groups.filter((g) => !g.first.dismissed);
  const total = open.reduce((s, g) => s + g.first.amount, 0);

  const dismiss = async (o: OverlapRow, undo = false) => {
    setBusy(`${o.origin_type}:${o.origin_id}`);
    const { error: e } = undo
      ? await db.from("ledger_overlap_dismissals").delete().eq("origin_type", o.origin_type).eq("origin_id", o.origin_id)
      : await db.from("ledger_overlap_dismissals").insert({ origin_type: o.origin_type, origin_id: o.origin_id, amount: o.amount, mj_date: o.mj_date });
    setBusy(null);
    if (e) return toast.error(undo ? "다시 보이게 하지 못했어요" : "표시하지 못했어요", { description: e.message });
    toast.success(undo ? "다시 검토 목록에 보여요" : "다른 거래로 표시했어요", { description: undo ? undefined : "「숨긴 것도 보기」에서 되돌릴 수 있어요." });
    qc.invalidateQueries({ queryKey: ["ledger-overlaps"] });
  };

  if (error) return <p className="text-sm text-destructive">겹침 검토를 불러오지 못했어요: {(error as Error).message}</p>;

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border bg-card p-4 space-y-2 text-sm">
        <p className="font-semibold flex items-center gap-1.5"><ArrowLeftRight className="h-4 w-4 text-primary" />천년경영과 두 번 잡힌 거래 찾기</p>
        <p className="text-muted-foreground text-xs leading-relaxed">
          장부 전환일{switchDate ? `(${switchDate})` : ""} 전 거래는 천년경영 원장이 장부예요. 그 거래를 앱에서 전환일 뒤 날짜로 또 저장하면(판매 처리·수리·부품 판매·거래 입력) 고객 원장에 두 번 잡혀요.
          같은 고객에 같은 금액(10만원 이상)이 전환일 전 1년 안 천년경영 매출(줄 하나 또는 그날 합계)에 있으면 여기 보여요. 100만원 아래는 우연히 같은 일이 많아 전환일 전 60일 안만 봐요.
        </p>
        <ul className="text-xs space-y-0.5">
          <li>· <b>기계 판매</b>: 「판매일 고치기」로 천년경영 날짜로 옮기면 원장 줄이 저절로 빠지고 판매 실적·손익 날짜도 맞아요.</li>
          <li>· <b>수리·부품 판매·거래 입력</b>: 「(−)로 지우기」로 같은 금액 빼기 줄을 넣어요 (수리·판매 기록은 그대로).</li>
          <li>· 다른 거래면 「다른 거래예요」로 숨겨요.</li>
        </ul>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <div className="rounded-2xl border bg-card px-4 py-2.5">
          <p className="text-xs text-muted-foreground">검토할 것</p>
          <p className={cn("text-xl font-extrabold tabular-nums", open.length ? "text-amber-700 dark:text-amber-300" : "")}>{isLoading ? "–" : `${open.length}건`}<span className="ml-2 text-sm font-semibold text-muted-foreground">{open.length ? won(total) : ""}</span></p>
        </div>
        <label className="ml-auto flex items-center gap-2 text-sm cursor-pointer"><Switch checked={showHidden} onCheckedChange={setShowHidden} aria-label="숨긴 것도 보기" />숨긴 것도 보기</label>
      </div>

      {isLoading ? <Skeleton className="h-40 rounded-3xl" /> : groups.length === 0 ? (
        <div className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">두 번 잡힌 것 같은 거래가 없어요 👍</div>
      ) : (
        <ul className="space-y-3">
          {groups.map(({ key, first: o, matches }) => {
            const id = `${o.origin_type}:${o.origin_id}`;
            return (
              <li key={key} className={cn("rounded-3xl border bg-card p-4 space-y-3", o.dismissed && "opacity-60")}>
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/customers/${o.customer_id}`} className="font-bold hover:text-primary">{o.customer_name}</Link>
                  <span className="rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 px-2 py-0.5 text-xs font-semibold tabular-nums">{won(o.amount)}</span>
                  {o.dismissed && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">다른 거래로 표시함</span>}
                </div>
                <div className="grid gap-2 sm:grid-cols-2 text-sm">
                  <div className="rounded-2xl bg-primary/5 border border-primary/20 p-3 min-w-0">
                    <p className="text-[11px] text-muted-foreground">앱 (장부 전환 뒤)</p>
                    <p className="font-semibold tabular-nums">{o.app_date} · {originLabel(o.origin_type)}</p>
                    <p className="text-xs text-muted-foreground break-words">{o.app_names}</p>
                  </div>
                  <div className="rounded-2xl bg-muted/60 p-3 min-w-0">
                    <p className="text-[11px] text-muted-foreground">천년경영 (장부 전환 전){matches.length > 1 ? ` · 맞는 것 ${matches.length}개` : ""}</p>
                    {matches.slice(0, 3).map((x) => (
                      <p key={`${x.mj_date}:${x.mj_names}`} className="break-words"><b className="tabular-nums">{x.mj_date}</b> <span className="text-xs text-muted-foreground">{x.match_kind === "day" ? "그날 합계 · " : ""}{x.mj_names}</span></p>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">{overlapAdvice(o)}</p>
                <div className="flex flex-wrap gap-2">
                  {o.dismissed ? (
                    canManage && <Button size="sm" variant="outline" className="gap-1" disabled={busy === id} onClick={() => void dismiss(o, true)}><RotateCcw className="h-4 w-4" />다시 보기</Button>
                  ) : (
                    <>
                      {o.origin_type === "machine" && canFixDate && [...new Set(matches.map((x) => x.mj_date))].slice(0, 2).map((d) => (
                        <Button key={d} size="sm" className="gap-1" onClick={() => setDateFix({ historyId: o.origin_id, date: o.app_date, label: `${o.customer_name} · ${o.app_names}`, price: o.amount, suggest: d })}>
                          <CalendarClock className="h-4 w-4" />판매일을 {d}로
                        </Button>
                      ))}
                      {canManage && <Button size="sm" variant={o.origin_type === "machine" ? "outline" : "default"} className="gap-1"
                        onClick={() => setMinus({ customer: { id: o.customer_id, name: o.customer_name }, preset: overlapMinusPreset(o) })}><Minus className="h-4 w-4" />(−)로 지우기</Button>}
                      {canManage && <Button size="sm" variant="outline" className="gap-1" disabled={busy === id} onClick={() => void dismiss(o)}><EyeOff className="h-4 w-4" />다른 거래예요</Button>}
                    </>
                  )}
                  <Button size="sm" variant="ghost" className="gap-1" asChild><Link to={`/customers/${o.customer_id}`}><BookOpenText className="h-4 w-4" />원장 열기</Link></Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!canManage && <p className="text-xs text-muted-foreground">고치기는 미수금 관리 권한이 있는 사람이 해요 (판매일은 기계 등록·수정 권한으로도 돼요).</p>}

      {minus && <LedgerSlipDialog open={!!minus} onOpenChange={(v) => { if (!v) { setMinus(null); invalidateReceivables(qc); } }} customer={minus.customer} preset={minus.preset} />}
      <SaleDateDialog target={dateFix} onOpenChange={(v) => !v && setDateFix(null)} />
    </div>
  );
}
