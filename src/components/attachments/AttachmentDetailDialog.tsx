import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronRight, Link2, Loader2, PackagePlus, Pencil, Unlink, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Segmented } from "@/components/page/PageParts";
import { formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { kstToday } from "@/components/receivables/receivableData";
import { isUnknownSerial } from "@/lib/machineValidation";
import { byYear, daysInStock, sortUnits, unitSummary, type MountedRow, type UnitRow } from "@/lib/attachmentUnits";
import { cn } from "@/lib/utils";
import { BOOK_LABEL, db, invalidateAttachmentUnits, useLedgerUnitLines, useLinkCandidates, type CatalogItem } from "./attachmentData";
import AttachmentStockInDialog from "./AttachmentStockInDialog";
import { MountHostDialog, type StockUnit } from "./StockAttachments";

type Tab = "stock" | "sold" | "mounted" | "ledger";

const won = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n).toLocaleString("ko-KR")}원`);
const serialText = (s: string | null) => (!s || isUnknownSerial(s) ? "번호 없음" : s);

function Tile({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string }) {
  return (
    <div className="rounded-2xl bg-muted/60 px-3 py-2.5 min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-lg font-bold tabular-nums truncate", tone)}>{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground truncate">{sub}</p>}
    </div>
  );
}

/**
 * 작업기 한 모델을 누르면: 재고·판매·기계에 단 것, 언제 들어오고 언제 얼마에 팔았는지, 천년경영 원장 판매 줄.
 * 재고 입고는 여기서, 판매는 그 기계의 「판매 처리」에서 한다.
 */
export default function AttachmentDetailDialog({ item, open, onOpenChange, units, mounted, canStockIn, canLink, onEdit }: {
  item: CatalogItem; open: boolean; onOpenChange: (v: boolean) => void;
  units: UnitRow[]; mounted: MountedRow[];
  /** 입고 등록 (기계 등록 권한) */ canStockIn: boolean;
  /** 기계 잇기·끊기 (기계 등록 권한) */ canLink: boolean;
  onEdit?: () => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const today = kstToday();
  const sum = useMemo(() => unitSummary(units, mounted), [units, mounted]);
  const sorted = useMemo(() => sortUnits(units), [units]);
  const years = useMemo(() => byYear(units).slice(0, 6), [units]);
  const [tab, setTab] = useState<Tab>(() => (sum.stock ? "stock" : "sold"));
  const [stockIn, setStockIn] = useState(false);
  const [showCand, setShowCand] = useState(false);
  const [mountUnit, setMountUnit] = useState<StockUnit | null>(null);
  const ledger = useLedgerUnitLines(item.model, open && tab === "ledger");
  const cands = useLinkCandidates(item.model, open && canLink && showCand);

  const link = useMutation({
    mutationFn: async ({ id, on }: { id: string; on: boolean }) => {
      const { error } = await db.from("machines").update({ catalog_id: on ? item.id : null }).eq("id", id);
      if (error) throw new Error(error.message);
      return on;
    },
    onSuccess: (on) => { toast.success(on ? "이 작업기에 이었어요" : "연결을 끊었어요"); invalidateAttachmentUnits(qc); },
    onError: (e: Error) => toast.error(e.message),
  });

  const go = (to: string) => { onOpenChange(false); navigate(to); };

  const UnitLine = ({ u, sold }: { u: UnitRow; sold: boolean }) => {
    const days = daysInStock(u.entry_date, today);
    const margin = sold && u.sale_price && u.purchase_price ? u.sale_price - u.purchase_price : null;
    return (
      <li className="flex items-center gap-2 rounded-xl border bg-card px-3 py-2.5">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => go(`/machines/${u.id}`)}>
          <p className="font-semibold text-sm truncate">
            {sold ? (u.customers?.name ?? "고객 미연결") : serialText(u.serial_number)}
            {sold && <span className="ml-1.5 font-normal text-xs text-muted-foreground">{serialText(u.serial_number)}</span>}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {sold
              ? <>판매 {u.sale_date ?? "날짜 없음"} · {u.sale_price ? won(u.sale_price) : "판매가 미기록"}{u.entry_date && u.entry_date !== u.sale_date ? ` · 입고 ${u.entry_date}` : ""}</>
              : <>입고 {u.entry_date ?? "날짜 없음"}{days != null ? ` · ${days}일째` : ""}</>}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            매입 {u.purchase_price ? won(u.purchase_price) : "미기록"}
            {margin != null && <span className={cn("ml-1.5 font-semibold", margin >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600")}>마진 {won(margin)}</span>}
          </p>
        </button>
        {!sold && canStockIn && (
          <Button size="sm" variant="outline" className="shrink-0" title="재고 트랙터·이앙기에 작업기로 달기"
            onClick={() => setMountUnit({ id: u.id, model_name: u.model_name, serial_number: u.serial_number, manufacturer: null, classification: null, entry_date: u.entry_date,
              purchase_price: u.purchase_price, storage_location: null, notes: u.notes ?? null, catalog_id: u.catalog_id, attachment_catalog: { brand: item.brand, name: item.name, model: item.model } })}>
            기계에 달기
          </Button>
        )}
        {!sold && <Button size="sm" variant="outline" className="shrink-0 max-sm:hidden" onClick={() => go(`/machines/${u.id}`)}>판매 처리</Button>}
        {canLink && (
          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-muted-foreground" title="이 작업기와 연결 끊기" aria-label="연결 끊기"
            onClick={() => { if (window.confirm("이 기계를 이 작업기 모델에서 뺄까요? (기계 기록은 그대로예요)")) link.mutate({ id: u.id, on: false }); }}>
            <Unlink className="h-3.5 w-3.5" />
          </Button>
        )}
        <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 max-sm:hidden" />
      </li>
    );
  };

  const ledgerRows = ledger.data ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className={`sm:max-w-3xl max-h-[90vh] flex flex-col gap-3 ${formDialogContentClass}`} onOpenAutoFocus={(e) => e.preventDefault()}>
        {/* 위쪽 막대: 닫기 · 이름 · 입고 */}
        <div className="-mx-6 -mt-6 px-6 pt-4 pb-3 border-b bg-background sm:rounded-t-lg max-sm:-mx-4 max-sm:mt-0 max-sm:px-3 max-sm:pt-[max(0.5rem,var(--sat))] max-sm:pb-2">
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="lg" className="h-11 px-3 gap-1 shrink-0" onClick={() => onOpenChange(false)}>
              <X className="h-5 w-5" /> 닫기
            </Button>
            <DialogTitle className="flex-1 min-w-0 truncate text-center text-base sm:text-lg">{item.brand} {item.name}</DialogTitle>
            {canStockIn ? (
              <Button type="button" size="lg" className="h-11 px-3 gap-1 shrink-0" onClick={() => setStockIn(true)}>
                <PackagePlus className="h-5 w-5" /> 입고
              </Button>
            ) : <span className="w-[88px] shrink-0" />}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto space-y-4 -mx-6 px-6 max-sm:-mx-4 max-sm:px-4 pb-2">
          <DialogDescription asChild>
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              <Badge variant="outline">{item.brand}</Badge>
              {item.category && <Badge variant="secondary">{item.category}</Badge>}
              {item.model && <span className="font-mono text-foreground">{item.model}</span>}
              {!item.is_active && <Badge variant="destructive">비활성</Badge>}
              {onEdit && <Button size="sm" variant="ghost" className="h-7 gap-1 ml-auto" onClick={onEdit}><Pencil className="h-3.5 w-3.5" />작업기 수정</Button>}
            </div>
          </DialogDescription>
          {item.notes && <p className="text-sm text-muted-foreground whitespace-pre-wrap">{item.notes}</p>}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Tile label="재고" value={`${sum.stock}대`} sub={sum.lastIn ? `마지막 입고 ${sum.lastIn}` : "입고 기록 없음"} tone={sum.stock ? "text-primary" : undefined} />
            <Tile label="판매" value={`${sum.sold}대`} sub={sum.lastSale ? `마지막 판매 ${sum.lastSale}` : "판매 기록 없음"} />
            <Tile label="평균 매입가" value={sum.buyAvg ? won(sum.buyAvg) : "—"} sub={sum.buyKnown ? `${sum.buyKnown}대 기준` : "매입가 적힌 기계 없음"} />
            <Tile label="평균 판매가" value={sum.sellAvg ? won(sum.sellAvg) : "—"} sub={sum.sellKnown ? `${sum.sellKnown}대 기준` : "판매가 적힌 기계 없음"} />
          </div>

          {years.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {years.map((y) => (
                <span key={y.year} className="rounded-full border px-2.5 py-1 text-xs tabular-nums">
                  <span className="font-semibold">{y.year}</span> 입고 {y.in} · 판매 {y.sold}
                </span>
              ))}
            </div>
          )}

          <div className="overflow-x-auto -mx-1 px-1">
            <Segmented<Tab> label="보기" value={tab} onChange={setTab} options={[
              { value: "stock", label: `재고 ${sum.stock}` },
              { value: "sold", label: `판매 ${sum.sold}` },
              { value: "mounted", label: `장착 ${sum.mounted}` },
              { value: "ledger", label: "원장" },
            ]} />
          </div>

          {tab === "stock" && (sorted.stock.length ? (
            <ul className="space-y-1.5">{sorted.stock.map((u) => <UnitLine key={u.id} u={u} sold={false} />)}</ul>
          ) : (
            <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              재고가 없어요.{canStockIn ? " 위의 「입고」로 들어온 작업기를 넣어 주세요." : ""}
            </p>
          ))}

          {tab === "sold" && (sorted.sold.length ? (
            <ul className="space-y-1.5">{sorted.sold.map((u) => <UnitLine key={u.id} u={u} sold />)}</ul>
          ) : <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">판매 기록이 없어요.</p>)}

          {tab === "mounted" && (mounted.length ? (
            <ul className="space-y-1.5">
              {mounted.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => go(`/machines/${m.machine_id}`)} className="w-full text-left flex items-center gap-2 rounded-xl border bg-card px-3 py-2.5 hover:bg-muted/40">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm truncate">{m.machines?.customers?.name ?? "고객 미연결"} <span className="font-normal text-xs text-muted-foreground">{m.machines?.model_name} {m.machines?.serial_number}</span></p>
                      <p className="text-xs text-muted-foreground">
                        작업기 번호 {serialText(m.serial_number)}{(m.stock_at ?? m.created_at) ? ` · 단 날 ${(m.stock_at ?? m.created_at)!.slice(0, 10)}` : ""}
                        {m.stock_at && <span className="ml-1 text-emerald-700 dark:text-emerald-300">· 재고에서 담{m.machines?.status === "재고중" ? " (기계 재고중)" : ""}</span>}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">트랙터·이앙기에 단 기록이 없어요. (재고 줄의 「기계에 달기」나 기계 상세 → 작업기에서 달아요)</p>)}

          {tab === "ledger" && (
            !item.model ? <p className="text-sm text-muted-foreground">모델명이 있어야 원장에서 찾을 수 있어요.</p>
            : ledger.isLoading ? <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />원장에서 찾는 중…</p>
            : ledgerRows.length === 0 ? <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">천년경영 원장에 이 모델을 판 줄이 없어요.</p>
            : (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">천년경영에 적힌 판매 줄이에요 (부품·수리 줄은 뺐어요). 트랙터와 같이 팔면 0원으로 적힌 줄이 많아요.</p>
                <ul className="divide-y rounded-xl border bg-card">
                  {ledgerRows.map((l) => (
                    <li key={l.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                      <span className="tabular-nums text-xs text-muted-foreground w-[78px] shrink-0">{l.entry_date}</span>
                      <span className="min-w-0 flex-1">
                        {l.customer_id ? <Link to={`/customers/${l.customer_id}`} onClick={() => onOpenChange(false)} className="font-medium hover:underline">{l.customers?.name ?? "고객"}</Link> : <span className="font-medium">고객</span>}
                        <span className="block text-xs text-muted-foreground truncate">{l.item_name}{l.spec ? ` · ${l.spec}` : ""} · {BOOK_LABEL[l.book] ?? l.book}</span>
                      </span>
                      <span className="tabular-nums text-right shrink-0">{l.total_amount ? won(l.total_amount) : <span className="text-xs text-muted-foreground">0원</span>}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          )}

          {canLink && item.model && (
            <div className="rounded-2xl border p-3 space-y-2">
              <button type="button" className="text-sm font-semibold flex items-center gap-1.5 text-primary" onClick={() => setShowCand((v) => !v)}>
                <Link2 className="h-4 w-4" />{showCand ? "비슷한 기계 닫기" : "모델명이 달라 안 이어진 기계 찾기"}
              </button>
              {showCand && (cands.isLoading ? <p className="text-xs text-muted-foreground">찾는 중…</p>
                : !(cands.data ?? []).length ? <p className="text-xs text-muted-foreground">비슷한 기계가 없어요. 같은 모델명으로 등록된 기계는 저절로 이어져요.</p>
                : (
                  <ul className="space-y-1.5">
                    {(cands.data ?? []).map((u) => (
                      <li key={u.id} className="flex items-center gap-2 text-sm">
                        <span className="min-w-0 flex-1 truncate"><span className="font-medium">{u.model_name}</span> <span className="text-xs text-muted-foreground">{serialText(u.serial_number)} · {u.customers?.name ?? "재고"} · {u.sale_date ?? u.entry_date ?? ""}</span></span>
                        <Button size="sm" variant="outline" className="h-8 shrink-0" disabled={link.isPending} onClick={() => link.mutate({ id: u.id, on: true })}>잇기</Button>
                      </li>
                    ))}
                  </ul>
                ))}
            </div>
          )}
        </div>
        {canStockIn && <AttachmentStockInDialog item={item} open={stockIn} onOpenChange={setStockIn} />}
        {canStockIn && <MountHostDialog unit={mountUnit} open={!!mountUnit} onOpenChange={(v) => !v && setMountUnit(null)} />}
      </DialogContent>
    </Dialog>
  );
}
