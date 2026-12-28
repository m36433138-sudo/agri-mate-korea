import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ClipboardCheck, Loader2, MapPin, Pencil, Phone, Plus, Square, SquareCheckBig, Truck, UserCheck, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import { StorageLocationBadge, StorageLocationDialog } from "@/components/machines/StorageLocation";
import { useUserRole } from "@/hooks/useUserRole";
import { cn } from "@/lib/utils";
import type { SheetRow } from "@/types/operations";
import {
  PREP_KIND_LABEL, deliveryCheck, prepChipLabel, prepDoneLine, prepItemsPayload, prepKindOf, prepProgress, readPrepItems, type PrepItem, type PrepKind,
} from "@/lib/boardPrep";
import { storageLocationForSave } from "@/lib/storageLocation";
import { savePrepItems, savePrepTemplate, setBoardBuyer, setPrepCheck, usePrepTemplates, type BoardStockInfo } from "./stockBoardData";

export type BoardBuyer = { id: string; name: string; phone: string | null };

export const buyerOfRow = (row: SheetRow): BoardBuyer | null =>
  row._buyerId ? { id: row._buyerId, name: row._buyerName || "(이름 없음)", phone: row._buyerPhone || null } : null;

/** 현황판 꼬리표: 「출고 준비 3/8」 (다 하면 초록 「출고 준비 끝」). 누르면 출고 준비 창 */
export function PrepChip({ items, onClick, className, showEmpty }: {
  items: PrepItem[] | null | undefined; onClick?: () => void; className?: string;
  /** 할 일 목록이 없어도 「출고 준비」 꼬리표를 보인다 (재고 기계 줄) */
  showEmpty?: boolean;
}) {
  const label = prepChipLabel(items);
  if (!label) {
    if (!showEmpty) return null;
    return (
      <button type="button" onClick={onClick} title="출고 준비 (위치 · 할 일 · 출고 손님)"
        className={cn("inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border border-dashed text-muted-foreground hover:text-foreground whitespace-nowrap", className)}>
        <ClipboardCheck className="h-3 w-3" />출고 준비
      </button>
    );
  }
  const done = prepProgress(items).all;
  return (
    <button type="button" onClick={onClick} title="출고 전 할 일 보기"
      className={cn("inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ring-1 ring-inset whitespace-nowrap transition-colors",
        done ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 ring-emerald-500/30 hover:bg-emerald-500/25"
          : "bg-violet-500/15 text-violet-800 dark:text-violet-300 ring-violet-500/30 hover:bg-violet-500/25", className)}>
      <ClipboardCheck className="h-3 w-3" />{label}
    </button>
  );
}

/** 출고 손님 한 줄 (꼬리표 밑) */
/** 현황판 이름 칸 꼬리표: 「손님이름 님께 출고」 (이미 판매 처리된 기계면 「판매 완료」) — 누구에게 나갈 기계인지 한눈에 */
export function BuyerLine({ name, sold, className }: { name: string; sold?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-800 dark:text-emerald-200 ring-1 ring-inset ring-emerald-500/30", className)}
      title={sold ? `판매 완료 · ${name}` : `출고 손님 ${name}`}>
      <UserCheck className="h-3 w-3 shrink-0" />
      <b className="shrink-0 whitespace-nowrap font-bold">{name}</b>
      <span className="min-w-0 truncate">{sold ? "· 판매 완료" : "님께 출고"}</span>
    </span>
  );
}

function machineTitle(row: SheetRow) {
  return [row.손님성명 || "재고", [row.기계, row.품목].filter(Boolean).join(" "), row.제조번호].filter(Boolean).join(" · ");
}

/**
 * 출고 준비 창: 보관 위치 · 출고 전 할 일(체크) · 출고 손님. 다 되면 「출고 완료」로 넘어간다.
 * 할 일 체크는 서버 함수가 한 칸씩 바꿔서 두 사람이 같이 눌러도 서로 안 지운다.
 */
