/**
 * 보상 중고 잇기 (DB 0131): 중고를 먼저 받고 새 기계를 나중에 팔거나, 판 뒤에 중고를 받아도 두 기록을 하나로 잇는다.
 * 고를 것은 trade_link_options(고객), 저장은 sell_machine(mode 'taken') · trade_in_machine(sale_id) · link_trade_in.
 */
export type SaleOption = { sale_id: string | null; machine_id: string; model: string; serial: string | null; type: string | null; date: string; price: number | null; trade_ins: { trade_in_id: string; model: string; price: number | null }[] };
export type TakenOption = { trade_in_id: string | null; machine_id: string; model: string; serial: string | null; status: string | null; date: string; price: number | null };
export type LinkOptions = { sales: SaleOption[]; trade_ins: TakenOption[] };
export type LinkPreview = { trade_in_id: string; machine_id: string; before: number | null; after: number | null; ledger_date: string | null; switch_date: string; dry?: boolean };

/** 목록에서 고른 것을 가리키는 글자 (중고 입고로 넣은 재고·앱 이전 판매는 아직 이력이 없어서 기계 id로) */
export const takenKey = (t: Pick<TakenOption, "trade_in_id" | "machine_id">) => t.trade_in_id ? `h:${t.trade_in_id}` : `m:${t.machine_id}`;
export const saleKey = (s: Pick<SaleOption, "sale_id" | "machine_id">) => s.sale_id ? `h:${s.sale_id}` : `m:${s.machine_id}`;
const idOf = (key: string, kind: "h" | "m") => key.startsWith(`${kind}:`) ? key.slice(2) : null;
export const takenParams = (key: string) => ({ trade_in_id: idOf(key, "h"), machine_id: idOf(key, "m") });
export const saleParams = (key: string) => ({ sale_id: idOf(key, "h"), sale_machine_id: idOf(key, "m") });

/** 적어 둔 인수가를 보상가 칸에 넣을 글자. 0원·1원은 값을 안 정하고 넣은 자리라 비워 둔다 */
export const priceText = (n: number | null | undefined) => (n && n > 1 ? String(n) : "");

/** 「6월 1일」, 올해가 아니면 「2025년 6월 1일」 */
export const dayText = (d: string, today: string) => {
  const [y, m, dd] = d.split("-");
  return `${y === today.slice(0, 4) ? "" : `${y}년 `}${Number(m)}월 ${Number(dd)}일`;
};

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** 판매 창에서 먼저 권할 중고: 판매일 앞뒤 1년 안에 받은 것 (오래된 것은 목록에서만) */
export const suggestTaken = (list: TakenOption[], saleDate: string): TakenOption[] =>
  list.filter((t) => Math.abs(days(t.date, saleDate)) <= 366).sort((a, b) => Math.abs(days(a.date, saleDate)) - Math.abs(days(b.date, saleDate)));

/** 잇거나 떼면 거래 원장이 어떻게 되는지 (미리보기 결과로) */
export function linkNotes(p: LinkPreview, act: "link" | "unlink", price: number): string[] {
  if (act === "unlink") {
    return [
      "중고는 재고에 그대로 있고, 판매와 이은 것만 풀려요",
      ...(p.before != null && p.before === p.after ? ["거래 원장 잔액은 안 바뀌어요"] : ["원장에서 「보상 중고 (대물)」 줄이 빠져서 그만큼 받을 돈이 늘어요"]),
    ];
  }
  if (!price) return ["쳐 준 값이 0원이라 손님이 낼 돈은 그대로예요"];
  return p.ledger_date
    ? [`거래 원장 ${p.ledger_date}에 「보상 중고 (대물)」로 적혀서 그만큼 받을 돈이 줄어요`]
    : [`장부 전환일(${p.switch_date}) 전 거래라 거래 원장은 안 바뀌어요. 그때 장부는 천년경영이에요`];
}
