/**
 * 판매 처리 창(MachineSaleDialog)의 계산: 빠진 것 찾기와 sell_machine에 넘길 값.
 * 구매자는 기존 고객 / 새 고객(연락처 몰라도 됨) / 이름 모름, 중고기계면 전 주인·면세유, 보상으로 받은 손님 기계는 중고 재고로.
 */
import { isYanmar } from "./machineValidation";
import type { FuelCardStatus } from "./usedMachines";
import { takenParams } from "./tradeLink";

export type BuyerMode = "existing" | "new" | "unknown";
export type SaleForm = {
  buyerMode: BuyerMode;
  customerId: string; customerLabel: string;
  newName: string; newPhone: string; newAddress: string;
  unknownName: string;
  /** 이름 모름으로 팔 때 현장 손님 장부에 적을 지점과 받은 방법 (장부 전환일 뒤에만 묻는다) */
  walkin: { branch: string; method: string };
  price: string; date: string; notes: string;
  /** 중고 매물이 있는 기계만 */
  prevOwner: { name: string; phone: string; fuel: FuelCardStatus; register: boolean; linked: boolean } | null;
  /** existing 지금 손님 기계에서 · taken 이미 받아 둔 중고(tradeLink takenKey) · new 새로 적기 */
  tradeIn: { on: boolean; mode: "existing" | "taken" | "new"; machineId: string; takenKey: string; model: string; manufacturer: string; classification: string; serial: string; price: string };
};

export const emptySaleForm = (today: string, price = ""): SaleForm => ({
  buyerMode: "existing", customerId: "", customerLabel: "", newName: "", newPhone: "", newAddress: "", unknownName: "", walkin: { branch: "", method: "" },
  price, date: today, notes: "", prevOwner: null,
  tradeIn: { on: false, mode: "new", machineId: "", takenKey: "", model: "", manufacturer: "얀마", classification: "농업용트랙터", serial: "", price: "" },
});

const digits = (s: string) => s.replace(/[^\d]/g, "");

/** 이름 모름 판매를 현장 손님 장부에 적는지: 장부 전환일 뒤 판매만 (그 전 거래는 천년경영이 장부) */
export const onWalkinBook = (f: Pick<SaleForm, "buyerMode" | "date">, switchDate: string | null | undefined, linkOnly = false) =>
  !linkOnly && f.buyerMode === "unknown" && !!switchDate && !!f.date && f.date >= switchDate;

/** 저장 전에 빠진 것 (고칠 순서대로) */
export function saleProblems(f: SaleForm, linkOnly = false, walkinBook = false): string[] {
  const out: string[] = [];
  if (f.buyerMode === "existing" && !f.customerId) out.push("구매자(고객)를 골라 주세요");
  if (f.buyerMode === "new" && !f.newName.trim()) out.push("새 고객 이름을 적어 주세요");
  if (f.buyerMode === "unknown" && linkOnly) out.push("고객 연결은 고객을 골라야 해요");
  if (walkinBook && !f.walkin.branch) out.push("어느 지점에서 팔았는지 골라 주세요");
  if (walkinBook && !f.walkin.method) out.push("돈을 어떻게 받았는지 골라 주세요 (외상이면 새 고객으로 등록해요)");
  if (!linkOnly) {
    const price = Number(digits(f.price));
    if (digits(f.price) === "") out.push("판매가를 넣어 주세요");
    // 1원 같은 값으로 판매했다가 다시 들이면 매입가·수리 원가가 그 판매로 넘어가 버린다
    else if (price > 0 && price < 10_000) out.push(`판매가가 ${price.toLocaleString("ko-KR")}원이에요. 실제 판 값을 적어 주세요 (수리하거나 작업현황판에 올릴 때는 판매 처리를 안 해도 돼요)`);
    if (!f.date) out.push("판매일을 넣어 주세요");
  }
  const t = f.tradeIn;
  if (!linkOnly && t.on) {
    if (t.mode === "existing") {
      if (f.buyerMode !== "existing") out.push("구매자 기계에서 고르려면 기존 고객을 골라 주세요");
      else if (!t.machineId) out.push("보상으로 받을 손님 기계를 골라 주세요");
    } else if (t.mode === "taken") {
      if (f.buyerMode !== "existing") out.push("받아 둔 중고를 이으려면 기존 고객을 골라 주세요");
      else if (!t.takenKey) out.push("이미 받아 둔 중고에서 골라 주세요");
    } else {
      if (!t.model.trim()) out.push("보상 중고 모델명을 적어 주세요");
      if (isYanmar(t.manufacturer) && !t.serial.trim()) out.push("얀마 보상 중고는 제조번호를 적어 주세요");
    }
    if (digits(t.price) === "") out.push("보상가(쳐 준 값)를 넣어 주세요. 값을 안 쳐 줬으면 0을 적어요");
  }
  return out;
}