export function BoardPrepDialog({ open, onOpenChange, row, machine, onDeliver, onReady }: {
  open: boolean; onOpenChange: (v: boolean) => void; row: SheetRow; machine?: BoardStockInfo;
  /** 「출고 완료」 → 현황판이 출고 완료 창을 연다 */
  onDeliver: (items: PrepItem[] | null, buyer: BoardBuyer | null) => void;
  /** 할 일을 다 했고 아직 출고대기 전이면 「출고대기로 옮기기」 */
  onReady?: () => void;
}) {
  const qc = useQueryClient();
  const { isAdmin } = useUserRole();
  const [items, setItems] = useState<PrepItem[] | null>(row._prepChecks ?? null);
  const [buyer, setBuyer] = useState<BoardBuyer | null>(buyerOfRow(row));
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState("");
  const [pickOpen, setPickOpen] = useState(false);
  const [locOpen, setLocOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const { data: tpl } = usePrepTemplates(open);
  const kind = prepKindOf(machine?.machine_type);
  const inStock = machine?.status === "재고중";
  const loc = storageLocationForSave(machine?.storage_location);

  useEffect(() => {
    if (!open) return;
    setItems(row._prepChecks ?? null); setBuyer(buyerOfRow(row)); setEditing(false); setAdding(""); setTplOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 열 때만 줄 값으로 채운다 (실시간 새로고침이 누르는 중인 체크를 덮지 않게)
  }, [open, row._id]);

  const p = prepProgress(items);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["sheets", "장흥"] });
    qc.invalidateQueries({ queryKey: ["sheets", "강진"] });
    qc.invalidateQueries({ queryKey: ["board-reservations"] });
  };
  const run = async (key: string, fn: () => Promise<unknown>, okMsg?: string) => {
    if (!row._id) { toast.error("이 줄은 아직 앱에 저장되지 않았어요. 새로고침해 주세요"); return; }
    setBusy(key);
    try {
      const out = await fn();
      if (out !== undefined) setItems(readPrepItems(out));
      if (okMsg) toast.success(okMsg);
      refresh();
    } catch (e) {
      toast.error("저장하지 못했어요", { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const toggle = (i: PrepItem) => run(i.k, () => setPrepCheck(row._id!, i.k, !i.done_at));
  const saveList = (list: { k?: string; label: string }[], msg?: string) => run("list", () => savePrepItems(row._id!, prepItemsPayload(list)), msg);
  const startDefault = () => saveList((tpl?.[kind] ?? []).map((label) => ({ label })), "기본 목록으로 시작했어요");
  const add = () => {
    const label = adding.trim();
    if (!label) return;
    void saveList([...(items ?? []).map(({ k, label }) => ({ k, label })), { label }]).then(() => setAdding(""));
  };
  const remove = (k: string) => saveList((items ?? []).filter((i) => i.k !== k).map(({ k, label }) => ({ k, label })));
  const pickBuyer = (c: { id: string; name: string; phone: string | null }) =>
    run("buyer", async () => { await setBoardBuyer(row._id!, c.id); setBuyer({ id: c.id, name: c.name, phone: c.phone }); return undefined; }, `출고 손님: ${c.name}`);
  const clearBuyer = () => run("buyer", async () => { await setBoardBuyer(row._id!, null); setBuyer(null); return undefined; }, "출고 손님을 지웠어요");

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-violet-600" /> 출고 준비</DialogTitle>
            <DialogDescription className="text-left">{machineTitle(row)}</DialogDescription>
          </DialogHeader>

          {/* 위치 */}
          <section className="rounded-xl border p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5"><MapPin className="h-4 w-4 text-sky-600" /> 지금 있는 곳</h3>
              {inStock && (
                <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setLocOpen(true)}>
                  <Pencil className="h-3.5 w-3.5 mr-1" />{loc ? "바꾸기" : "적기"}
                </Button>
              )}
            </div>
            {!machine ? <p className="text-sm text-muted-foreground">기계 정보를 불러오는 중…</p>
              : inStock ? (loc ? <StorageLocationBadge value={loc} className="text-sm" /> : <p className="text-sm text-amber-700 dark:text-amber-300">아직 안 적었어요. 기계를 어디 뒀는지 적어 주세요.</p>)
              : <p className="text-sm text-muted-foreground">{machine.status ?? "재고 아님"}{machine.customer?.name ? ` · 산 사람 ${machine.customer.name}` : ""} — 보관 위치는 재고일 때만 적어요.</p>}
          </section>

          {/* 출고 전 할 일 */}
          <section className="rounded-xl border p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">출고 전 할 일 {p.total > 0 && <span className={cn("ml-1 tabular-nums", p.all ? "text-emerald-600" : "text-violet-600")}>{p.done}/{p.total}</span>}</h3>
              {p.total > 0 && (
                <Button type="button" size="sm" variant={editing ? "secondary" : "ghost"} className="h-8" onClick={() => setEditing((v) => !v)}>
                  {editing ? "다 고쳤어요" : <><Pencil className="h-3.5 w-3.5 mr-1" />목록 고치기</>}
                </Button>
              )}
            </div>
            {p.total > 0 && (
              <div className="h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden>
                <div className={cn("h-full rounded-full transition-all", p.all ? "bg-emerald-500" : "bg-violet-500")} style={{ width: `${(p.done / p.total) * 100}%` }} />
              </div>
            )}
            {p.total === 0 ? (
              <div className="rounded-lg bg-muted/50 p-3 text-sm space-y-2">
                <p className="text-muted-foreground">아직 할 일 목록이 없어요.</p>
                {(tpl?.[kind]?.length ?? 0) > 0 && (
                  <Button type="button" size="sm" onClick={startDefault} disabled={busy === "list"}>
                    {busy === "list" && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
                    {PREP_KIND_LABEL[kind]} 기본 목록으로 시작 ({tpl?.[kind]?.length}개)
                  </Button>
                )}
              </div>
            ) : (
              <ul className="space-y-1">
                {(items ?? []).map((i) => (
                  <li key={i.k} className="flex items-center gap-1">
                    <button type="button" disabled={!!busy || editing} onClick={() => void toggle(i)} aria-pressed={!!i.done_at}
                      className={cn("flex-1 min-w-0 flex items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors disabled:opacity-100",
                        !editing && "hover:bg-muted/60", i.done_at && "text-muted-foreground")}>
                      {busy === i.k ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" />
                        : i.done_at ? <SquareCheckBig className="h-5 w-5 shrink-0 text-emerald-600" /> : <Square className="h-5 w-5 shrink-0 text-muted-foreground" />}
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-sm font-medium break-words", i.done_at && "line-through decoration-1")}>{i.label}</span>
                        {i.done_at && <span className="block text-[11px]">{prepDoneLine(i)}</span>}
                      </span>
                    </button>
                    {editing && (
                      <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0 text-muted-foreground hover:text-destructive"
                        disabled={!!busy} onClick={() => void remove(i.k)} aria-label={`${i.label} 빼기`}>
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(editing || p.total === 0) && (
              <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); add(); }}>
                <Input value={adding} onChange={(e) => setAdding(e.target.value)} maxLength={60} placeholder="할 일 더하기 (예: 번호판 달기)" aria-label="할 일 더하기" />
                <Button type="submit" variant="outline" disabled={!adding.trim() || !!busy}><Plus className="h-4 w-4" /></Button>
              </form>
            )}
            {isAdmin && (
              <button type="button" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setTplOpen(true)}>
                기본 목록 고치기 (관리자)
              </button>
            )}
          </section>

          {/* 출고 손님 */}
          <section className="rounded-xl border p-3 space-y-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5"><UserRound className="h-4 w-4 text-emerald-600" /> 출고 손님</h3>
            {buyer ? (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold truncate">{buyer.name}</p>
                  {buyer.phone && <a href={`tel:${buyer.phone}`} className="text-xs text-muted-foreground inline-flex items-center gap-1 tabular-nums"><Phone className="h-3 w-3" />{buyer.phone}</a>}
                </div>
                <Button type="button" size="sm" variant="ghost" disabled={busy === "buyer"} onClick={() => setPickOpen(true)}>바꾸기</Button>
                <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" disabled={busy === "buyer"} onClick={() => void clearBuyer()}>지우기</Button>
              </div>
            ) : (
              <Button type="button" variant="outline" className="w-full" disabled={busy === "buyer"} onClick={() => setPickOpen(true)}>
                <UserRound className="h-4 w-4 mr-1.5" /> 이 기계 가져갈 손님 고르기
              </Button>
            )}
            {machine && !inStock && machine.customer?.name && buyer && machine.customer_id !== buyer.id && (
              <p className="text-xs text-amber-700 dark:text-amber-300 flex gap-1"><AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />판매 처리된 손님({machine.customer.name})과 달라요. 맞는지 확인해 주세요.</p>
            )}
            <p className="text-xs text-muted-foreground">정해 두면 현황판에 「손님 님께 출고」로 보이고, 출고 완료 때 판매 처리 창에 그대로 들어가요.</p>
          </section>

          {p.all && onReady && (
            <div className="rounded-xl bg-emerald-500/10 p-3 text-sm flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <span className="flex-1">출고 전 할 일을 다 했어요.</span>
              <Button type="button" size="sm" variant="outline" onClick={() => { onOpenChange(false); onReady(); }}>출고대기로 옮기기</Button>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
            <Button type="button" onClick={() => { onOpenChange(false); onDeliver(items, buyer); }}>
              <Truck className="h-4 w-4 mr-1.5" /> 출고 완료…
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CustomerPickerDialog open={pickOpen} onOpenChange={setPickOpen} onPick={(c) => { setPickOpen(false); void pickBuyer(c); }} />
      {machine && <StorageLocationDialog open={locOpen} onOpenChange={setLocOpen} machineId={machine.id} value={loc ?? ""} title="지금 있는 곳" />}
      {isAdmin && <PrepTemplateDialog open={tplOpen} onOpenChange={setTplOpen} initialKind={kind} />}
    </>
  );
}

/** 관리자: 기본 할 일 목록 (새로 올리는 재고 기계 줄부터 들어간다) */
export function PrepTemplateDialog({ open, onOpenChange, initialKind }: { open: boolean; onOpenChange: (v: boolean) => void; initialKind: PrepKind }) {
  const qc = useQueryClient();
  const { data: tpl } = usePrepTemplates(open);
  const [kind, setKind] = useState<PrepKind>(initialKind);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) setKind(initialKind); }, [open, initialKind]);
  useEffect(() => { if (open) setText((tpl?.[kind] ?? []).join("\n")); }, [open, kind, tpl]);
  const lines = useMemo(() => prepItemsPayload(text.split("\n").map((label) => ({ label }))).map((x) => x.label), [text]);
  const save = async () => {
    setSaving(true);
    try {
      await savePrepTemplate(kind, lines);
      qc.invalidateQueries({ queryKey: ["board-prep-templates"] });
      toast.success(`${PREP_KIND_LABEL[kind]} 기본 목록을 저장했어요`);
      onOpenChange(false);
    } catch (e) {
      toast.error("저장하지 못했어요", { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>출고 전 할 일 기본 목록</DialogTitle>
          <DialogDescription>한 줄에 하나씩 적어 주세요. 작업현황판에 새로 올리는 재고 기계와, 「나가기 전 확인」을 새로 시작하는 손님 기계부터 이 목록을 써요 (이미 시작한 것은 그대로).</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1.5">
          {(["new", "used", "customer"] as const).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
              className={cn("h-9 px-3 rounded-full border text-sm", kind === k ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
              {PREP_KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} aria-label="기본 목록" />
        <p className="text-xs text-muted-foreground">{lines.length}개{lines.length === 0 ? " — 비우면 이 종류는 체크리스트 없이 올라가요" : ""}</p>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>취소</Button>
          <Button type="button" onClick={() => void save()} disabled={saving}>{saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 재고 기계 출고 완료: 남은 할 일 · 출고 손님 확인 → 판매 처리(권한 있으면)까지 이어서, 또는 출고만.
 */
export function BoardDeliveryDialog({ open, onOpenChange, row, machine, items, buyer, canSell, onBuyerChange, onComplete, busy, onRepairs }: {
  open: boolean; onOpenChange: (v: boolean) => void; row: SheetRow; machine?: BoardStockInfo;
  items: PrepItem[] | null; buyer: BoardBuyer | null; canSell: boolean;
  onBuyerChange: (b: BoardBuyer | null) => void;
  /** sell: 판매 처리 창을 열고 판매되면 출고 완료 */
  onComplete: (sell: boolean) => void;
  busy?: boolean;
  /** 수리 기록을 아직 확인하지 않은 기계면: 수리 내역 창 열기 (원가에서 빠진 채 나가지 않게) */
  onRepairs?: () => void;
}) {
  const [leftOk, setLeftOk] = useState(false);
  const [noBuyerOk, setNoBuyerOk] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setLeftOk(false); setNoBuyerOk(false); } }, [open]);
  const c = deliveryCheck({ items, buyerId: buyer?.id, machine: machine ? { status: machine.status, customer_name: machine.customer?.name } : null, canSell });
  const blocked = (c.left.length > 0 && !leftOk) || (c.needBuyer && !noBuyerOk);
  const pick = async (b: { id: string; name: string; phone: string | null }) => {
    if (!row._id) return;
    setSaving(true);
    try {
      await setBoardBuyer(row._id, b.id);
      onBuyerChange({ id: b.id, name: b.name, phone: b.phone });
      setNoBuyerOk(false);
    } catch (e) {
      toast.error("출고 손님을 저장하지 못했어요", { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Truck className="h-5 w-5 text-emerald-600" /> 출고 완료</DialogTitle>
            <DialogDescription className="text-left">{machineTitle(row)}</DialogDescription>
          </DialogHeader>

          {(items?.length ?? 0) > 0 && (c.left.length === 0 ? (
            <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-sm flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />출고 전 할 일을 다 했어요</p>
          ) : (
            <div className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm space-y-1.5">
              <p className="flex gap-1.5 font-medium text-amber-800 dark:text-amber-200"><AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />아직 안 한 일 {c.left.length}개: {c.left.map((i) => i.label).join(", ")}</p>
              <label className="flex items-center gap-2 cursor-pointer"><Checkbox checked={leftOk} onCheckedChange={(v) => setLeftOk(v === true)} />그래도 출고할게요</label>
            </div>
          ))}

          {onRepairs && (
            <div className="flex items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm">
              <p className="min-w-0 flex-1 text-amber-800 dark:text-amber-200">수리 기록을 아직 확인하지 않았어요. 빠진 수리는 원가에 안 들어가요.</p>
              <Button type="button" size="sm" variant="outline" className="shrink-0 bg-card" onClick={onRepairs}>확인하기</Button>
            </div>
          )}

          <div className="rounded-xl border px-3 py-2 space-y-1.5">
            <p className="text-xs text-muted-foreground">출고 손님</p>
            {c.sold ? (
              <p className="text-sm">이미 판매 처리된 기계예요{c.soldTo ? ` · 산 사람 ${c.soldTo}` : ""}</p>
            ) : buyer ? (
              <div className="flex items-center gap-2">
                <p className="flex-1 min-w-0 font-semibold truncate">{buyer.name}{buyer.phone && <span className="ml-1.5 text-xs font-normal text-muted-foreground tabular-nums">{buyer.phone}</span>}</p>
                <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setPickOpen(true)}>바꾸기</Button>
              </div>
            ) : (
              <>
                <Button type="button" variant="outline" className="w-full" disabled={saving} onClick={() => setPickOpen(true)}>
                  {saving ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <UserRound className="h-4 w-4 mr-1.5" />} 손님 고르기
                </Button>
                {c.needBuyer && (
                  <label className="flex items-center gap-2 text-sm cursor-pointer text-muted-foreground">
                    <Checkbox checked={noBuyerOk} onCheckedChange={(v) => setNoBuyerOk(v === true)} />손님 없이 마치기 (전시·다른 지점으로 옮김 등)
                  </label>
                )}
              </>
            )}
            {c.inStock && buyer && !canSell && (
              <p className="text-xs text-muted-foreground">판매 처리(판매가·원장)는 기계 판매 권한이 있는 분이 기계관리 「기계 판매」에서 해요.</p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-2 flex-col sm:flex-row">
            {c.canSellNow ? (
              <>
                <Button type="button" variant="outline" disabled={blocked || busy} onClick={() => onComplete(false)}>출고만 완료 (판매는 나중에)</Button>
                <Button type="button" disabled={blocked || busy} onClick={() => onComplete(true)}>
                  {busy && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}판매 처리하고 출고 완료
                </Button>
              </>
            ) : (
              <>
                <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>취소</Button>
                <Button type="button" disabled={blocked || busy} onClick={() => onComplete(false)}>
                  {busy && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}출고 완료
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CustomerPickerDialog open={pickOpen} onOpenChange={setPickOpen} onPick={(b) => { setPickOpen(false); void pick(b); }} />
    </>
  );
}
