import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FileUp, Loader2, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SubTabs } from "@/components/page/PageParts";
import { Note, Warn } from "@/components/accounting/AccParts";
import type { PurchaseRow } from "@/lib/purchases";
import {
  cashToPay, emptySettlement, fromAiRead, monthLabel, settlementFlags, settlementTotals, won,
  type Branch, type Settlement,
} from "@/lib/yanmarSettlement";
import { SETTLEMENT_BUCKET, readSettlementFile, useSettlementUnits, useSettlements } from "./settlementData";
import SettlementEditDialog from "./SettlementEditDialog";
import SettlementDetailDialog from "./SettlementDetailDialog";
import { Chip } from "./parts";
import { day, kstToday } from "./format";
import BillsBoard from "./BillsBoard";
import FinanceBoard from "./FinanceBoard";
import { useBills, useEarlyStatements } from "./billData";
import { earlyOfSettlement, openBills } from "@/lib/yanmarEarlyPay";

type View = "settle" | "bills" | "finance";
import { supabase } from "@/integrations/supabase/client";

const lastMonth = (today: string) => { const [y, m] = today.split("-").map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10); };

/**
 * 매입 관리 「얀마 정산」: 얀마가 달마다 보내는 판매 정산서를 올려 두고
 * 기계 매입가·부품 명세서·결제일과 이어 본다 (세무·마감 권한).
 */
