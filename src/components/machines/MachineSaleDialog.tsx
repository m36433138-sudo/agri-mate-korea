import { useEffect, useMemo, useState } from "react";
import { isOtherMachine } from "@/lib/otherMachine";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ChevronDown, Fuel, HandCoins, Loader2, UserRound } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { setBoardBuyer, useBoardReservations } from "@/components/operations/stockBoardData";
import { prepChipLabel, readPrepItems } from "@/lib/boardPrep";
import { CustomerSearchInput } from "@/components/CustomerSearchInput";
import { MachineModelField } from "@/components/machines/MachineModelField";
import { useUsedListingFor, invalidateUsed, kstToday, manwon, won } from "@/components/used/usedData";
import { classificationChoices, classificationLabel } from "@/lib/machineModels";
import { isUnknownSerial, isYanmar } from "@/lib/machineValidation";
import { FUEL_CARD_LABEL, daysInStock, type FuelCardStatus } from "@/lib/usedMachines";
import { emptySaleForm, salePayload, saleProblems, saleSummary, type BuyerMode, type SaleForm } from "@/lib/machineSale";
import { useHelpForm } from "@/lib/helpContext";
import { showAfterSave } from "@/lib/guideBus";
import { similarLedgerLines } from "@/lib/customerLedger";
import { useLedgerSwitchDate, useMjWindowLines, useNearbyLedgerLines } from "@/components/receivables/receivableData";
import { invalidateAdvances, useAdvances, usableOn } from "@/components/receivables/advanceData";
import { useUserRole } from "@/hooks/useUserRole";
import { MjOverlapAlert } from "@/components/receivables/MjOverlapAlert";
import { mjOverlaps } from "@/lib/mjOverlap";
import { costFormFrom, costTotal, costsPayload, emptyCostForm, NO_REPAIRS, profitOf, type CostForm } from "@/lib/saleProfit";
import { useStockCostSheet } from "@/components/machines/costData";
import { signedWon } from "@/lib/ledgerSlip";
import { SaleProfitFields, SaleProfitHeading } from "@/components/machines/SaleProfitFields";
import { cn } from "@/lib/utils";
import { useMountedUnits } from "@/components/machines/MachineUnits";
import { useTradeLinkOptions } from "@/components/machines/tradeLinkData";
import { dayText, priceText, suggestTaken, takenKey, type TakenOption } from "@/lib/tradeLink";
import { packageNotes, packagePayload, packageTotal, type PackageUnit } from "@/lib/machineKind";

const MANUFACTURERS = ["얀마", "구보다", "LS", "TYM", "대동", "국제", "존디어", "기타"];
const digits = (s: string) => s.replace(/[^\d]/g, "");
const money = (s: string) => (digits(s) ? Number(digits(s)).toLocaleString("ko-KR") : "");

export type SaleMachine = {
  id: string; model_name: string | null; serial_number: string | null; manufacturer: string | null; machine_type: string | null;
  entry_date: string | null; purchase_price: number | null;
};

const COSTS_KEY = "sale.costs.open";

/** 물어보는 순서 번호 */
const AskNumber = ({ n }: { n: number }) => (
  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/15 text-[13px] font-bold text-primary tabular-nums">{n}</span>
);
const Ask = ({ n, children }: { n: number; children: string }) => <h3 className="flex items-center gap-2 text-base font-bold"><AskNumber n={n} />{children}</h3>;

/**
 * 판매 처리 한 창 (기계 상세·중고 매물에서 같이 쓴다).
 * 구매자: 기존 고객 / 새 고객(연락처 몰라도 등록) / 이름 모름 · 판매가·판매일 · 중고면 전 주인·면세유(전 주인 고객 등록)
 * · 보상으로 받은 손님 기계를 중고 재고로 (먼저 받아 둔 중고면 잇기만). 저장은 sell_machine 한 번 (중간에 실패하면 아무것도 안 남는다).
 * 타사기계는 판매가 없이 「고객 연결」만 한다.
 */
