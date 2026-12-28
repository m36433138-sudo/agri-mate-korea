/**
 * 거래 원장 고치기: 고른 거래를 다른 고객 장부로 옮기기(move_ledger_lines), 잘못 넣은 거래 지우기(delete_ledger_lines), 빼기(−) 거래 남기기.
 * 줄 하나의 날짜·수량·금액 고치기는 ledgerEdit.ts.
 * 천년경영 줄은 한 줄씩, CSGM 거래(기계 판매·수리·부품 판매·거래 입력)는 거래째 옮기고 지운다 — 원장 줄은 그 거래를 따라온다.
 */
import type { LedgerLine } from "./customerLedger";
import { isOldBook, lineDelta } from "./customerLedger";
import type { SlipPreset } from "./ledgerSlip";

export type MoveItem = {
  id: string;
  date: string;
  lines: LedgerLine[];
  /** 잔액에 더해져 있는 만큼 (입금은 음수) */
  amount: number;
  /** 옮기거나 지울 수 없는 까닭 */
  blocked: string | null;
};

/** 옮길 수 없는 줄이면 까닭 */
export function moveBlock(l: LedgerLine): string | null {
  if (isOldBook(l)) return "구천년 기록은 참고용이라 옮기지 않아요";
  if (l.source === "insurance") return "보험수리 청구는 옮기지 않아요. 보험수리에서 「청구 취소」를 하고 맞는 분께 다시 청구해 주세요";
  return null;
}

/** 원장 줄 → 옮기는 단위. 화면에서만 만든 줄(이월 조정)과 전기이월은 뺀다 */
export function moveItems(lines: LedgerLine[]): MoveItem[] {
  const map = new Map<string, MoveItem>();
  for (const l of lines) {
    if (l.kind === "adjust" || l.kind === "carry") continue;
    const id = l.source === "mjsoft" ? l.key : l.group;
    const it = map.get(id) ?? { id, date: l.date, lines: [], amount: 0, blocked: moveBlock(l) };
    it.lines.push(l);
    it.amount += lineDelta(l);
    map.set(id, it);
  }
  return [...map.values()];
}

/** 지울 수 없는 줄이면 까닭. 천년경영에서 온 줄도 지운다 (다시 가져와도 지운 채로 이어진다, 0128) */
export const deleteBlock = (l: LedgerLine): string | null => (isOldBook(l) ? "구천년 기록은 참고용이라 지우지 않아요"
  : l.source === "insurance" ? "보험수리 청구는 보험수리에서 「청구 취소」로 빼요" : null);
export const deleteItems = (lines: LedgerLine[]): MoveItem[] => moveItems(lines).map((i) => ({ ...i, blocked: deleteBlock(i.lines[0]) }));

/** 고른 거래의 원장 줄 번호 (move_ledger_lines · delete_ledger_lines keys) */
export const moveKeys = (items: MoveItem[]) => items.flatMap((i) => i.lines.map((l) => l.key));

export const moveItemTitle = (i: MoveItem) => {
  const first = i.lines.find((l) => l.kind === "sale") ?? i.lines[0];
  return i.lines.length > 1 ? `${first.name} 외 ${i.lines.length - 1}줄` : first.name;
};

export type MoveCarry = { side: "from" | "to"; date: string; before: number; after: number; how: "already" | "adjusted" | "ask" };
export type MoveResult = {
  move_id?: string; amount: number; line_count: number; dry?: boolean; ask: boolean; carry: MoveCarry[];
  from: { before: number; after: number }; to: { before: number; after: number };
  /** 기계 판매에 딸려 같이 옮겨지는 것 (작업기·보상 중고·반납) */
  together?: string[];
};

/** delete_ledger_lines 결과. act: stock 재고로 · sold 다시 판 상태로 · back 받기 전 손님 기계로 · unlink 보상 중고 잇기만 풀림 · kept 그대로 */
export type DeleteResult = {
  delete_id?: string; line_count: number; dry?: boolean;
  /** 구매자를 모르는 판매면 null */
  before: number | null; after: number | null;
  together: { label: string; amount: number }[];
  /** 천년경영 줄을 지울 때 그 뒤 전기이월 */
  carry?: Pick<MoveCarry, "date" | "before" | "after" | "how">[]; ask?: boolean;
  machines: { machine_id: string; model: string | null; serial: string | null; status: string | null; act: "stock" | "sold" | "back" | "kept" | "unlink" }[];
};
const ACT_TEXT = { stock: "재고로 돌아가요", sold: "다시 판 상태가 돼요 (반납만 없던 일로)", back: "받기 전처럼 손님 기계로 돌아가요",
  unlink: "재고 그대로예요. 이 판매의 보상 중고로 이은 것만 풀려요" } as const;
