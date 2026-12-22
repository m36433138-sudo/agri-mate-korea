/** 매출 계산서의 고객 추천 (migration 0121 tax_customer_hints). 확실한지는 DB가 정하고, 여기서는 까닭을 말로 바꾼다 */
export type HintLevel = "sure" | "likely" | "check" | "none";
export type HintVia = "known" | "name" | "part" | "ceo" | "deposit" | "amount";
export type HintCand = { id: string; name: string; address: string | null; via: HintVia[]; active: number; same: number; deposits: number; deposit_on: string | null; sale_on: string | null; pay_on: string | null };
export type CustomerHint = { name: string; no: string | null; ceo: string | null; n: number; total: number; pick: string | null; level: HintLevel; cands: HintCand[]; invoices: { id: string; on: string; total: number; modified: boolean }[] };

export const LEVEL_LABEL: Record<HintLevel, string> = { sure: "확실함", likely: "추천", check: "골라 주세요", none: "후보 없음" };
export const hintKey = (h: Pick<CustomerHint, "name" | "no">) => `${h.name}|${h.no ?? ""}`;
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** 「이름이 같아요 · 8/17 이 이름 입금이 원장에 있어요」 */
export function candReason(c: HintCand): string {
  const out: string[] = [];
  if (c.via.includes("known")) out.push("전에 이 고객으로 정했어요");
  if (c.via.includes("name")) out.push("이름이 같아요");
  else if (c.via.includes("part")) out.push("고객 이름에 들어 있어요");
  else if (c.via.includes("ceo")) out.push("대표자 이름이에요");
  if (c.deposit_on) out.push(`${md(c.deposit_on)} 이 이름으로 온 입금이 이 고객 원장에 있어요`);
  if (c.sale_on) out.push(`${md(c.sale_on)} 같은 금액 매출`);
  if (c.pay_on) out.push(`${md(c.pay_on)} 같은 금액 입금`);
  if (!c.deposit_on && !c.sale_on && !c.pay_on) out.push(c.active ? "그 무렵 거래가 있어요" : "가까운 거래는 없어요");
  return out.join(" · ");
}

/** 저장할 짝 [{invoice, customer}] */
export const pickRows = (hints: CustomerHint[], customerOf: (h: CustomerHint) => string | null | undefined) =>
  hints.flatMap((h) => { const customer = customerOf(h); return customer ? h.invoices.map((i) => ({ invoice: i.id, customer })) : []; });