export default function MachineSaleDialog({ open, onOpenChange, machine, initialPrice = "", initialBuyer = null, initialTradeIn = null, onSold, fromBoard = false }: {
  open: boolean; onOpenChange: (v: boolean) => void; machine: SaleMachine; initialPrice?: string;
  /** 미리 고른 구매자 (작업현황판 출고 손님) */
  initialBuyer?: { id: string; name: string; phone?: string | null } | null;
  /** 미리 켜 둘 보상 중고: 구매자의 기계 (중고 인수 창에서 「지금 같이 팔아요」로 왔을 때) */
  initialTradeIn?: { machineId: string; price: string } | null;
  /** 판매된 뒤 (구매자 고객 id가 있으면 같이) */
  onSold?: (r: { buyer_customer_id?: string | null }) => void;
  /** 작업현황판 「출고 완료」에서 연 창 (출고와 같이 판매하니 「출고 준비 중」 안내를 안 띄운다) */
  fromBoard?: boolean;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const linkOnly = isOtherMachine(machine.machine_type);
  const { data: listing } = useUsedListingFor(open ? machine.id : undefined);
  // 작업현황판에서 출고 준비 중인 재고 기계: 손님이 바뀔 수 있어 판매는 출고할 때 한다 (먼저 누르면 손님만 정해 두게 안내)
  const { data: reservations = [] } = useBoardReservations(open && !linkOnly && !fromBoard);
  const board = fromBoard ? undefined : reservations.find((r) => r.machineId === machine.id);
  const [boardOk, setBoardOk] = useState(false);
  const [reserving, setReserving] = useState(false);
  // 원가·손익은 안 적어도 되는 칸이라 접어 둔다 (펼친 사람은 다음에도 펼쳐진 채로)
  const [costsOpen, setCostsOpen] = useState(() => { try { return localStorage.getItem(COSTS_KEY) === "1"; } catch { return false; } });
  const toggleCosts = () => { const v = !costsOpen; setCostsOpen(v); try { localStorage.setItem(COSTS_KEY, v ? "1" : "0"); } catch { /* 기억 못 해도 된다 */ } };
  const [f, setF] = useState<SaleForm>(() => emptySaleForm(kstToday(), initialPrice));
  const [saving, setSaving] = useState(false);
  const [dupOk, setDupOk] = useState(false);
  const [mjOk, setMjOk] = useState(false);
  // 이 손님에게 맡아 둔 계약금을 이 판매 값으로 쓸지 (켠 사람만, 금액은 고칠 수 있다)
  const [adv, setAdv] = useState<{ on: boolean; text: string | null }>({ on: false, text: null });
  const [costs, setCosts] = useState<CostForm>(() => emptyCostForm(machine.purchase_price));
  // 이 기계에 달린 재고 작업기(기계관리에 한 줄씩 있는 것): 같이 팔지, 떼어 둘지 하나씩 고른다
  const { data: mountedRows } = useMountedUnits(open && !linkOnly ? machine.id : undefined);
  const stockUnits = useMemo(() => (mountedRows ?? []).filter((u) => u.status === "재고중"), [mountedRows]);
  const [units, setUnits] = useState<PackageUnit[]>([]);
  useEffect(() => {
    if (!open) return;
    setUnits(stockUnits.map((u) => ({ id: u.id, model_name: u.model_name, serial_number: u.serial_number, action: "sell", price: "" })));
  }, [open, stockUnits]);
  const setUnit = (id: string, p: Partial<PackageUnit>) => setUnits((xs) => xs.map((u) => (u.id === id ? { ...u, ...p } : u)));

  useEffect(() => {
    if (open) {
      const empty = emptySaleForm(kstToday(), digits(initialPrice));
      const base = initialTradeIn ? { ...empty, tradeIn: { ...empty.tradeIn, on: true, mode: "existing" as const, machineId: initialTradeIn.machineId, price: digits(initialTradeIn.price) } } : empty;
      setF(initialBuyer
        ? { ...base, customerId: initialBuyer.id, customerLabel: initialBuyer.phone ? `${initialBuyer.name} (${initialBuyer.phone})` : initialBuyer.name }
        : base);
      setDupOk(false); setMjOk(false); setBoardOk(false); setCosts(emptyCostForm(machine.purchase_price)); setAdv({ on: false, text: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 열 때 한 번만 채운다 (구매자 객체가 새로 만들어져도 다시 비우지 않게)
  }, [open, initialPrice, machine.purchase_price, initialBuyer?.id]);
  // 현황판에 정해 둔 출고 손님이 있으면 구매자로 채워 둔다 (고칠 수 있음)
  useEffect(() => {
    if (!open || initialBuyer || !board?.buyerId) return;
    const label = board.buyerPhone ? `${board.buyerName ?? ""} (${board.buyerPhone})` : (board.buyerName ?? "");
    setF((x) => (x.customerId ? x : { ...x, buyerMode: "existing", customerId: board.buyerId!, customerLabel: label }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 손님이 바뀔 때만 다시 채운다
  }, [open, board?.buyerId]);
  // 재고일 때 넣어 둔 원가(운송비·기타 등)와 재고 수리(부품·공임)로 손익 칸을 채운다
  const { data: openCost } = useStockCostSheet(machine.id, open && !linkOnly);
  const repair = openCost?.repair ?? NO_REPAIRS;
  useEffect(() => {
    if (open && openCost?.sheet) setCosts(costFormFrom(openCost.sheet, machine.purchase_price));
  }, [open, openCost?.sheet, machine.purchase_price]);
  // 중고 매물이 있으면 전 주인·면세유를 채워 둔다 (고칠 수 있음)
  useEffect(() => {
    if (!open || !listing) return;
    setF((x) => x.prevOwner ? x : {
      ...x,
      price: x.price || (listing.asking_price ? String(listing.asking_price) : ""),
      prevOwner: { name: listing.prev_owner_name ?? "", phone: listing.prev_owner_phone ?? "", fuel: listing.fuel_card_status ?? "pending", register: false, linked: !!listing.prev_owner_customer_id },
    });
  }, [open, listing]);

  // 보상으로 받을 수 있는 구매자 기계 (기존 고객일 때만)
  const { data: buyerMachines = [] } = useQuery({
    queryKey: ["sale-buyer-machines", f.customerId],
    enabled: open && !linkOnly && f.buyerMode === "existing" && !!f.customerId,
    queryFn: async () => {
      const { data, error } = await supabase.from("machines").select("id, model_name, serial_number, manufacturer, classification, sale_date")
        .eq("customer_id", f.customerId).neq("id", machine.id).order("sale_date", { ascending: false, nullsFirst: false });
      if (error) throw error;
      return data as { id: string; model_name: string; serial_number: string; manufacturer: string | null; classification: string | null; sale_date: string | null }[];
    },
  });

  // 이 손님에게서 먼저 받아 둔 중고 (중고 인수를 먼저 하고 새 기계를 나중에 파는 경우)
  const { data: linkOptions } = useTradeLinkOptions(f.buyerMode === "existing" ? f.customerId : null, open && !linkOnly);
  const takenList = useMemo(() => (linkOptions?.trade_ins ?? []).filter((t) => t.machine_id !== machine.id), [linkOptions, machine.id]);
  const suggested = suggestTaken(takenList, f.date || kstToday());
  const pickedTaken = takenList.find((t) => takenKey(t) === f.tradeIn.takenKey);

  const price = Number(digits(f.price)) || 0;
  // 같은 거래를 「거래 입력」으로 먼저 적었으면 판매 처리 때 원장에 또 적혀 두 번 잡힌다
  const { data: nearby = [] } = useNearbyLedgerLines(f.buyerMode === "existing" ? f.customerId : null, f.date, open && !linkOnly);
  const dupes = linkOnly || f.buyerMode !== "existing" ? [] : similarLedgerLines(nearby, [price]);
  // 천년경영(장부 전환일 전)에 이미 적힌 판매를 전환일 뒤 날짜로 또 처리하면 원장에 두 번 잡힌다
  const { data: switchDate } = useLedgerSwitchDate();
  const beforeSwitch = !!switchDate && !!f.date && f.date < switchDate;
  const { data: mjLines = [] } = useMjWindowLines(f.buyerMode === "existing" ? f.customerId : null, open && !linkOnly);
  const mjHits = linkOnly || f.buyerMode !== "existing" || beforeSwitch ? [] : mjOverlaps(mjLines, [price], undefined, switchDate);
  const mjDates = [...new Set(mjHits.map((h) => h.date))].slice(0, 3);
  // 맡아 둔 계약금: 미수금을 다룰 수 있는 사람에게만, 원장에 적히는 판매에만
  const { hasPermission, isAdmin } = useUserRole();
  const canAdvance = (isAdmin || hasPermission("manage_receivables")) && !linkOnly && f.buyerMode === "existing" && !!f.customerId && !beforeSwitch;
  const { data: advances } = useAdvances(canAdvance ? f.customerId : null, { enabled: open });
  const held = canAdvance ? usableOn(advances, f.date) : 0;
  const toPay = Math.max(0, packageTotal(f.price, units) - (f.tradeIn.on ? Number(digits(f.tradeIn.price)) || 0 : 0));
  const useAdv = adv.on && held > 0;
  const advText = adv.text ?? String(Math.min(held, toPay) || "");
  const advAmount = useAdv ? Number(digits(advText)) || 0 : 0;
  const problems = [
    ...(useAdv && advAmount <= 0 ? ["쓸 계약금 금액을 적어 주세요"] : useAdv && advAmount > held ? [`맡아 둔 계약금(${won(held)})보다 많아요`] : useAdv && advAmount > toPay ? [`계약금이 손님이 낼 돈(${won(toPay)})보다 많아요`] : []),
    ...(board && !boardOk ? ["작업현황판에서 출고 준비 중이에요 — 「손님만 정해 두기」를 누르거나 「지금 판매할게요」를 골라 주세요"] : []),
    ...saleProblems(f, linkOnly),
    ...(dupes.length && !dupOk ? ["원장에 같은 금액 거래가 이미 있어요 (판매가 아래에서 확인)"] : []),
    ...(mjHits.length && !mjOk ? ["천년경영에 같은 금액 판매가 이미 있어요 (판매가 아래에서 확인)"] : []),
  ];
  const costPayload = linkOnly ? null : costsPayload(costs);
  const profit = profitOf(price, costTotal(costs, repair)).profit;
  const set = <K extends keyof SaleForm>(k: K, v: SaleForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const setTrade = (p: Partial<SaleForm["tradeIn"]>) => setF((x) => ({ ...x, tradeIn: { ...x.tradeIn, ...p } }));
  const pickTaken = (t: TakenOption) => setTrade({ on: true, mode: "taken", takenKey: takenKey(t), machineId: "", price: priceText(t.price) });
  /** 3번 스위치: 받아 둔 중고 → 손님 기계 → 새로 적기 순으로 맞는 칸을 연다 */
  const toggleTrade = (on: boolean) => {
    if (on && suggested.length) return suggested.length === 1 ? pickTaken(suggested[0]) : setTrade({ on, mode: "taken", takenKey: "" });
    setTrade({ on, mode: on && f.buyerMode === "existing" && buyerMachines.length ? "existing" : on ? "new" : f.tradeIn.mode });
  };
  const takenText = (t: TakenOption) => `${dayText(t.date, kstToday())}에 받음${priceText(t.price) ? ` · ${won(t.price!)}` : ""}${t.status === "판매완료" ? " · 이미 다시 팔았음" : ""}`;
  const setPo = (p: Partial<NonNullable<SaleForm["prevOwner"]>>) => setF((x) => (x.prevOwner ? { ...x, prevOwner: { ...x.prevOwner, ...p } } : x));
  const days = daysInStock(machine.entry_date, null, kstToday());
  const pickedTrade = buyerMachines.find((m) => m.id === f.tradeIn.machineId);

  useHelpForm("machine-sale", {
    screen: linkOnly ? "고객 연결" : "판매 처리",
    fields: {
      기계: machine.model_name, 구매자: f.buyerMode === "existing" ? (f.customerLabel || "안 고름") : f.buyerMode === "new" ? `새 고객 ${f.newName}` : "이름 모름",
      "판매가": f.price, "판매일": f.date, "보상 중고": f.tradeIn.on ? ({ existing: "구매자 기계에서 고르기", taken: "이미 받아 둔 중고", new: "새로 적기" })[f.tradeIn.mode] : suggested.length ? `안 켬 (이 손님에게서 받아 둔 중고 ${suggested.length}대 있음)` : "없음",
      "면세유 카드": f.prevOwner ? FUEL_CARD_LABEL[f.prevOwner.fuel] : "중고 매물 아님",
    },
    problems,
  });

  const save = async () => {
    setSaving(true);
    const { data, error } = await supabase.rpc((useAdv ? "sell_machine_with_advance" : "sell_machine") as never, { p: { ...salePayload(f, machine.id, linkOnly), costs: costPayload, ...(units.length ? { attachments: packagePayload(units) } : {}), ...(useAdv ? { advance: { amount: advAmount } } : {}) } } as never);
    setSaving(false);
    if (error) { toast.error(linkOnly ? "고객 연결을 못 했어요" : "판매 처리를 못 했어요", { description: error.message }); return; }
    const r = (data ?? {}) as { buyer_customer_id?: string | null; trade_in_machine_id?: string | null };
    for (const k of ["machine", "machines", "machine-units", "machine-sales-history", "customers", "customers-search", "customer-machines", "customer-machine-history", "sale-buyer-machines", "sale-costs", "sale-profits", "stock-costs", "customer-ledger", "finance", "ledger-overlaps", "trade-link-options"]) qc.invalidateQueries({ queryKey: [k] });
    invalidateUsed(qc);
    if (useAdv) invalidateAdvances(qc);
    if (linkOnly || !showAfterSave({ kind: "machine_sale", machineId: machine.id, tradeInId: r.trade_in_machine_id })) toast.success(linkOnly ? "고객에게 연결했어요" : "판매 처리했어요", {
      description: saleSummary(f, linkOnly) + (costPayload?.purchase_cost != null ? ` · 손익 ${signedWon(profit)}` : ""),
      ...(r.trade_in_machine_id ? { action: { label: "보상 중고 열기", onClick: () => navigate(`/used-machines?machine=${r.trade_in_machine_id}`) } } : linkOnly ? {} : { action: { label: "판매 취소", onClick: () => navigate(`/machines/${machine.id}?cancelsale=1`) } }),
    });
    onOpenChange(false);
    onSold?.(r);
  };

  // 판매는 출고 때로 미루고, 고른 손님만 현황판 줄의 출고 손님으로 걸어 둔다
  const reserve = async () => {
    if (!board || f.buyerMode !== "existing" || !f.customerId) return;
    setReserving(true);
    try {
      await setBoardBuyer(board.rowId, f.customerId);
      for (const k of ["board-reservations", "sheets"]) qc.invalidateQueries({ queryKey: [k] });
      toast.success(`출고 손님: ${f.customerLabel.split(" (")[0]}`, { description: "작업현황판에 「손님 님께 출고」로 보여요. 출고 완료 때 이 손님으로 판매 처리해요." });
      onOpenChange(false);
    } catch (e) {
      toast.error("출고 손님을 정하지 못했어요", { description: (e as Error).message });
    } finally {
      setReserving(false);
    }
  };

  const chip = (on: boolean, text: string, onClick: () => void, key?: string) => (
    <button key={key ?? text} type="button" onClick={onClick} aria-pressed={on}
      className={cn("rounded-full border px-3 py-1.5 text-sm", on ? "border-primary bg-primary/15 text-primary font-semibold" : "text-muted-foreground hover:bg-muted")}>{text}</button>
  );
  const buyerModes: [BuyerMode, string][] = linkOnly ? [["existing", "기존 고객"], ["new", "새 고객"]] : [["existing", "기존 고객"], ["new", "새 고객 등록"], ["unknown", "이름 모름"]];
  const steps = useMemo(() => {
    const out: string[] = [];
    const who = f.buyerMode === "existing" ? (f.customerLabel.split(" (")[0] || "고른 고객") : f.buyerMode === "new" ? `「${f.newName.trim() || "새 고객"}」` : "";
    if (f.buyerMode === "new") out.push(`새 고객 ${who}을(를) 고객관리에 등록해요${f.newPhone.trim() ? "" : " (연락처는 나중에 넣어도 돼요)"}`);
    if (linkOnly) out.push(`기계를 ${who} 고객에게 연결해요 (판매 실적에는 안 들어가요)`);
    else if (f.buyerMode === "unknown") out.push(`고객 없이 판매만 남겨요 · 기계 메모와 판매 이력에 「구매자: ${f.unknownName.trim() || "이름 모름"}」`);
    else out.push(`기계가 ${who} 고객 기계가 되고 판매완료로 바뀌어요`);
    if (!linkOnly) {
      out.push(f.buyerMode === "unknown" ? "고객이 없어 거래 원장에는 안 적혀요 (나중에 고객을 이으면 판매 이력에 남아요)"
        : beforeSwitch ? `판매일이 장부 전환일(${switchDate}) 전이라 고객 거래 원장에는 안 적혀요 (그때 거래는 천년경영 원장이 장부예요)`
        : `고객 거래 원장에 판매가가 적혀 잔액(미수금)에 더해져요${f.tradeIn.on ? " · 보상가는 대물로 빠져요" : ""}`);
      if (costPayload) out.push(costPayload.purchase_cost != null ? `판매 손익을 남겨요 · 손익 ${signedWon(profit)}` : "판매 손익을 남겨요 (매입가는 나중에 넣어도 돼요)");
    }
    if (useAdv && advAmount > 0) out.push(`맡아 둔 계약금 ${won(advAmount)}으로 이 손님 미수금을 바로 갚아요 · 남은 계약금 ${won(held - advAmount)}`);
    if (listing) out.push("중고 매물은 판매완료가 되고, 마켓에 올렸으면 마켓에서도 판매완료로 바뀌어요");
    if (f.prevOwner?.register && !f.prevOwner.linked && f.prevOwner.name.trim()) out.push(`전 주인 「${f.prevOwner.name.trim()}」을(를) 고객으로 등록해요`);
    const sold = units.filter((u) => u.action === "sell");
    const kept = units.filter((u) => u.action === "detach");
    if (sold.length) out.push(`달린 작업기 ${sold.map((u) => u.model_name).join(", ")}도 같은 손님에게 같이 팔아요${packageTotal("0", sold) > 0 ? ` · 작업기 값 ${won(packageTotal("0", sold))}` : ""}`);
    if (kept.length) out.push(`작업기 ${kept.map((u) => u.model_name).join(", ")}은(는) 떼어서 재고로 남겨요`);
    if (!linkOnly && f.tradeIn.on && f.tradeIn.mode === "taken") {
      out.push(`먼저 받아 둔 ${pickedTaken?.model ?? "중고"}을(를) 이 판매의 보상 중고로 이어요 · 쳐 준 값 ${f.tradeIn.price ? won(Number(digits(f.tradeIn.price))) : "-"} (기계는 지금 재고 그대로)`);
    } else if (!linkOnly && f.tradeIn.on) {
      const t = f.tradeIn.mode === "existing" ? (pickedTrade ? `${pickedTrade.model_name}` : "고른 손님 기계") : (f.tradeIn.model.trim().toUpperCase() || "보상 기계");
      out.push(`보상 중고 ${t}을(를) 중고 재고(판매 준비)로 넣어요 · 매입가 ${f.tradeIn.price ? won(Number(digits(f.tradeIn.price))) : "-"}, 전 주인은 구매자`);
    }
    return out;
  }, [f, linkOnly, listing, pickedTrade, pickedTaken, beforeSwitch, switchDate, costPayload, profit, units, useAdv, advAmount, held]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className={`sm:max-w-2xl max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={linkOnly ? "고객 연결" : "판매 처리"} onClose={() => onOpenChange(false)} onSave={save} saving={saving}
          saveLabel={linkOnly ? "연결" : "판매 완료"} saveDisabled={problems.length > 0} blockedReasons={problems} />
        <div className={`flex-1 overflow-y-auto space-y-5 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription asChild>
            <div className="rounded-2xl bg-muted/60 p-3 text-sm flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-base font-bold text-foreground">{machine.manufacturer} {machine.model_name}</span>
              <span className="text-xs">{machine.machine_type} · 제조번호 {machine.serial_number && !isUnknownSerial(machine.serial_number) ? machine.serial_number : "없음"}</span>
              <span className="text-xs">재고 {days ?? "-"}일째{machine.purchase_price ? ` · 매입가 ${won(machine.purchase_price)}` : ""}</span>
            </div>
          </DialogDescription>

          {board && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-sm">
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                작업현황판에서 출고 준비 중인 기계예요 ({[board.branch, board.statusLabel, prepChipLabel(readPrepItems(board.prep))].filter(Boolean).join(" · ")})
              </p>
              <p className="text-xs text-muted-foreground">
                손님이 바뀔 수 있어서 판매 처리는 <b className="text-foreground">출고할 때</b> 해요. 지금은 아래에서 손님을 고르고 「손님만 정해 두기」를 누르면
                현황판에 「손님 님께 출고」로 보이고, 출고 완료 때 이 손님이 채워진 판매 창이 열려요.
                {board.buyerId ? <> 지금 정해 둔 손님: <b className="text-foreground">{board.buyerName ?? "(이름 없음)"}</b></> : null}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => void reserve()} disabled={reserving || f.buyerMode !== "existing" || !f.customerId}>
                  {reserving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}손님만 정해 두기
                </Button>
                <label className="flex items-center gap-2 text-xs">
                  <Checkbox checked={boardOk} onCheckedChange={(v) => setBoardOk(v === true)} />지금 판매할게요 (출고 전에 판매 처리)
                </label>
              </div>
              {f.buyerMode !== "existing" && <p className="text-[11px] text-muted-foreground">「손님만 정해 두기」는 고객관리에 있는 손님을 골라야 돼요.</p>}
            </div>
          )}

          <section className="space-y-3">
            {linkOnly ? <h3 className="text-base font-bold">어느 고객 기계예요?</h3> : <Ask n={1}>누구에게 팔아요?</Ask>}
            <div className="flex flex-wrap gap-1.5">{buyerModes.map(([v, t]) => chip(f.buyerMode === v, t, () => setF((x) => ({ ...x, buyerMode: v, tradeIn: v !== "existing" && x.tradeIn.mode !== "new" ? { ...x.tradeIn, mode: "new", machineId: "", takenKey: "" } : x.tradeIn })), v))}</div>
            {f.buyerMode === "existing" && (
              <CustomerSearchInput value={f.customerLabel} placeholder="고객 이름·전화번호로 찾기"
                onChange={(v) => setF((x) => ({ ...x, customerLabel: v, customerId: "", tradeIn: { ...x.tradeIn, machineId: "", takenKey: "" } }))}
                onSelect={(c) => setF((x) => ({ ...x, customerId: c.id, customerLabel: c.phone ? `${c.name} (${c.phone})` : c.name, tradeIn: { ...x.tradeIn, machineId: "", takenKey: "" } }))} />
            )}
            {f.buyerMode === "existing" && f.customerLabel && !f.customerId && <p className="text-xs text-amber-700 dark:text-amber-300">목록에서 고객을 눌러 골라 주세요. 없는 분이면 「새 고객 등록」을 쓰세요.</p>}
            {f.buyerMode === "new" && (
              <div className="grid gap-3 sm:grid-cols-2 rounded-2xl border p-3">
                <div className="space-y-1"><Label className="text-xs">이름 *</Label><Input value={f.newName} onChange={(e) => set("newName", e.target.value)} placeholder="예: 박영호" maxLength={40} /></div>
                <div className="space-y-1"><Label className="text-xs">연락처 <span className="text-muted-foreground font-normal">(몰라도 돼요)</span></Label><Input inputMode="tel" value={f.newPhone} onChange={(e) => set("newPhone", e.target.value)} placeholder="010-" maxLength={30} /></div>
                <div className="space-y-1 sm:col-span-2"><Label className="text-xs">주소</Label><Input value={f.newAddress} onChange={(e) => set("newAddress", e.target.value)} placeholder="예: 전남 장흥군 장흥읍 …" maxLength={200} /></div>
                <p className="sm:col-span-2 text-[11px] text-muted-foreground">고객관리에 바로 등록돼요. 연락처·주소는 나중에 고객 정보에서 채워도 돼요.</p>
              </div>
            )}
            {f.buyerMode === "unknown" && (
              <div className="space-y-1 rounded-2xl border p-3">
                <Label className="text-xs">누구인지 메모 <span className="text-muted-foreground font-normal">(선택)</span></Label>
                <Input value={f.unknownName} onChange={(e) => set("unknownName", e.target.value)} placeholder="예: 장날 손님, 목포 중개상" maxLength={60} />
                <p className="text-[11px] text-muted-foreground">고객을 만들지 않고 판매만 기록해요. 나중에 알게 되면 기계 상세의 「구매자 고객 연결」로 이어요.</p>
              </div>
            )}
          </section>

          {!linkOnly && (
            <section className="space-y-2">
              <Ask n={2}>얼마에, 언제 팔아요?</Ask>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label className="text-xs">판매가 (원) *</Label>
                  <Input inputMode="numeric" className="text-right tabular-nums font-semibold" value={money(f.price)} onChange={(e) => set("price", digits(e.target.value))} placeholder="예: 23,000,000" />
                  {price > 0 && <p className="text-[11px] text-muted-foreground">{manwon(price)}</p>}
                </div>
                <div className="space-y-1"><Label className="text-xs">판매일 *</Label><Input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></div>
              </div>
              {dupes.length > 0 && (
                <div role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-sm">
                  <p className="font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-200"><AlertTriangle className="h-4 w-4" />이 고객 원장에 같은 금액이 이미 있어요</p>
                  <ul className="space-y-0.5 text-xs">{dupes.map((d) => <li key={d}>· {d}</li>)}</ul>
                  <p className="text-xs text-muted-foreground">판매 처리하면 판매가가 원장에 저절로 적혀요. 같은 거래를 「거래 입력」으로 먼저 적었다면 고객 거래 원장에서 그 줄을 지운 뒤 판매 처리해 주세요.</p>
                  <label className="flex items-center gap-2 text-sm cursor-pointer w-fit"><Checkbox checked={dupOk} onCheckedChange={(v) => setDupOk(!!v)} />다른 거래예요 (그래도 판매 처리)</label>
                </div>
              )}
              <MjOverlapAlert hits={mjHits} switchDate={switchDate} ok={mjOk} onOk={setMjOk}
                advice="같은 판매면 판매일을 천년경영 날짜로 하세요. 그러면 판매 기록·실적은 남고 원장에는 또 적히지 않아요."
                okLabel="다른 판매예요 (그래도 이 날짜로)">
                <div className="flex flex-wrap gap-1.5">
                  {mjDates.map((d) => (
                    <button key={d} type="button" onClick={() => set("date", d)} className="h-8 px-3 rounded-full border border-primary/40 text-xs font-semibold text-primary hover:bg-primary/10">판매일을 {d}로</button>
                  ))}
                </div>
              </MjOverlapAlert>
              {beforeSwitch && f.buyerMode !== "unknown" && (
                <p className="text-xs text-muted-foreground">판매일이 장부 전환일({switchDate}) 전이에요. 천년경영에 이미 적힌 판매라 고객 거래 원장에는 또 적지 않아요.</p>
              )}
            </section>
          )}

          {!linkOnly && units.length > 0 && (
            <section className="space-y-3 rounded-2xl border p-3">
              <div>
                <h3 className="text-sm font-bold">달린 작업기</h3>
                <p className="text-[11px] text-muted-foreground">같이 팔면 같은 손님 기계가 되고 원장에 따로 한 줄 적혀요. 떼어 두면 재고로 남아요.</p>
              </div>
              {units.map((u) => (
                <div key={u.id} className="space-y-2 rounded-xl bg-muted/40 p-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]">
                      {u.model_name} <span className="text-xs font-normal text-muted-foreground">{u.serial_number && !isUnknownSerial(u.serial_number) ? u.serial_number : "번호 확인 필요"}</span>
                    </span>
                    <div className="flex gap-1.5">
                      {chip(u.action === "sell", "같이 팔기", () => setUnit(u.id, { action: "sell" }), `${u.id}-sell`)}
                      {chip(u.action === "detach", "떼어 두기", () => setUnit(u.id, { action: "detach" }), `${u.id}-detach`)}
                    </div>
                  </div>
                  {u.action === "sell" && (
                    <div className="flex items-center gap-2">
                      <Label className="text-xs shrink-0">작업기 값 (원)</Label>
                      <Input inputMode="numeric" className="h-9 max-w-[11rem] text-right tabular-nums" value={money(u.price)} onChange={(e) => setUnit(u.id, { price: digits(e.target.value) })} placeholder="0 = 본기계 값에 포함" />
                    </div>
                  )}
                </div>
              ))}
              {packageNotes(units).map((n) => <p key={n} className="text-[11px] text-muted-foreground">{n}</p>)}
              {units.some((u) => u.action === "sell" && Number(digits(u.price)) > 0) && price > 0 && (
                <p className="text-sm font-semibold">손님이 내는 돈 합계 {won(packageTotal(f.price, units))} <span className="text-xs font-normal text-muted-foreground">(본기계 {won(price)} + 작업기)</span></p>
              )}
            </section>
          )}

          {!linkOnly && (
            <section className={cn("space-y-3 rounded-2xl border p-3", f.tradeIn.on && "border-primary/40 bg-primary/5")}>
              <div className="flex items-center gap-3">
                <AskNumber n={3} />
                <div className="flex-1 min-w-0">
                  <p className="text-base font-bold">손님이 쓰던 기계도 받아요?</p>
                  <p className="text-[11px] text-muted-foreground">받으면 켜요(보상 중고). 받은 기계는 중고 재고로 들어가고, 쳐 준 값만큼 손님이 낼 돈에서 빠져요.</p>
                </div>
                <Switch checked={f.tradeIn.on} onCheckedChange={toggleTrade} aria-label="보상 중고" />
              </div>
              {!f.tradeIn.on && suggested.length > 0 && (
                <div className="space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-3">
                  <p className="text-sm font-semibold">이 손님에게서 먼저 받아 둔 중고가 있어요</p>
                  <p className="text-xs text-muted-foreground">이 기계를 팔면서 받은 거면 눌러서 보상 중고로 넣어 주세요.</p>
                  {suggested.slice(0, 3).map((t) => (
                    <button key={takenKey(t)} type="button" onClick={() => pickTaken(t)} className="flex min-h-11 w-full items-center gap-2 rounded-xl border bg-background px-3 py-2 text-left hover:bg-muted/60">
                      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold [overflow-wrap:anywhere]">{t.model}</span><span className="block text-xs text-muted-foreground">{takenText(t)}</span></span>
                      <span className="shrink-0 text-xs font-semibold text-primary">보상 중고로 넣기</span>
                    </button>
                  ))}
                </div>
              )}
              {f.tradeIn.on && (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {takenList.length > 0 && chip(f.tradeIn.mode === "taken", `이미 받아 둔 중고 (${takenList.length})`, () => setTrade({ mode: "taken", machineId: "" }), "taken")}
                    {f.buyerMode === "existing" && f.customerId && chip(f.tradeIn.mode === "existing", `구매자 기계에서 고르기${buyerMachines.length ? ` (${buyerMachines.length})` : ""}`, () => setTrade({ mode: "existing", takenKey: "" }), "ex")}
                    {chip(f.tradeIn.mode === "new", "새로 적기", () => setTrade({ mode: "new", machineId: "", takenKey: "" }), "new")}
                  </div>
                  {f.tradeIn.mode === "taken" ? (
                    takenList.length === 0
                      ? <p className="text-sm text-muted-foreground rounded-xl border border-dashed p-3 text-center">이 손님에게서 받아 둔 중고가 없어요. 「구매자 기계에서 고르기」나 「새로 적기」를 눌러 주세요.</p>
                      : <div className="grid gap-2 sm:grid-cols-2">
                          {takenList.map((t) => {
                            const on = f.tradeIn.takenKey === takenKey(t);
                            return (
                              <button key={takenKey(t)} type="button" onClick={() => pickTaken(t)} aria-pressed={on} className={cn("rounded-xl border px-3 py-2 text-left", on ? "border-primary bg-primary/10" : "hover:bg-muted/60")}>
                                <span className="block font-semibold text-sm">{t.model}</span>
                                <span className="block text-xs text-muted-foreground">{t.serial && !isUnknownSerial(t.serial) ? t.serial : "제조번호 없음"}</span>
                                <span className="block text-xs text-muted-foreground">{takenText(t)}</span>
                              </button>
                            );
                          })}
                        </div>
                  ) : f.tradeIn.mode === "existing" ? (
                    buyerMachines.length === 0
                      ? <p className="text-sm text-muted-foreground rounded-xl border border-dashed p-3 text-center">이 고객 이름으로 등록된 기계가 없어요. 「새로 적기」로 넣어 주세요.</p>
                      : <div className="grid gap-2 sm:grid-cols-2">
                          {buyerMachines.map((bm) => (
                            <button key={bm.id} type="button" onClick={() => setTrade({ machineId: bm.id })} aria-pressed={f.tradeIn.machineId === bm.id}
                              className={cn("rounded-xl border px-3 py-2 text-left", f.tradeIn.machineId === bm.id ? "border-primary bg-primary/10" : "hover:bg-muted/60")}>
                              <span className="block font-semibold text-sm">{bm.manufacturer} {bm.model_name}</span>
                              <span className="block text-xs text-muted-foreground">{classificationLabel(bm.classification ?? "")} · {isUnknownSerial(bm.serial_number) ? "제조번호 없음" : bm.serial_number}{bm.sale_date ? ` · ${bm.sale_date.slice(0, 4)}년 판매` : ""}</span>
                            </button>
                          ))}
                        </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="space-y-1"><Label className="text-xs">모델명 *</Label>
                        <MachineModelField value={f.tradeIn.model} onChange={(v) => setTrade({ model: v })}
                          onPick={(m) => setTrade({ model: m.model, classification: m.classification, ...(m.manufacturer && MANUFACTURERS.includes(m.manufacturer) ? { manufacturer: m.manufacturer } : {}) })} />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1"><Label className="text-xs">제조사</Label>
                          <Select value={f.tradeIn.manufacturer} onValueChange={(v) => setTrade({ manufacturer: v })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>{MANUFACTURERS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1"><Label className="text-xs">기종</Label>
                          <Select value={f.tradeIn.classification} onValueChange={(v) => setTrade({ classification: v })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>{classificationChoices(f.tradeIn.classification).map((c) => <SelectItem key={c} value={c}>{classificationLabel(c)}</SelectItem>)}</SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="space-y-1"><Label className="text-xs">제조번호 {isYanmar(f.tradeIn.manufacturer) ? "*" : <span className="font-normal text-muted-foreground">(모르면 비워 두세요)</span>}</Label>
                        <Input value={f.tradeIn.serial} onChange={(e) => setTrade({ serial: e.target.value })} placeholder={isYanmar(f.tradeIn.manufacturer) ? "예: TJB14821" : "비우면 「미확인-…」으로 들어가요"} maxLength={60} />
                      </div>
                    </div>
                  )}
                  <div className="space-y-1 max-w-xs"><Label className="text-xs">보상가 (쳐 준 값, 원) *</Label>
                    <Input inputMode="numeric" className="text-right tabular-nums" value={money(f.tradeIn.price)} onChange={(e) => setTrade({ price: digits(e.target.value) })} placeholder="예: 6,000,000" />
                    {Number(digits(f.tradeIn.price)) > 0 && price > 0 && <p className="text-[11px] text-muted-foreground">받을 돈 {manwon(Math.max(0, price - Number(digits(f.tradeIn.price))))} (판매가 − 보상가)</p>}
                  </div>
                </>
              )}
            </section>
          )}

          {held > 0 && (
            <section className={cn("space-y-3 rounded-2xl border p-3", useAdv && "border-violet-500/40 bg-violet-500/5")}>
              <div className="flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-base font-bold">맡아 둔 계약금 <span className="tabular-nums text-violet-700 dark:text-violet-300">{won(held)}</span> 쓸까요?</p>
                  <p className="text-[11px] text-muted-foreground">켜면 판매와 한 번에 그만큼 미수금에서 빠져요. 끄면 계약금은 그대로 맡아 둬요.</p>
                </div>
                <Switch checked={adv.on} onCheckedChange={(on) => setAdv({ on, text: null })} aria-label="맡아 둔 계약금 쓰기" />
              </div>
              {useAdv && (
                <div className="space-y-1 max-w-xs"><Label className="text-xs">쓸 계약금 (원)</Label>
                  <Input inputMode="numeric" aria-label="쓸 계약금" className="text-right tabular-nums font-semibold" value={money(advText)} onChange={(e) => setAdv({ on: true, text: digits(e.target.value) })} />
                  {toPay > 0 && advAmount <= toPay && <p className="text-[11px] text-muted-foreground">계약금을 빼고 남는 돈 {won(toPay - advAmount)}</p>}
                </div>
              )}
            </section>
          )}

          {f.prevOwner && (
            <section className="space-y-3 rounded-2xl border p-3">
              <h3 className="text-sm font-bold flex items-center gap-1.5"><UserRound className="h-4 w-4" />전 주인 · 면세유 <span className="font-normal text-xs text-muted-foreground">팔기 전에 확인해요</span></h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label className="text-xs">전 주인 이름</Label><Input value={f.prevOwner.name} onChange={(e) => setPo({ name: e.target.value })} placeholder="예: 김영수" maxLength={40} /></div>
                <div className="space-y-1"><Label className="text-xs">전 주인 연락처</Label><Input inputMode="tel" value={f.prevOwner.phone} onChange={(e) => setPo({ phone: e.target.value })} placeholder="010-" maxLength={30} /></div>
              </div>
              {f.prevOwner.linked
                ? <p className="text-[11px] text-muted-foreground">전 주인은 고객관리에 있는 고객이에요.</p>
                : <label className="flex items-center gap-2 text-sm cursor-pointer w-fit"><Checkbox checked={f.prevOwner.register} disabled={!f.prevOwner.name.trim()} onCheckedChange={(v) => setPo({ register: !!v })} />전 주인도 고객으로 등록</label>}
              <div className="space-y-1">
                <Label className="text-xs">면세유 카드</Label>
                <div className="flex flex-wrap gap-1.5 items-center"><Fuel className="h-4 w-4 text-muted-foreground" />
                  {(["pending", "done", "na"] as FuelCardStatus[]).map((s) => chip(f.prevOwner!.fuel === s, FUEL_CARD_LABEL[s].replace("면세유 ", ""), () => setPo({ fuel: s }), s))}
                </div>
                {f.prevOwner.fuel === "pending" && <p className="text-xs text-amber-700 dark:text-amber-300">전 주인 면세유 카드에서 이 기계를 빼야 새 주인이 면세유를 받을 수 있어요. 정리했으면 「정리 완료」를 눌러 주세요.</p>}
              </div>
            </section>
          )}

          {!linkOnly && (
            <section className="rounded-2xl border p-3">
              <button type="button" onClick={toggleCosts} aria-expanded={costsOpen} className="flex w-full items-center gap-2 text-left">
                <span className="min-w-0 flex-1"><SaleProfitHeading brief={!costsOpen} /></span>
                <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform", costsOpen && "rotate-180")} />
              </button>
              {costsOpen && <div className="mt-3 space-y-3"><SaleProfitFields value={costs} onChange={setCosts} price={price} repair={repair} repairs={openCost?.repairs} /></div>}
            </section>
          )}

          <section className="space-y-1">
            <Label className="text-xs">메모 <span className="text-muted-foreground font-normal">(판매 이력에 남아요)</span></Label>
            <Textarea rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} placeholder="할부·인도 조건, 같이 간 작업기 등" maxLength={1000} />
          </section>

          <section className="rounded-2xl bg-muted/60 p-3 space-y-1.5">
            <p className="text-sm font-bold flex items-center gap-1.5"><HandCoins className="h-4 w-4" />이렇게 처리돼요</p>
            <ul className="text-sm space-y-1">{steps.map((s) => <li key={s} className="flex gap-1.5"><span className="text-muted-foreground">•</span><span>{s}</span></li>)}</ul>
            {problems.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300 pt-1">아직: {problems.join(" · ")}</p>}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 「이름 모름」으로 판 기계(판매완료인데 고객 없음)를 나중에 고객에게 잇는다.
 * 기존 고객을 고르거나 새 고객(연락처 몰라도 됨)을 등록하고, 판매 이력에 「고객 연결」을 남긴다.
 */
export function LinkBuyerDialog({ open, onOpenChange, machine }: { open: boolean; onOpenChange: (v: boolean) => void; machine: { id: string; model_name: string | null; sale_date: string | null } }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [pick, setPick] = useState({ id: "", label: "" });
  const [nw, setNw] = useState({ name: "", phone: "" });
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setMode("existing"); setPick({ id: "", label: "" }); setNw({ name: "", phone: "" }); } }, [open]);
  const ready = mode === "existing" ? !!pick.id : !!nw.name.trim();

  const save = async () => {
    setSaving(true);
    try {
      let cid = pick.id;
      if (mode === "new") {
        const { data, error } = await supabase.from("customers").insert({ name: nw.name.trim(), phone: nw.phone.trim() }).select("id").single();
        if (error) throw error;
        cid = data.id;
      }
      const { data: upd, error } = await supabase.from("machines").update({ customer_id: cid }).eq("id", machine.id).is("customer_id", null).select("id");
      if (error) throw error;
      if (!upd?.length) throw new Error("이미 다른 고객에게 연결된 기계예요. 새로 고침해 보세요.");
      await supabase.from("machine_sales_history").insert({ machine_id: machine.id, event_type: "customer_link", event_date: kstToday(), from_customer_id: null, to_customer_id: cid, price: null, notes: "이름 모름으로 판 기계의 구매자 연결" } as never);
      for (const k of ["machine", "machines", "machine-sales-history", "customers", "customers-search", "customer-machines"]) qc.invalidateQueries({ queryKey: [k] });
      toast.success("구매자를 고객으로 이었어요");
      onOpenChange(false);
    } catch (e) {
      toast.error("연결하지 못했어요", { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>구매자 고객 연결</DialogTitle>
          <DialogDescription className="text-xs">{machine.model_name} · {machine.sale_date ?? ""} 판매 · 이름 모름으로 판 기계를 고객에게 이어요.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex gap-1.5">
            {([["existing", "기존 고객"], ["new", "새 고객 등록"]] as const).map(([v, t]) => (
              <button key={v} type="button" onClick={() => setMode(v)} aria-pressed={mode === v}
                className={cn("rounded-full border px-3 py-1.5 text-sm", mode === v ? "border-primary bg-primary/15 text-primary font-semibold" : "text-muted-foreground hover:bg-muted")}>{t}</button>
            ))}
          </div>
          {mode === "existing"
            ? <CustomerSearchInput value={pick.label} placeholder="고객 이름·전화번호로 찾기" onChange={(v) => setPick({ id: "", label: v })} onSelect={(c) => setPick({ id: c.id, label: c.phone ? `${c.name} (${c.phone})` : c.name })} />
            : <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label className="text-xs">이름 *</Label><Input value={nw.name} onChange={(e) => setNw((x) => ({ ...x, name: e.target.value }))} maxLength={40} /></div>
                <div className="space-y-1"><Label className="text-xs">연락처 (몰라도 돼요)</Label><Input inputMode="tel" value={nw.phone} onChange={(e) => setNw((x) => ({ ...x, phone: e.target.value }))} placeholder="010-" maxLength={30} /></div>
              </div>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={save} disabled={!ready || saving}>{saving ? "잇는 중…" : "연결"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