export const machineActText = (m: DeleteResult["machines"][number]) =>
  `${m.model ?? "기계"} — ${m.act === "kept" ? (m.status === "재고중" ? "지금처럼 재고에 그대로 있어요" : "기계 정보는 지금 그대로 둬요") : ACT_TEXT[m.act]}`;

/** 거래를 지우면 원장 말고 또 무엇이 바뀌는지 */
export function deleteNotes(items: MoveItem[]): string[] {
  const has = (s: LedgerLine["source"]) => items.some((i) => i.lines[0].source === s);
  const out: string[] = [];
  if (has("repair")) out.push("수리 이력에서도 지워지고, 쓴 부품은 재고로 돌아가요");
  if (has("part_sale")) out.push("부품 판매에서도 지워지고, 판 부품은 재고로 돌아가요");
  if (items.some((i) => i.lines[0].source === "app" && i.lines.some((l) => l.code))) out.push("거래 입력으로 뺀 부품은 재고로 돌아가요");
  return out;
}

export type CarryAct = "move" | "edit" | "delete";
const ACT = {
  move: { before: "옮기기 전", done: "옮긴", too: "옮겨", ask: "옮겼나요", yes: "옮겼어요", rest: "거래 줄만 맞는 분 장부로 가요" },
  edit: { before: "고치기 전", done: "고친", too: "고쳐", ask: "고쳤나요", yes: "고쳤어요", rest: "거래 줄만 맞게 바뀌어요" },
  delete: { before: "지우기 전", done: "지운", too: "지워", ask: "지웠나요", yes: "지웠어요", rest: "거래 줄만 없어져요" },
} as const;
/** 전기이월 때문에 잔액이 왜 이렇게 되는지 한 줄로 */
export function carryNote(r: { carry?: Pick<MoveCarry, "how">[]; ask?: boolean }, act: CarryAct = "move"): string | null {
  const t = ACT[act];
  if (r.ask) return null;
  if (r.carry?.some((c) => c.how === "adjusted")) return `천년경영 이월에는 아직 ${t.before} 금액이 들어 있어서, 그 뒤 이월도 같이 고쳐요. 천년경영에서도 ${t.too} 주세요.`;
  if (r.carry?.some((c) => c.how === "already")) return `천년경영에서는 이미 ${t.done} 거래라 잔액은 그대로예요. ${t.rest}.`;
  return null;
}
/** 이월만으로 알 수 없을 때 묻는 말 */
export const carryAsk = (act: CarryAct) => ({ question: `천년경영에서도 이 거래를 이미 ${ACT[act].ask}? 그 뒤에 가져온 이월 금액만으로는 알 수 없어요.`, yes: `네, 이미 ${ACT[act].yes}` });
/** 천년경영 줄을 고치거나 지울 때 늘 알려 줄 것 */
export const mjKeepNote = (act: "edit" | "delete") => `천년경영에서 온 줄이에요. 천년경영 원장을 다시 올려도 ${ACT[act].done} 대로 이어져요. 천년경영에서도 ${ACT[act].too} 두면 가장 깔끔해요.`;

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
/** 7/27 또는 7/27~9/21 */
export const dayRange = (a: string | null, b: string | null) => (!a ? "" : !b || a === b ? md(a) : `${md(a)}~${md(b)}`);

/** 잘못 올린 천년경영 매출 줄 → 거래 입력(빼기 줄) 채우기. 부품이어도 재고는 건드리지 않는다 (천년경영 줄은 재고를 뺀 적이 없다) */
export function wrongPreset(lines: LedgerLine[]): SlipPreset | null {
  const sales = lines.filter((l) => l.source === "mjsoft" && !isOldBook(l) && l.kind === "sale" && l.total !== 0);
  if (!sales.length) return null;
  const days = [...new Set(sales.map((l) => l.date))].sort();
  return {
    lines: sales.map((l) => {
      const qty = Math.abs(l.qty ?? 1);
      const exact = qty > 0 && Math.round(qty * l.unitPrice) === Math.abs(l.total);
      return { name: l.name, spec: l.spec ?? undefined, qty: exact ? qty : 1, price: exact ? l.unitPrice : Math.abs(l.total), minus: l.total > 0 };
    }),
    memo: `잘못 올린 거래 빼기 (${days.map(md).join("·")})`,
  };
}

