/**
 * 원장 줄 고치기 (edit_ledger_line, 0128): 줄마다 무엇을 어디서 고칠 수 있는지, 적은 값에서 바뀐 것만 뽑아 보내기.
 * 천년경영 줄은 그 줄을, CSGM 줄은 그 거래(거래 입력·입금·직접 입력·부품 판매·기계 판매)를 고친다. 수리는 수리 이력 창에서 고친다.
 */
import { isOldBook, type LedgerLine } from "./customerLedger";

export type EditField = "date" | "name" | "spec" | "quantity" | "unit_price" | "total" | "paid" | "discount" | "method" | "pay_note";
export type EditForm = Record<EditField, string>;
export type EditSet = Partial<Record<EditField, string | number | null>>;

/** 이 줄을 이 창에서 못 고치면: 어디서 고치는지 한 줄 */
export function editBlock(l: LedgerLine): string | null {
  if (isOldBook(l)) return "구천년(2025-10-31까지) 기록은 참고용이라 고치지 않아요";
  if (l.kind === "adjust" || l.kind === "carry") return "이월 줄은 직접 못 고쳐요. 잔액이 다르면 「정정」으로 맞는 잔액을 적어 주세요";
  if (l.source === "repair") return "수리에서 온 줄이에요. 수리 이력을 고치면 여기도 바로 바뀌어요";
  if (l.source === "insurance") return "보험수리 청구에서 온 줄이에요. 보험수리에서 「청구 취소」를 하고 다시 청구해 주세요";
  if (l.source === "machine" && l.kind === "payment" && l.name.startsWith("입금")) return "기계를 팔면서 그 자리에서 받은 돈이에요. 금액은 그 기계 판매를 따라가요";
  if (l.source === "machine" && !isMachineSale(l)) return "보상 중고·반납에서 온 줄이에요. 그 기계 화면에서 고쳐 주세요";
  return null;
}
export const isMachineSale = (l: LedgerLine) => l.source === "machine" && l.kind === "sale" && l.name.startsWith("기계 판매");

/** 줄 종류마다 고칠 수 있는 칸 */
export function editFields(l: LedgerLine): EditField[] {
  if (editBlock(l)) return [];
  const pay: EditField[] = l.source === "mjsoft" ? (l.kind === "discount" ? ["date", "discount", "name"] : ["date", "paid", "discount", "name"])
    : l.kind === "discount" ? ["date", "discount", "pay_note"] : ["date", "paid", "method", "pay_note"];
  if (l.kind === "memo") return ["date", "name"];
  if (l.source === "part_sale") return l.kind === "discount" ? ["date", "discount"] : ["date", "quantity", "unit_price"];
  if (l.kind === "payment" || l.kind === "discount") return pay;
  if (l.source === "machine") return ["date", "total"];
  if (l.source === "manual") return ["date", "name", "total"];
  return ["date", "name", "spec", "quantity", "unit_price", "total"];
}

const str = (v: number | null | undefined) => (v == null ? "" : String(v));
/** extra: 입금 방법·메모는 원장 줄에 없어 따로 읽어 온다 */
export const editForm = (l: LedgerLine, extra: { method?: string | null; note?: string | null } = {}): EditForm => ({
  date: l.date, name: l.name, spec: l.spec ?? "", quantity: str(l.qty), unit_price: str(l.unitPrice), total: str(l.total), paid: str(l.paid), discount: str(l.discount),
  method: extra.method ?? "", pay_note: extra.note ?? "",
});

const NUM: ReadonlySet<EditField> = new Set(["quantity", "unit_price", "total", "paid", "discount"]);
export const toNum = (v: string): number | null => { const t = v.replace(/[,\s]/g, "").replace(/^−/, "-"); return t === "" || t === "-" || !Number.isFinite(Number(t)) ? null : Number(t); };

/** 한 칸을 바꾼다. 수량·단가를 바꾸면 금액도 따라 바뀐다 (금액은 그 뒤에 따로 고쳐도 된다) */
export function changeField(f: EditForm, k: EditField, v: string): EditForm {
  const n = { ...f, [k]: v };
  if (k === "quantity" || k === "unit_price") {
    const price = toNum(n.unit_price);
    if (price != null) n.total = String(Math.round((toNum(n.quantity) ?? 1) * price));
  }
  return n;
}