export default function SettlementBoard({ purchases, canApply }: { purchases: PurchaseRow[]; canApply: boolean }) {
  const { data: settlements = [], isLoading } = useSettlements();
  const { data: units = [] } = useSettlementUnits();
  const { data: bills = [] } = useBills();
  const { data: statements = [] } = useEarlyStatements();
  const [view, setView] = useState<View>("settle");
  const [editing, setEditing] = useState<Settlement | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const today = kstToday();
  const detail = settlements.find((s) => s.id === detailId) ?? null;
  const open = useMemo(() => openBills(bills, today), [bills, today]);

  // 지난달 정산서가 10일이 지나도 없으면 알려 준다 (정산서를 받아 본 지점만)
  const missing = useMemo(() => {
    if (Number(today.slice(8, 10)) < 10) return [];
    const last = lastMonth(today);
    const branches = [...new Set(settlements.map((s) => s.branch))];
    return branches.filter((b) => !settlements.some((s) => s.branch === b && s.settle_month === last)).map((b) => ({ branch: b, month: last }));
  }, [settlements, today]);

  const read = async (file: File) => {
    setBusy(`「${file.name}」 읽는 중… (AI가 줄별로 옮겨요. 1분쯤 걸려요)`);
    try {
      const { read: r, path, degraded } = await readSettlementFile(file);
      if (!r.is_settlement || !r.lines?.length) {
        await supabase.storage.from(SETTLEMENT_BUCKET).remove([path]);
        throw new Error("얀마 판매 정산서가 아닌 것 같아요");
      }
      if (degraded) toast.warning("한 단계 아래 AI로 읽었어요", { description: "가장 좋은 AI가 지금 안 돼요. 숫자를 하나씩 확인해 주세요." });
      const lastBranch: Branch = settlements[0]?.branch ?? "장흥";
      const s = { ...fromAiRead(r, lastBranch), file_path: path };
      const same = settlements.find((x) => x.settle_month === s.settle_month && x.branch === s.branch);
      if (same) {
        await supabase.storage.from(SETTLEMENT_BUCKET).remove([path]);
        toast.info(`${monthLabel(s.settle_month)} ${s.branch} 정산서는 이미 있어요`, { description: "열어서 고치거나, 지우고 다시 올려 주세요." });
        setDetailId(same.id!);
        return;
      }
      setEditing(s);
    } catch (e) {
      toast.error(`정산서를 읽지 못했어요: ${(e as Error).message}`, { description: "「직접 적기」로 넣을 수도 있어요." });
    } finally {
      setBusy(null);
    }
  };

  const switcher = (
    <SubTabs<View> label="얀마 정산 보기" value={view} onChange={setView}
      options={[{ value: "settle", label: "정산서" }, { value: "bills", label: "어음·조기결제", count: open.length }, { value: "finance", label: "판매금융·융자금" }]} />
  );
  if (view === "bills") return <div className="space-y-3">{switcher}<BillsBoard settlements={settlements} /></div>;
  if (view === "finance") return <div className="space-y-3">{switcher}<FinanceBoard settlements={settlements} /></div>;

  return (
    <div className="space-y-3">
      {switcher}
      <div className="flex flex-wrap items-center gap-2">
        <Button className="h-11 rounded-xl gap-1.5" disabled={!!busy} onClick={() => fileRef.current?.click()}><FileUp className="h-4 w-4" />정산서 올리기</Button>
        <Button variant="outline" className="h-11 rounded-xl bg-card gap-1.5" disabled={!!busy} onClick={() => setEditing(emptySettlement(lastMonth(today), settlements[0]?.branch ?? "장흥"))}><PenLine className="h-4 w-4" />직접 적기</Button>
        <input ref={fileRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }} />
      </div>
      {busy && <div className="rounded-xl border border-primary/40 bg-primary/10 text-primary px-4 py-3 text-sm flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{busy}</div>}
      <Note>얀마가 달마다(그달이 끝나고 열흘쯤) 보내는 「판매 정산서」 PDF나 사진을 올리면 줄별로 읽어 드려요. 확인하고 저장하면 기계 매입가, 그 달 부품 명세서, 어음·현금 결제일과 이어서 볼 수 있어요.</Note>
      {missing.map((m) => <Warn key={m.branch}>{monthLabel(m.month)} {m.branch} 정산서가 아직 없어요. 받았으면 올려 주세요.</Warn>)}
      {open.length > 0 && (
        <button type="button" className="w-full rounded-2xl border bg-card px-4 py-3 text-left text-sm hover:border-primary/50 transition-colors" onClick={() => setView("bills")}>
          <b>남은 어음 {open.length}장</b> · <span className="tabular-nums">{won(open.reduce((t, x) => t + x.view.remaining, 0))}</span>
          <span className="text-muted-foreground"> · 가장 가까운 갚는 날 {day(open[0].bill.due_on) ?? "안 적힘"}{open[0].view.state === "overdue" ? " (지남)" : ""}</span>
        </button>
      )}

      {isLoading ? <Skeleton className="h-40 rounded-3xl" />
        : !settlements.length ? <p className="rounded-3xl border bg-card p-8 text-center text-sm text-muted-foreground">아직 올린 정산서가 없어요.</p>
        : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {settlements.map((s) => {
              const t = settlementTotals(s.lines);
              const f = settlementFlags(s, purchases, units);
              const early = earlyOfSettlement(s, statements, bills);
              const earlyFlag = early.settlementFee == null ? null : !early.statement ? "조기결제 내역 안 올림" : early.diff ? `조기결제 ${won(Math.abs(early.diff))} 차이` : null;
              return (
                <button key={s.id} type="button" className="rounded-3xl border bg-card p-4 text-left space-y-2 hover:border-primary/50 transition-colors" onClick={() => setDetailId(s.id!)}>
                  <div className="flex items-baseline gap-2">
                    <b className="text-lg">{monthLabel(s.settle_month)}</b>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{s.branch}</span>
                    <span className="ml-auto text-xs text-muted-foreground">기계 {t.machines}대</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 text-sm">
                    <span className="text-muted-foreground">공급가 합계</span><span className="text-right tabular-nums font-semibold">{won(t.supply)}</span>
                    <span className="text-muted-foreground">현금으로 다 낼 때</span><span className="text-right tabular-nums font-semibold">{won(cashToPay(s))}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {[day(s.cash_due_on) && `현금 ${day(s.cash_due_on)}`, ...t.bills.filter((b) => b.due_on).map((b) => `어음 만기 ${day(b.due_on)}`), day(s.e_bill_issue_on) && `전자어음 발행 ${day(s.e_bill_issue_on)}`].filter(Boolean).join(" · ") || "결제일 안 적힘"}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {f.wrongLines > 0 && <Chip tone="amber">계산 안 맞는 줄 {f.wrongLines}</Chip>}
                    {f.unlinked > 0 && <Chip tone="amber">기계 {f.unlinked}대 안 이음</Chip>}
                    {f.partsNoStatements && <Chip tone="muted">부품 명세서 없음</Chip>}
                    {f.partsDiff != null && Math.abs(f.partsDiff) > 10 && <Chip tone="amber">부품 차이 {won(f.partsDiff)}</Chip>}
                    {earlyFlag && <Chip tone="amber">{earlyFlag}</Chip>}
                    {!f.wrongLines && !f.unlinked && !f.partsNoStatements && !earlyFlag && !(f.partsDiff != null && Math.abs(f.partsDiff) > 10) && <Chip tone="ok">다 맞춰 봄</Chip>}
                  </div>
                </button>
              );
            })}
          </div>
        )}

      <SettlementEditDialog initial={editing} onClose={() => setEditing(null)} onSaved={(id) => setDetailId(id)} />
      {detail && !editing && (
        <SettlementDetailDialog settlement={detail} purchases={purchases} units={units} canApply={canApply} bills={bills} statements={statements}
          onClose={() => setDetailId(null)} onEdit={() => setEditing(detail)} />
      )}
    </div>
  );
}
