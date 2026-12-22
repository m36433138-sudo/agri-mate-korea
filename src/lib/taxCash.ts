/**
 * 통장 입금·출금 ↔ 세금계산서 (migration 0121 tax_cash_match).
 * DB는 거래마다 상대를 찾고 상대별 계산서를 준다. 여기서 금액을 맞춰 「계산서 있음 · 금액 다름 · 없음 · 필요 없음」을 정한다.
 * 보여 주기만 하고 아무것도 저장하거나 승인하지 않는다.
 */
import { bizDigits } from "./hometaxExcel";

export type CashSide = "in" | "out";
export type CashInvoice = { id: string; on: string; total: number; type: string; name: string };
export type CashParty = { key: string; side: CashSide; name: string; customer_id: string | null; vendor_id: string | null; invoices: CashInvoice[] };
export type CashRawTx = { id: string; side: CashSide; on: string; amount: number; name: string | null; desc: string | null; key: string; how: "matched" | "name" | "cut" | "ledger" | "none"; many: boolean; staff: boolean; own: boolean };
export type CashRaw = { parties: CashParty[]; txs: CashRawTx[] };

export type CashState = "ok" | "diff" | "none" | "skip";
export type CashTx = CashRawTx & { state: CashState; /** 필요 없음일 때 까닭 */ why: string | null; invoices: CashInvoice[] };
export const CASH_LABEL: Record<CashState, string> = { ok: "계산서 있음", diff: "계산서 금액 다름", none: "계산서 없음", skip: "계산서 필요 없음" };

/** 계산서를 주고받지 않는 거래. 계산서가 있는 상대로 확인된 거래에는 쓰지 않는다 */
const SKIP: [RegExp, string][] = [
  [/국세|지방세|세무서|지방소득세|부가세|원천세|사회보험|국민연금|건강보험|고용보험|산재보험/, "세금·4대보험"],
  [/대출|여신|융자|이자|캐피탈|대부|신용보증/, "대출·이자"],
  [/카드|^(NH|BC|KB|[가-힣])\d{8,}/, "카드"],
  [/보험|손보|화재|삼성화|생명/, "보험"],
  [/상품권/, "상품권"],
  [/퇴직금|급여|상여|월급/, "급여"],
  [/근조|축의|부의|조의|후원|기부/, "경조·기부"],
  [/CD현금|현금입금|현금지급/, "현금"],
];
export function skipReason(t: Pick<CashRawTx, "side" | "name" | "desc" | "how" | "staff" | "own">): string | null {
  if (t.own) return "우리 통장끼리";
  if (t.how !== "none") return null;
  if (t.staff && t.side === "out") return "직원";
  return SKIP.find(([re]) => re.test(t.name ?? "") || re.test(t.desc ?? ""))?.[1] ?? null;
}

const day = (s: string) => Date.parse(s) / 86400_000;
const gap = (a: { on: string }, b: { on: string }) => Math.abs(day(a.on) - day(b.on));
const byDate = (a: { on: string; id: string }, b: { on: string; id: string }) => a.on.localeCompare(b.on) || a.id.localeCompare(b.id);
const NEAR = 120, RUN = 12;

/** 취소한 계산서(−)와 그 원본(+)은 서로 지운다 */
export function liveInvoices(rows: CashInvoice[]): CashInvoice[] {
  const plus = rows.filter((r) => r.total > 0).sort(byDate), minus: CashInvoice[] = [];
  for (const m of rows.filter((r) => r.total < 0).sort(byDate)) {
    const same = plus.filter((p) => p.total === -m.total).sort((a, b) => Number(a.on > m.on) - Number(b.on > m.on) || gap(a, m) - gap(b, m))[0];
    if (same) plus.splice(plus.indexOf(same), 1); else minus.push(m);
  }
  return [...plus, ...minus].sort(byDate);
}

/** 이어지는 몇 건의 합이 딱 맞는 묶음. 여러 개면 기준 날짜와 가장 가까운 것 */
function findRun<T extends { on: string }>(rows: T[], amountOf: (r: T) => number, want: number, at: { on: string }): T[] | null {
  let best: T[] | null = null;
  for (let i = 0; i < rows.length; i++) {
    let sum = 0;
    for (let j = i; j < rows.length && j < i + RUN; j++) {
      if (amountOf(rows[j]) <= 0 || gap(rows[j], at) > NEAR) break;
      sum += amountOf(rows[j]);
      if (sum > want) break;
      if (sum === want && j > i) { const run = rows.slice(i, j + 1); if (!best || gap(run[run.length - 1], at) < gap(best[best.length - 1], at)) best = run; break; }
    }
  }
  return best;
}

export type CashResult = { txs: CashTx[]; byTx: Map<string, CashTx>; /** 계산서 → 돈이 오간 거래 */ paid: Map<string, CashTx[]>; parties: Map<string, CashParty> };
const partyKey = (side: CashSide, key: string) => `${side}|${key}`;

