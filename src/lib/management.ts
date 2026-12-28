/**
 * 경영 현황 (/management): 대표가 아침에 휴대폰으로 보는 한 화면.
 * 숫자는 DB 함수 management_overview 하나가 이미 있는 화면과 같은 규칙으로 세어 주고, 여기서는
 * 「볼 것」 고르기, 예상 통장 흐름, 작업현황판 단계, 사람별 일감처럼 화면에서 하는 셈만 한다.
 * 권한이 없는 칸은 null 이다 (0원과 다르다).
 */
import { boardStatus, OP_STATUS_ORDER } from "@/lib/operationStatus";
import { splitPeople, toYmd, UNASSIGNED } from "@/lib/performanceStats";
import { CLOSE_CHECKS, closeMonths, type CloseChecks } from "@/lib/monthClose";
import type { OperationStatus } from "@/types/operations";
import { addDays, daysTo } from "@/lib/due";

export type SaleKind = "machine" | "repair" | "part";
export const SALE_KINDS: { key: SaleKind; label: string; unit: string; to: string }[] = [
  { key: "machine", label: "기계 판매", unit: "대", to: "/dashboard/stats?view=machines" },
  { key: "repair", label: "수리", unit: "건", to: "/dashboard/stats?view=tech" },
  { key: "part", label: "부품 판매", unit: "건", to: "/dashboard/stats?view=parts" },
];
type Cell = { n: number; amt: number };
type Span = Record<SaleKind, Cell> & { from: string; to: string };
export type FlowRow = { kind: "promise" | "vendor" | "bill" | "settle" | "interest" | "maturity"; title: string; on: string; amt: number; url: string };
export type BoardRow = { id: string; branch: string; label: string | null; in: string | null; start: string | null; done: string | null; out: string | null; name: string | null; machine: string | null; tech: string | null; at: string };
export type VisitRow = { id: string; name: string | null; status: string | null; on: string | null; tech: string | null };
type Named = { id: string; name: string; amt: number };
export type Overview = {
  today: string; admin: boolean; switch_date: string;
  sales: { cur: Span; prev: Span; year: Span; months: ({ ym: string } & Record<SaleKind, number>)[]; since: Record<SaleKind, string | null>; slip: Cell } | null;
  receivable?: {
    total: number; n: number; overdue: number; overdue_n: number; month_in: number; deposits: number;
    old: Cell & { top: (Named & { last: string | null })[] };
    promise: { n: number; promised: number; received: number; late_n: number; unknown_n: number; late_amt: number; late: (Named & { on: string })[] };
  };
  payable?: { total: number; n: number; /** 매입 관리 「미지급」에 들어 있는 얀마 본사 몫 (여기서는 어음·정산서로 센다) */ hq: number; late: number; late_n: number; nodate: number; nodate_n: number; top: Named[] };
  yanmar?: { bills: number; bills_n: number; bills_late: number; cash: { branch: string; month: string; on: string; amt: number }[] };
  cards?: { cur: number; prev: number };
  bank?: { balance: number; n: number; last_at: string | null; gaps: number; out_n: number; out_amt: number; in_n: number; accounts: { name: string; company: string | null; balance: number; last_at: string | null }[] };
  loans?: { n: number; balance: number; next: string | null };
  flow: FlowRow[];
  stock: { machines: { n: number; amt: number; missing: number; old: number } | null; parts: { n: number; amt: number; missing: number } | null };
  board?: BoardRow[];
  visits?: { open: VisitRow[]; need: number };
  done_by?: { tech: string | null; n: number }[];
  off_today: string[];
  close?: { switch_date: string; closed_through: string | null; checks: CloseChecks | null };
  payroll?: { month: string; people: number; amt: number } | null;
  due: { late: number; today: number; week: number; items: { title: string; area: string; on: string; days: number; url: string }[] };
};

