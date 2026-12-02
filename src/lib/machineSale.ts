/**
 * 판매 처리 창(MachineSaleDialog)의 계산: 빠진 것 찾기와 sell_machine에 넘길 값.
 * 구매자는 기존 고객 / 새 고객(연락처 몰라도 됨) / 이름 모름, 중고기계면 전 주인·면세유, 보상으로 받은 손님 기계는 중고 재고로.
 */
import { isYanmar } from "./machineValidation";
import type { FuelCardStatus } from "./usedMachines";

export type BuyerMode = "existing" | "new" | "unknown";
export type SaleForm = {
  buyerMode: BuyerMode;
  customerId: string; customerLabel: string;
  newName: string; newPhone: string; newAddress: string;
  unknownName: string;
  price: string; date: string; notes: string;
  /** 중고 매물이 있는 기계만 */
  prevOwner: { name: string; phone: string; fuel: FuelCardStatus; register: boolean; linked: boolean } | null;
  tradeIn: { on: boolean; mode: "existing" | "new"; machineId: string; model: string; manufacturer: string; classification: string; serial: string; price: string };
};

export const emptySaleForm = (today: string, price = ""): SaleForm => ({
  buyerMode: "existing", customerId: "", customerLabel: "", newName: "", newPhone: "", newAddress: "", unknownName: "",
  price, date: today, notes: "", prevOwner: null,
  tradeIn: { on: false, mode: "new", machineId: "", model: "", manufacturer: "얀마", classification: "농업용트랙터", serial: "", price: "" },
});

const digits = (s: string) => s.replace(/[^\d]/g, "");

/** 저장 전에 빠진 것 (고칠 순서대로) */
export function saleProblems(f: SaleForm, linkOnly = false): string[] {
  const out: string[] = [];
  if (f.buyerMode === "existing" && !f.customerId) out.push("구매자(고객)를 골라 주세요");
  if (f.buyerMode === "new" && !f.newName.trim()) out.push("새 고객 이름을 적어 주세요");
  if (f.buyerMode === "unknown" && linkOnly) out.push("고객 연결은 고객을 골라야 해요");
  if (!linkOnly) {
    if (digits(f.price) === "") out.push("판매가를 넣어 주세요");
    if (!f.date) out.push("판매일을 넣어 주세요");
  }
  const t = f.tradeIn;
  if (!linkOnly && t.on) {
    if (t.mode === "existing") {
      if (f.buyerMode !== "existing") out.push("구매자 기계에서 고르려면 기존 고객을 골라 주세요");
      else if (!t.machineId) out.push("보상으로 받을 손님 기계를 골라 주세요");
    } else {
      if (!t.model.trim()) out.push("보상 중고 모델명을 적어 주세요");
      if (isYanmar(t.manufacturer) && !t.serial.trim()) out.push("얀마 보상 중고는 제조번호를 적어 주세요");
    }
    if (digits(t.price) === "") out.push("보상가(매입가)를 넣어 주세요");
  }
  return out;
}

/** sell_machine(p)에 넘기는 값 */
export function salePayload(f: SaleForm, machineId: string, linkOnly = false) {
  const buyer =
    f.buyerMode === "existing" ? { mode: "existing", customer_id: f.customerId }
    : f.buyerMode === "new" ? { mode: "new", name: f.newName.trim(), phone: f.newPhone.trim(), address: f.newAddress.trim() || null }
    : { mode: "unknown", name: f.unknownName.trim() || null };
  return {
    machine_id: machineId,
    link_only: linkOnly,
    buyer,
    sale_price: linkOnly ? null : Number(digits(f.price)),
    sale_date: f.date,
    notes: f.notes.trim() || null,
    prev_owner: f.prevOwner
      ? { name: f.prevOwner.name.trim() || null, phone: f.prevOwner.phone.trim() || null, fuel_card_status: f.prevOwner.fuel, register: f.prevOwner.register && !f.prevOwner.linked }
      : null,
    trade_in: !linkOnly && f.tradeIn.on
      ? f.tradeIn.mode === "existing"
        ? { mode: "existing", machine_id: f.tradeIn.machineId, price: Number(digits(f.tradeIn.price)) }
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
  const trade = !linkOnly && f.tradeIn.on ? ` · 보상 중고${f.tradeIn.mode === "new" && f.tradeIn.model ? ` ${f.tradeIn.model.trim().toUpperCase()}` : ""} 재고 등록` : "";
  return head + trade;
}