/** 잔액 정정: 지금 잔액을 맞는 잔액으로 바꾸는 까닭 */
export type FixReason = "paid" | "discount" | "wrong" | "other" | "missing" | "refund";
export const FIX_REASONS: { id: FixReason; label: string; hint: string; down: boolean }[] = [
  { id: "paid", label: "돈을 받았어요", hint: "입금으로 적어요", down: true },
  { id: "discount", label: "깎아 줬어요", hint: "할인으로 적어요", down: true },
  { id: "wrong", label: "잘못·두 번 올렸어요", hint: "빼기(−) 거래로 적어요", down: true },
  { id: "other", label: "다른 분 거래예요", hint: "그분 장부로 옮겨요", down: true },
  { id: "missing", label: "빠진 거래가 있어요", hint: "거래로 더해요", down: false },
  { id: "refund", label: "돈을 돌려줬어요", hint: "환불 지급으로 적어요", down: false },
];
/** 잔액이 줄어야 하면 줄이는 까닭만, 늘어야 하면 늘리는 까닭만 */
export const fixReasons = (diff: number) => FIX_REASONS.filter((r) => (diff < 0 ? r.down : diff > 0 ? !r.down : false));

export type FixInput = { customerId: string; diff: number; reason: FixReason; date: string; method: string; item: string; memo: string };
export type FixCall = { rpc: "record_customer_payment" | "post_ledger_slip"; p: Record<string, unknown> };

/** 저장할 전표. 빠진 것이 있으면 문장으로 알려 준다 */
export function fixCall(f: FixInput): FixCall | string {
  const amount = Math.abs(Math.round(f.diff));
  if (!amount) return "맞는 잔액을 적어 주세요";
  if (!fixReasons(f.diff).some((r) => r.id === f.reason)) return "왜 다른지 골라 주세요";
  if (f.reason === "other") return "옮길 거래를 골라 주세요";
  if (f.reason === "paid") return { rpc: "record_customer_payment", p: { customer_id: f.customerId, amount, discount: 0, method: f.method, paid_date: f.date, note: f.memo } };
  if (f.reason === "discount") return { rpc: "record_customer_payment", p: { customer_id: f.customerId, amount: 0, discount: amount, paid_date: f.date, note: f.memo } };
  if (f.reason === "missing" && !f.item.trim()) return "무슨 거래인지 적어 주세요 (예: 엔진오일 교환)";
  const name = f.reason === "refund" ? `환불 지급${f.method ? `(${f.method})` : ""}` : f.item.trim() || "잘못 올린 거래 빼기";
  return { rpc: "post_ledger_slip", p: { customer_id: f.customerId, entry_date: f.date, memo: f.memo, paid: 0, refund: 0, method: f.method,
    lines: [{ name, spec: "", qty: f.reason === "wrong" ? -1 : 1, unit_price: amount, part_code: null }] } };
}

/** 장부 전환일 바꾸기 미리보기 (ledger_switch_preview) */
export type SwitchPreview = {
  switch_date: string; date: string; mj_last: string | null; mj_lines: number; deposits: number;
  now?: { customers: number; outstanding: number }; after?: { customers: number; outstanding: number };
  change_count?: number;
  changes?: { id: string; name: string; now: number; after: number }[];
  dropped?: { id: string; name: string; date: string; type: string; amount: number; label: string; lines: number }[];
};
export const DROP_TYPE: Record<string, string> = { repair: "수리", part_sale: "부품 판매", machine: "기계 판매", slip: "거래 입력", manual: "직접 입력", payment: "입금" };

/** 천년경영 마지막 날까지 장부로 쓰려면 전환일은 그 다음 날 */
export const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** 올린 천년경영이 전환일을 넘겨서, 그 뒤 거래가 비교용으로만 남아 있는지 */
export const mjAhead = (switchDate: string | null | undefined, mjLast: string | null | undefined) => !!switchDate && !!mjLast && mjLast >= switchDate;