/** sell_machine(p)에 넘기는 값 */
export function salePayload(f: SaleForm, machineId: string, linkOnly = false, walkinBook = false) {
  const buyer =
    f.buyerMode === "existing" ? { mode: "existing", customer_id: f.customerId }
    : f.buyerMode === "new" ? { mode: "new", name: f.newName.trim(), phone: f.newPhone.trim(), address: f.newAddress.trim() || null }
    : { mode: "unknown", name: f.unknownName.trim() || null };
  return {
    machine_id: machineId,
    link_only: linkOnly,
    buyer,
    ...(walkinBook ? { walkin: { branch: f.walkin.branch, method: f.walkin.method } } : {}),
    sale_price: linkOnly ? null : Number(digits(f.price)),
    sale_date: f.date,
    notes: f.notes.trim() || null,
    prev_owner: f.prevOwner
      ? { name: f.prevOwner.name.trim() || null, phone: f.prevOwner.phone.trim() || null, fuel_card_status: f.prevOwner.fuel, register: f.prevOwner.register && !f.prevOwner.linked }
      : null,
    trade_in: !linkOnly && f.tradeIn.on
      ? f.tradeIn.mode === "existing"
        ? { mode: "existing", machine_id: f.tradeIn.machineId, price: Number(digits(f.tradeIn.price)) }
        : f.tradeIn.mode === "taken"
        ? { mode: "taken", ...takenParams(f.tradeIn.takenKey), price: Number(digits(f.tradeIn.price)) }
        : { mode: "new", model_name: f.tradeIn.model.trim(), manufacturer: f.tradeIn.manufacturer, classification: f.tradeIn.classification,
            serial_number: f.tradeIn.serial.trim() || null, price: Number(digits(f.tradeIn.price)) }
      : null,
  };
}

/** 저장 뒤 한 줄 요약: 「김영수 고객에게 2,300만원 판매 · 보상 중고 L5018 재고 등록」 */
export function saleSummary(f: SaleForm, linkOnly = false): string {
  const who = f.buyerMode === "existing" ? (f.customerLabel.split(" (")[0] || "고객") : f.buyerMode === "new" ? `${f.newName.trim()}(새 고객)` : (f.unknownName.trim() || "이름 모름");
  const price = Number(digits(f.price));
  const won = price >= 10000 ? `${(price / 10000).toLocaleString("ko-KR")}만원` : `${price.toLocaleString("ko-KR")}원`;
  const head = linkOnly ? `${who} 고객에게 연결` : `${who}에게 ${won} 판매`;
  const trade = !linkOnly && f.tradeIn.on && f.tradeIn.mode === "taken" ? " · 받아 둔 중고를 보상 중고로 이음" : !linkOnly && f.tradeIn.on ? ` · 보상 중고${f.tradeIn.mode === "new" && f.tradeIn.model ? ` ${f.tradeIn.model.trim().toUpperCase()}` : ""} 재고 등록` : "";
  return head + trade;
}