// ── 매출 ──────────────────────────────────────────────────
export type Versus = { diff: number; pct: number | null } | null;
/** 견줄 기록이 없던 때(처음 적은 날보다 앞)는 0원이 아니라 「기록 없음」이라 견주지 않는다 */
export function versus(cur: number, before: number, since: string | null, spanTo: string): Versus {
  if (!since || since > spanTo) return null;
  return { diff: cur - before, pct: before > 0 ? Math.round(((cur - before) / before) * 100) : null };
}
export function salesRows(s: NonNullable<Overview["sales"]>) {
  return SALE_KINDS.map((k) => ({
    ...k, n: s.cur[k.key].n, amt: s.cur[k.key].amt, prevAmt: s.prev[k.key].amt, yearAmt: s.year[k.key].amt,
    prev: versus(s.cur[k.key].amt, s.prev[k.key].amt, s.since[k.key], s.prev.to), year: versus(s.cur[k.key].amt, s.year[k.key].amt, s.since[k.key], s.year.to),
  }));
}
/** 합계는 세 가지가 모두 그때 기록이 있을 때만 견준다 (기계만 있던 작년과 견주면 크게 는 것처럼 보인다) */
export function salesTotal(s: NonNullable<Overview["sales"]>) {
  const sum = (x: Span) => SALE_KINDS.reduce((n, k) => n + x[k.key].amt, 0);
  const known = (to: string) => SALE_KINDS.every((k) => !!s.since[k.key] && s.since[k.key]! <= to);
  const amt = sum(s.cur), prevAmt = sum(s.prev), yearAmt = sum(s.year), first = SALE_KINDS.map((k) => s.since[k.key]).filter(Boolean).sort()[0] ?? null;
  return { amt, prevAmt, yearAmt, prev: known(s.prev.to) ? versus(amt, prevAmt, first, s.prev.to) : null, year: known(s.year.to) ? versus(amt, yearAmt, first, s.year.to) : null };
}

// ── 앞으로의 통장 (예상) ──────────────────────────────────
export type FlowPoint = { on: string; balance: number };
export type FlowView = { points: FlowPoint[]; low: FlowPoint; sums: { days: number; in: number; out: number; end: number }[]; maturities: FlowRow[] };
/** 지금 잔액에서 적혀 있는 약속·기한만 더하고 뺀다. 이미 지난 나갈 돈은 오늘 나가는 것으로, 대출 만기 원금은 따로(대개 연장) */
export function flowView(balance: number, rows: FlowRow[], today: string, look = 60): FlowView {
  const end = addDays(today, look);
  const live = rows.filter((r) => r.kind !== "maturity" && r.on <= end).map((r) => ({ ...r, on: r.on < today ? today : r.on }));
  const byDay = new Map<string, number>();
  for (const r of live) byDay.set(r.on, (byDay.get(r.on) ?? 0) + r.amt);
  const points: FlowPoint[] = [];
  let b = balance;
  for (let i = 0; i <= look; i++) { const on = addDays(today, i); b += byDay.get(on) ?? 0; points.push({ on, balance: b }); }
  const low = points.reduce((m, p) => (p.balance < m.balance ? p : m), points[0]);
  const sums = [30, 60].filter((d) => d <= look).map((days) => {
    const list = live.filter((r) => r.on <= addDays(today, days));
    return { days, in: list.filter((r) => r.amt > 0).reduce((n, r) => n + r.amt, 0), out: -list.filter((r) => r.amt < 0).reduce((n, r) => n + r.amt, 0), end: points[days].balance };
  });
  return { points, low, sums, maturities: rows.filter((r) => r.kind === "maturity") };
}
export const FLOW_LABEL: Record<FlowRow["kind"], string> = { promise: "입금 약속", vendor: "거래처 외상", bill: "얀마 어음", settle: "얀마 정산서", interest: "대출 이자", maturity: "대출 만기" };

