/**
 * 천년경영 겹침: 장부 전환일 전 거래는 천년경영(신천년) 원장이 장부라,
 * 그 거래를 앱에서 전환일 뒤 날짜로 또 저장하면 고객 원장에 두 번 잡힌다
 * (예: 8/10 천년경영 「중고콤바인」 4,800만원을 12/3 앱에서 판매 처리).
 * 저장 전에 같은 고객 천년경영 매출(줄 하나 또는 그날 합계)에 같은 금액이 있는지 본다.
 * 저장된 뒤의 짝 찾기는 DB의 ledger_mj_overlaps가 같은 규칙으로 한다.
 */
import { ORIGIN_LABEL, SIMILAR_MIN } from "./customerLedger";
import type { SlipPreset } from "./ledgerSlip";

/** 전환일 전 이만큼(일) 안의 천년경영 매출과 견준다 */
export const MJ_OVERLAP_DAYS = 365;
/** 이 금액 아래(공임 10만원처럼 흔한 금액)는 우연히 같을 때가 많아 전환일 전 MJ_SMALL_DAYS일 안만 본다 (DB와 같은 규칙) */
export const MJ_SMALL_AMOUNT = 1_000_000;
export const MJ_SMALL_DAYS = 60;

/** owner: 어느 고객 장부 줄인지 (미수 함께인 가족은 두 장부를 같이 보므로 그날 합계는 장부마다 따로 낸다) */
export type MjSaleLine = { entry_date: string; item_name: string; total_amount: number; owner?: string | null };
export type MjHit = { date: string; names: string; amount: number; kind: "line" | "day" };

/** 비교할 천년경영 기간 [from, to) — to는 전환일 (그날은 빼고) */
export function mjWindow(switchDate: string, days = MJ_OVERLAP_DAYS): [string, string] {
  const t = Date.parse(`${switchDate}T00:00:00Z`);
  return [new Date(t - days * 86_400_000).toISOString().slice(0, 10), switchDate];
}

/**
 * amounts(10만원 이상) 중 하나와 같은 천년경영 매출 줄 또는 그날 매출 합계 (최근 것 먼저).
 * switchDate를 주면 100만원 아래 금액은 전환일 전 60일 안의 것만 본다.
 */
export function mjOverlaps(rows: MjSaleLine[], amounts: number[], min = SIMILAR_MIN, switchDate?: string | null): MjHit[] {
  const want = new Set(amounts.filter((a) => a >= min));
  if (!want.size) return [];
  const smallFrom = switchDate ? mjWindow(switchDate, MJ_SMALL_DAYS)[0] : null;
  const inRange = (amount: number, date: string) => amount >= MJ_SMALL_AMOUNT || !smallFrom || date >= smallFrom;
  const out: MjHit[] = [];
  const days = new Map<string, MjSaleLine[]>();
  for (const r of rows) {
    const amt = Number(r.total_amount) || 0;
    if (want.has(amt) && inRange(amt, r.entry_date)) out.push({ date: r.entry_date, names: r.item_name, amount: amt, kind: "line" });
    const dk = `${r.owner ?? ""}|${r.entry_date}`;
    days.set(dk, [...(days.get(dk) ?? []), r]);
  }
  for (const ls of days.values()) {
    if (ls.length < 2) continue;
    const date = ls[0].entry_date;
    const sum = ls.reduce((s, l) => s + (Number(l.total_amount) || 0), 0);
    // 그날 줄 하나로 이미 맞으면 합계는 따로 안 보인다
    if (want.has(sum) && inRange(sum, date) && !out.some((h) => h.date === date && h.amount === sum)) {
      out.push({ date, names: `${ls[0].item_name} 외 ${ls.length - 1}줄 (그날 합계)`, amount: sum, kind: "day" });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || (a.kind === "line" ? -1 : 1));
}

export const mjHitText = (h: MjHit) => `${h.date} 천년경영 「${h.names}」 ${h.amount.toLocaleString("ko-KR")}원`;

/** ledger_mj_overlaps 한 줄 */
export type OverlapRow = {
  customer_id: string; customer_name: string; origin_type: string; origin_id: string;
  app_date: string; amount: number; app_names: string; mj_date: string; mj_names: string;
  match_kind: "line" | "day"; dismissed: boolean;
};

export const originLabel = (t: string) => ORIGIN_LABEL[t] ?? "원장";

/** 「(−)로 지우기」: 같은 금액 빼기 줄 한 장을 미리 채운다 */
export function overlapMinusPreset(o: Pick<OverlapRow, "origin_type" | "app_date" | "amount" | "app_names" | "mj_date" | "mj_names">): SlipPreset {
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  return {
    lines: [{ name: `겹친 거래 취소 (천년경영 ${md(o.mj_date)})`, spec: o.mj_names.slice(0, 60), qty: 1, price: o.amount, minus: true }],
    memo: `천년경영 ${o.mj_date} 「${o.mj_names}」로 이미 적힌 거래라 앱 ${o.app_date} ${originLabel(o.origin_type)} 「${o.app_names}」 금액을 원장에서 뺌`.slice(0, 300),
  };
}

/** 겹침 하나를 어떻게 푸는 게 좋은지 */
export function overlapAdvice(o: Pick<OverlapRow, "origin_type">): string {
  if (o.origin_type === "machine") return "판매일을 천년경영 날짜로 고치면 원장 줄이 저절로 빠지고 판매 실적·손익 날짜도 맞아요.";
  if (o.origin_type === "slip") return "같은 거래면 고객 거래 원장에서 그 거래 입력을 지우거나 같은 금액을 빼기(−) 줄로 넣어요.";
  return "수리·부품 판매 기록은 그대로 두고, 같은 금액을 빼기(−) 줄로 넣어 원장에서만 지워요.";
}