/** 판매 이력 종류 → 화면 글자 */
export const SALE_EVENT_LABEL: Record<string, string> = {
  sale: "판매", trade_in: "중고 인수", transfer: "이전", customer_link: "고객 연결", return: "판매 취소(반납)", trade_in_back: "보상 중고 돌려줌",
};
export const saleEventLabel = (t: string | null | undefined) => (t ? SALE_EVENT_LABEL[t] ?? t : "-");

/** 기계 화면에서 지우거나 옮길 수 있는 이력 (고객 연결·주인 변경은 기계 정보에서 고친다) */
export const FIXABLE_EVENTS = ["sale", "return", "trade_in", "trade_in_back"];
/** 그 이력의 손님: 판 것·돌려준 것은 받은 사람, 인수·반납은 넘긴 사람 */
export const tradeCustomer = <T,>(h: { event_type: string; from_customer: T | null; to_customer: T | null }): T | null =>
  h.event_type === "sale" || h.event_type === "trade_in_back" ? h.to_customer : h.from_customer;

/* ── 잘못 누른 판매 되돌리기 ─────────────────────────────────────── */

type SaleHist = { event_type: string; event_date: string; created_at: string; price?: number | null };
/**
 * 팔았다가 그날 바로 다시 들인 기계: 대개 판매 처리를 잘못 누른 것 (수리하려고 1원에 판 것 포함).
 * 그대로 두면 입고일이 바뀌고 매입가·보관 위치가 빠지므로 기계 화면이 되돌리기를 권한다. 그 뒤 다른 거래가 있으면 권하지 않는다.
 */
export function mistakenSale<T extends SaleHist>(history: T[] | null | undefined): T | null {
  const rows = (history ?? []).filter((h) => FIXABLE_EVENTS.includes(h.event_type)).sort((a, b) => a.event_date.localeCompare(b.event_date) || a.created_at.localeCompare(b.created_at));
  const [sale, back] = rows.slice(-2);
  return back?.event_type === "trade_in" && sale?.event_type === "sale" && sale.event_date === back.event_date ? sale : null;
}
export type SaleRestored = { storage_location?: string; purchase_price?: number; notes?: string | null };
/** 판매하면서 비워졌던 칸 가운데 같이 되돌아오는 것 */
export const restoredNotes = (r: SaleRestored): string[] => {
  const got = [r.storage_location && `보관 위치 ${r.storage_location}`, r.purchase_price && `매입가 ${Number(r.purchase_price).toLocaleString("ko-KR")}원`].filter(Boolean);
  return got.length ? [`${got.join(", ")}도 팔기 전대로 돌아와요`] : [];
};

/* ── 판매 취소(반납) ─────────────────────────────────────────────── */