// ── 일 ────────────────────────────────────────────────────
/** 한 단계에 이만큼 머물면 「오래 머문 일」 */
export const STALE_DAYS = 14;
export type StaleRow = { row: BoardRow; stage: OperationStatus; days: number };
const stageOf = (r: BoardRow) => boardStatus(r.label, { 입고일: r.in ?? "", 수리시작일: r.start ?? "", 수리완료일: r.done ?? "", 출고일: r.out ?? "" });
export function boardSummary(rows: BoardRow[], today: string) {
  const stages = new Map<OperationStatus, BoardRow[]>(OP_STATUS_ORDER.map((s) => [s, []]));
  const stale: StaleRow[] = [];
  for (const row of rows) {
    const stage = stageOf(row);
    stages.get(stage)!.push(row);
    if (stage === "보류") continue; // 일부러 미뤄 둔 일
    // 지금 단계가 시작된 날: 그 단계의 날짜가 없으면 앞 단계 날짜, 하나도 없으면 마지막으로 고친 날
    const since = (stage === "수리완료" || stage === "출고대기" ? toYmd(row.done) : null) ?? (stage === "입고대기" || stage === "수리대기" ? null : toYmd(row.start)) ?? toYmd(row.in) ?? row.at;
    const days = daysTo(since, today);
    if (days >= STALE_DAYS) stale.push({ row, stage, days });
  }
  return { total: rows.length, stages: OP_STATUS_ORDER.map((s) => ({ stage: s, n: stages.get(s)!.length })), stale: stale.sort((a, b) => b.days - a.days) };
}
export type PersonLoad = { name: string; board: number; visits: number; done: number; off: boolean };
/** 사람별 일감: 판에서 아직 안 끝난 수리(수리완료·출고대기·보류 빼고) + 남은 방문수리, 이번 달 끝낸 일은 실적 현황과 같은 셈 */
export function peopleLoad(o: Pick<Overview, "board" | "visits" | "done_by" | "off_today">): PersonLoad[] {
  const m = new Map<string, PersonLoad>();
  const add = (raw: string | null, k: "board" | "visits" | "done", n = 1) => {
    const names = splitPeople(raw);
    for (const name of names.length ? names : [UNASSIGNED]) {
      const p = m.get(name) ?? { name, board: 0, visits: 0, done: 0, off: o.off_today.includes(name) };
      p[k] += n; m.set(name, p);
    }
  };
  for (const r of o.board ?? []) if (["입고대기", "수리대기", "수리중"].includes(stageOf(r))) add(r.tech, "board");
  for (const v of o.visits?.open ?? []) if (v.status !== "보류") add(v.tech, "visits");
  for (const d of o.done_by ?? []) add(d.tech, "done", d.n);
  return [...m.values()].sort((a, b) => Number(a.name === UNASSIGNED) - Number(b.name === UNASSIGNED) || b.board + b.visits - (a.board + a.visits) || b.done - a.done || a.name.localeCompare(b.name, "ko"));
}
export const lateVisits = (o: Overview) => (o.visits?.open ?? []).filter((v) => v.status !== "보류" && !!v.on && v.on < o.today);

// ── 막힌 것 ───────────────────────────────────────────────
export type Blocked = { key: string; label: string; n: number; to: string; unit: string };
/** 월마감 화면이 세는 것 + 끝났는데 안 닫은 달. 지난달은 다음 달 15일까지는 정리하는 때라 세지 않는다 */
export function blockedList(o: Overview): Blocked[] {
  const out: Blocked[] = [];
  const checks = o.close?.checks;
  if (checks) for (const c of CLOSE_CHECKS) { const n = Number(checks[c.key]) || 0; if (n) out.push({ key: c.key, label: c.label, n, to: c.to, unit: "건" }); }
  else if (o.visits?.need) out.push({ key: "onsite_unrecorded", label: "수리 기록 없는 완료 방문수리", n: o.visits.need, to: "/onsite-repairs?need=1", unit: "건" });
  if (o.close) {
    const grace = Number(o.today.slice(8)) <= 15 ? addDays(`${o.today.slice(0, 7)}-01`, -1).slice(0, 7) : "";
    const open = closeMonths(o.close, o.today).filter((m) => (m.status === "open" || m.status === "partial") && m.canClose && m.ym !== grace);
    if (open.length) out.push({ key: "close", label: "아직 마감 안 한 달", n: open.length, to: "/accounting?tab=close", unit: "달" });
  }
  return out;
}