/** 바뀐 칸만. 수량·단가·금액은 셋이 맞물려 있어서 하나라도 바뀌면 같이 보낸다 */
export function editSet(l: LedgerLine, from: EditForm, to: EditForm): EditSet {
  const out: EditSet = {}, fields = editFields(l);
  const val = (f: EditForm, k: EditField) => (NUM.has(k) ? toNum(f[k]) : f[k].trim());
  for (const k of fields) if (val(from, k) !== val(to, k)) out[k] = val(to, k);
  const trio = (["quantity", "unit_price", "total"] as const).filter((k) => fields.includes(k));
  if (trio.length === 3 && trio.some((k) => k in out)) for (const k of trio) out[k] = val(to, k);
  return out;
}

/** 저장할 수 없으면 까닭. min·max: 그 장부에 적을 수 있는 날짜 */
export function editProblem(l: LedgerLine, f: EditForm, range: { min: string | null; max: string }): string | null {
  const fields = editFields(l), has = (k: EditField) => fields.includes(k);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return "날짜를 적어 주세요";
  if (f.date !== l.date && ((range.min && f.date < range.min) || f.date > range.max)) return `날짜는 ${range.min ?? ""}~${range.max} 사이로 적어 주세요`;
  if (has("name") && !f.name.trim()) return "품목 이름을 적어 주세요";
  for (const k of ["unit_price", "total"] as const) if (has(k) && (toNum(f[k]) == null || !Number.isInteger(toNum(f[k])))) return k === "total" ? "금액을 적어 주세요" : "단가를 적어 주세요 (모르면 0)";
  if (has("quantity") && f.quantity.trim() !== "" && !toNum(f.quantity)) return "수량을 확인해 주세요. 없던 거래면 「지우기」를 눌러 주세요";
  if (l.source === "part_sale" && l.kind === "sale" && !((toNum(f.quantity) ?? 0) >= 1 && Number.isInteger(toNum(f.quantity)))) return "수량을 1개 이상으로 적어 주세요";
  if ((l.source === "manual" || l.source === "machine") && (toNum(f.total) ?? 0) <= 0) return "금액을 적어 주세요. 없던 거래면 「지우기」를 눌러 주세요";
  if (has("paid") || has("discount")) {
    const paid = has("paid") ? toNum(f.paid) ?? 0 : 0, dis = has("discount") ? toNum(f.discount) ?? 0 : 0;
    if (paid < 0 || dis < 0 || !Number.isInteger(paid) || !Number.isInteger(dis)) return "금액을 확인해 주세요";
    if (paid + dis === 0 && l.source !== "part_sale") return "금액을 적어 주세요. 없던 입금이면 「지우기」를 눌러 주세요";
  }
  return null;
}

/** 고치면 원장 말고 또 바뀌는 것 */
export function editNotes(l: LedgerLine, set: EditSet): string[] {
  const out: string[] = [];
  if (l.source === "app" && "date" in set) out.push("날짜는 같이 넣은 거래 입력 전표 전체와 그때 받은 돈까지 바뀌어요");
  if (l.source === "app_pay" && ("date" in set || "method" in set)) out.push("한 번에 넣은 입금전표면 할인 줄의 날짜도 같이 바뀌어요");
  if (l.source === "part_sale" && "date" in set) out.push("이 판매의 다른 부품과 그때 받은 돈도 날짜가 같이 바뀌어요");
  if (l.source === "machine") out.push("기계 상세의 판매가·판매일도 같이 바뀌어요");
  if ("quantity" in set && l.code && (l.source === "app" || l.source === "part_sale") && Number(set.quantity) !== l.qty) out.push("부품 재고도 바뀐 수량만큼 맞춰져요");
  return out;
}

export type EditResult = {
  edit_id?: string; dry?: boolean; before: number; after: number; amount: number; ask: boolean;
  carry: { date: string; before: number; after: number; how: "already" | "adjusted" | "ask" }[];
};

/** 기록 창·「고침」 표시용: 고치기 전 → 뒤 (바뀐 칸만) */
type Snap = Partial<Record<"date" | "name" | "spec" | "quantity" | "unit_price" | "total" | "paid" | "discount" | "method" | "note", string | number | null>>;
const SNAP_LABEL: [keyof Snap, string][] = [["date", "날짜"], ["name", "품목"], ["spec", "규격"], ["quantity", "수량"], ["unit_price", "단가"], ["total", "금액"], ["paid", "입금"], ["discount", "할인"], ["method", "방법"], ["note", "메모"]];
export function editChanges(before: Snap | null | undefined, after: Snap | null | undefined): string[] {
  if (!before || !after) return [];
  const show = (v: string | number | null | undefined) => (v == null || v === "" ? "없음" : typeof v === "number" ? v.toLocaleString("ko-KR") : v);
  return SNAP_LABEL.filter(([k]) => (before[k] ?? null) !== (after[k] ?? null)).map(([k, label]) => `${label} ${show(before[k])} → ${show(after[k])}`);
}