/** 판매 뒤 이만큼 지나면 「중고 인수가 맞지 않나요?」라고 묻는다 */
export const RETURN_SUGGEST_DAYS = 30;
export const daysSince = (date: string | null | undefined, today: string): number | null =>
  date ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date.slice(0, 10)}T00:00:00Z`)) / 86_400_000) : null;

/** 그 판매 때 받은 보상 중고 */
export type ReturnTradeIn = { machineId: string; model: string; price: number; status: string | null };
export type FuelMoved = "yes" | "no" | "unknown";
export type ReturnForm = {
  date: string; deduction: string; refund: string; refundTouched: boolean; reason: string;
  /** 돌려준 방법 (돌려준 돈이 있을 때만) */
  method: string;
  fuel: FuelMoved; tradeIns: Record<string, "" | "back" | "keep">;
};
export const emptyReturnForm = (today: string): ReturnForm => ({ date: today, deduction: "", refund: "", refundTouched: false, reason: "", method: "", fuel: "unknown", tradeIns: {} });

/**
 * 돌려줄 돈: 판매가 − 공제액 − 돌려주는 보상 중고값 (손님은 판매가에서 보상가를 뺀 만큼만 냈으니).
 * 보상 중고를 우리가 가지면 그 값도 손님 몫이라 빼지 않는다.
 */
export function returnRefund(salePrice: number | null | undefined, deduction: string, tradeIns: ReturnTradeIn[], picks: ReturnForm["tradeIns"]): number {
  const back = tradeIns.filter((t) => picks[t.machineId] === "back").reduce((s, t) => s + (t.price || 0), 0);
  return Math.max(0, (salePrice || 0) - (Number(digits(deduction)) || 0) - back);
}

/**
 * 처음 채워 주는 환불액: 손님이 아직 안 낸 돈(원장 잔액)만큼은 돌려줄 돈이 아니라 장부에서만 빠진다.
 * 잔액을 모르면(이름 모름 손님 등) 전액 그대로 둔다.
 */
export const suggestedRefund = (full: number, outstanding: number | null | undefined) =>
  outstanding == null ? full : Math.max(0, full - Math.max(0, outstanding));

/** 돌려준 방법: 세무사 자료가 어느 계정에서 나간 돈인지 알게 */
export const REFUND_METHODS = ["현금", "계좌이체", "카드 취소"];

/** refund = 화면에 보이는 환불액 */
export function returnProblems(f: ReturnForm, tradeIns: ReturnTradeIn[], saleDate: string | null | undefined, refund = 0): string[] {
  const out: string[] = [];
  if (!f.reason.trim()) out.push("반납 사유를 적어 주세요");
  if (!f.date) out.push("반납일을 넣어 주세요");
  else if (saleDate && f.date < saleDate.slice(0, 10)) out.push(`반납일이 판매일(${saleDate.slice(0, 10)})보다 빨라요`);
  if (f.refundTouched && digits(f.refund) === "") out.push("환불액을 넣어 주세요 (안 돌려주면 0)");
  if (refund > 0 && !f.method) out.push("돈을 어떻게 돌려줬는지 골라 주세요");
  for (const t of tradeIns) {
    const a = f.tradeIns[t.machineId];
    if (!a) out.push(`보상 중고 ${t.model}을(를) 돌려줄지 우리가 가질지 골라 주세요`);
    else if (a === "back" && t.status !== "재고중") out.push(`보상 중고 ${t.model}은(는) 이미 재고가 아니라 돌려줄 수 없어요`);
  }
  return out;
}

/** cancel_machine_sale(p)에 넘기는 값 */
export function returnPayload(f: ReturnForm, machineId: string, salePrice: number | null | undefined, tradeIns: ReturnTradeIn[]) {
  const refund = f.refundTouched ? Number(digits(f.refund)) : returnRefund(salePrice, f.deduction, tradeIns, f.tradeIns);
  return {
    machine_id: machineId,
    return_date: f.date,
    refund_amount: refund,
    ...(refund > 0 && f.method ? { refund_method: f.method } : {}),
    deduction: Number(digits(f.deduction)) || 0,
    reason: f.reason.trim(),
    // 모르면 「정리 전」으로 둬서 한 번 확인하게 한다
    fuel_moved: f.fuel !== "no",
    trade_ins: tradeIns.map((t) => ({ machine_id: t.machineId, action: f.tradeIns[t.machineId] })),
  };
}

/** 판매 실적의 「반납」: 기간 안의 판매 취소 건수·환불액·공제액 (환불은 돈이 나간 것, 공제는 반납 때 받은 돈) */
export type ReturnEvent = { event_date: string; price: number | null; deduction: number | null };
export function returnStats<T extends ReturnEvent>(rows: T[], from: string, to: string) {
  const list = rows.filter((r) => r.event_date >= from && r.event_date <= to).sort((a, b) => b.event_date.localeCompare(a.event_date));
  return {
    list,
    count: list.length,
    refund: list.reduce((s, r) => s + (r.price || 0), 0),
    deduction: list.reduce((s, r) => s + (r.deduction || 0), 0),
  };
}