// ── 볼 것 (맨 위) ─────────────────────────────────────────
export type Notice = { key: string; tone: "bad" | "warn"; text: string; sub?: string; to: string };
/** 오늘 대표가 봐야 할 것만 급한 순으로. 없으면 빈 목록 */
export function notices(o: Overview, won: (n: number) => string): Notice[] {
  const out: Notice[] = [];
  const add = (cond: unknown, n: Notice) => { if (cond) out.push(n); };
  const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
  if (o.bank && o.bank.n > 0) {
    const f = flowView(o.bank.balance, o.flow, o.today);
    const first = f.points.find((x) => x.balance < 0);
    add(first, { key: "low", tone: "bad", text: `${first?.on === o.today ? "오늘" : `${md(first?.on ?? o.today)}쯤`} 통장이 모자랄 수 있어요`, sub: `가장 적은 날 ${won(f.low.balance)} (예상)`, to: "#flow" });
  }
  for (const m of o.flow.filter((r) => r.kind === "maturity")) add(true, { key: `loan-${m.url}`, tone: m.on <= addDays(o.today, 14) ? "bad" : "warn", text: `${m.title.replace("대출 만기 · ", "")} 대출 만기 ${m.on < o.today ? "지남" : md(m.on)}`, sub: "연장할지 갚을지 은행과 정해 주세요", to: m.url });
  add(o.due.late, { key: "due", tone: "bad", text: `기한이 지난 것 ${o.due.late}가지`, sub: o.due.items.filter((i) => i.days < 0).slice(0, 2).map((i) => i.title).join(", "), to: "/due" });
  add(o.yanmar?.bills_late, { key: "bill", tone: "bad", text: `만기 지난 얀마 어음 ${o.yanmar?.bills_late}장`, sub: "결제됐으면 어음 화면에 적어 주세요", to: "/purchases?tab=settle" });
  add(o.payable?.late_n, { key: "vendor", tone: "bad", text: `갚을 날 지난 외상 ${o.payable?.late_n}건`, sub: won(o.payable?.late ?? 0), to: "/purchases?tab=payable" });
  const p = o.receivable?.promise;
  add(p?.late_n, { key: "promise", tone: "warn", text: `약속한 날이 지난 입금 ${p?.late_n}건`, sub: `${won(p?.late_amt ?? 0)}${p?.unknown_n ? ` · ${p.unknown_n}건은 원장 확인 전` : ""}`, to: "/receivables?tab=promise" });
  add(o.receivable?.deposits, { key: "deposit", tone: "warn", text: `누구 돈인지 안 정한 입금 ${o.receivable?.deposits}건`, to: "/receivables" });
  const late = lateVisits(o);
  add(late.length, { key: "visit", tone: "warn", text: `가기로 한 날이 지난 방문수리 ${late.length}건`, to: "/onsite-repairs" });
  if (o.board) { const s = boardSummary(o.board, o.today).stale; add(s.length, { key: "stale", tone: "warn", text: `2주 넘게 그대로인 일 ${s.length}건`, sub: s[0] ? `가장 오래된 것 ${s[0].days}일 (${[s[0].row.name, s[0].row.machine].filter(Boolean).join(" · ")})` : undefined, to: "#work" }); }
  add(o.bank?.gaps, { key: "gap", tone: "warn", text: `통장 잔액이 안 맞는 곳 ${o.bank?.gaps}곳`, sub: "빠진 거래가 있는지 봐 주세요", to: "/bank" });
  return out.sort((a, b) => Number(a.tone === "warn") - Number(b.tone === "warn"));
}
/** 통장 문자가 며칠째 안 들어왔는지 (4일 넘으면 숫자가 옛날 것일 수 있다) */
export function bankQuiet(o: Overview): number | null {
  const at = toYmd(o.bank?.last_at);
  if (!o.bank || !at) return null;
  const d = daysTo(at, o.today);
  return d > 4 ? d : null;
}

/** 화면 머리 숫자: 줄 돈 = 거래처 + 얀마 어음 + 얀마 정산서 현금 (대출은 따로) */
export function payableTotal(o: Overview): number | null {
  if (!o.payable && !o.yanmar) return null;
  return (o.payable?.total ?? 0) + (o.yanmar ? o.yanmar.bills + o.yanmar.cash.reduce((n, c) => n + c.amt, 0) : 0);
}