export function matchCash(raw: CashRaw): CashResult {
  const parties = new Map(raw.parties.map((p) => [partyKey(p.side, p.key), { ...p, invoices: p.invoices.map((i) => ({ ...i, total: Number(i.total) })) }]));
  const txs = raw.txs.map((t): CashTx => { const why = skipReason(t); return { ...t, amount: Number(t.amount), why, state: why ? "skip" : "none", invoices: [] }; });
  const paid = new Map<string, CashTx[]>();
  const groups = new Map<string, CashTx[]>();
  for (const t of txs) if (t.state !== "skip" && t.how !== "none") { const k = partyKey(t.side, t.key); groups.set(k, [...(groups.get(k) ?? []), t]); }
  for (const [k, list] of groups) {
    let left = liveInvoices(parties.get(k)?.invoices ?? []), rest = [...list].sort(byDate);
    const pair = (ts: CashTx[], is: CashInvoice[]) => {
      for (const t of ts) { t.state = "ok"; t.invoices = is; }
      for (const i of is) paid.set(i.id, ts);
      left = left.filter((i) => !is.includes(i)); rest = rest.filter((t) => !ts.includes(t));
    };
    // 1) 같은 금액 하나씩: 날짜가 가까운 짝부터
    const same = rest.flatMap((t) => left.filter((i) => i.total === t.amount && gap(i, t) <= NEAR).map((i) => ({ t, i, d: gap(i, t) }))).sort((a, b) => a.d - b.d);
    for (const { t, i } of same) if (rest.includes(t) && left.includes(i)) pair([t], [i]);
    // 2) 여러 계산서를 한 번에 낸 것 → 3) 계산서 하나를 나눠 낸 것
    for (const t of [...rest]) { const run = findRun(left, (i) => i.total, t.amount, t); if (run) pair([t], run); }
    for (const i of [...left]) { const run = i.total > 0 ? findRun(rest, (t) => t.amount, i.total, i) : null; if (run) pair(run, [i]); }
    // 4) 남은 계산서 합계가 있는 동안은 「금액 다름」, 다 쓰고 나면 「없음」
    let budget = left.reduce((s, i) => s + i.total, 0);
    for (const t of rest) { if (budget > 0) { t.state = "diff"; t.invoices = left; } budget -= t.amount; }
  }
  return { txs, byTx: new Map(txs.map((t) => [t.id, t])), paid, parties };
}

/** 그해 거래를 볼 때 앞뒤로 같이 읽을 기간 (연말·연초에 걸친 계산서) */
export const cashWindow = (year: number): [string, string] => [`${year - 1}-11-01`, `${year}-12-31`];

export type PartyState = "match" | "short" | "over" | "none";
export const PARTY_LABEL: Record<CashSide, Record<PartyState, string>> = {
  in: { match: "맞음", short: "계산서 부족", over: "입금 적음", none: "계산서 없음" },
  out: { match: "맞음", short: "계산서 부족", over: "출금 적음", none: "계산서 없음" },
};
/** diff = 통장 − 계산서 */
export type PartyLine = { key: string; name: string; customer_id: string | null; vendor_id: string | null; txs: CashTx[]; invoices: CashInvoice[]; cash: number; invoiced: number; diff: number; state: PartyState };

/** 기간 안에서 거래처별로 통장 합계와 계산서 합계를 나란히. 계산서가 필요 없는 거래는 뺀다 */
export function cashParties(r: CashResult, side: CashSide, from: string, to: string): PartyLine[] {
  const inside = (x: { on: string }) => x.on >= from && x.on <= to;
  const m = new Map<string, PartyLine>();
  const line = (key: string, name: string): PartyLine => {
    const p = r.parties.get(partyKey(side, key)), l = m.get(key) ?? { key, name: p?.name ?? name, customer_id: p?.customer_id ?? null, vendor_id: p?.vendor_id ?? null, txs: [], invoices: [], cash: 0, invoiced: 0, diff: 0, state: "match" as PartyState };
    m.set(key, l); return l;
  };
  for (const t of r.txs) if (t.side === side && t.state !== "skip" && inside(t)) { const l = line(t.key, t.name ?? "이름 모름"); l.txs.push(t); l.cash += t.amount; }
  for (const p of r.parties.values()) if (p.side === side) for (const i of p.invoices) if (inside(i)) { const l = line(p.key, p.name); l.invoices.push(i); l.invoiced += i.total; }
  for (const l of m.values()) {
    l.diff = l.cash - l.invoiced;
    l.state = l.txs.length && !l.invoices.length && l.txs.every((t) => t.state === "none") ? "none" : !l.diff || (l.txs.length > 0 && l.txs.every((t) => t.state === "ok") && l.invoices.every((i) => r.paid.has(i.id) || i.total < 0)) ? "match" : l.diff > 0 ? "short" : "over";
  }
  return [...m.values()].filter((l) => l.txs.length || l.invoiced).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.name.localeCompare(b.name, "ko"));
}

export type CashSum = Record<CashState, { n: number; total: number }>;
export function sumStates(txs: Pick<CashTx, "state" | "amount">[]): CashSum {
  const z: CashSum = { ok: { n: 0, total: 0 }, diff: { n: 0, total: 0 }, none: { n: 0, total: 0 }, skip: { n: 0, total: 0 } };
  for (const t of txs) { z[t.state].n++; z[t.state].total += t.amount; }
  return z;
}

/** 본점 ↔ 지점처럼 우리 사업장끼리 주고받은 계산서 */
export const ownNumbers = (companies: { business_number: string | null }[]) => new Set(companies.map((c) => bizDigits(c.business_number)).filter((x): x is string => !!x));
export const isOwnInvoice = (r: { counterparty_id_type: string; counterparty_biz_no: string | null }, own: Set<string>) => r.counterparty_id_type === "biz_no" && !!r.counterparty_biz_no && own.has(bizDigits(r.counterparty_biz_no) ?? "");
