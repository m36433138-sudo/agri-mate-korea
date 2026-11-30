/**
 * 입금 약속: 손님이 「언제까지 얼마」를 주기로 했는지 적고, 실제 입금으로 지켰는지 본다.
 * 입금 = 천년경영 원장 입금 줄(원장 기준일까지) + 그 뒤 앱에서 기록한 입금. 약속을 받은 날부터 들어온 돈을
 * 약속일이 이른 순서로 채운다 (한 번 입금이 여러 약속을 채울 수 있다).
 */

export type PromiseStatus = "open" | "cancelled" | "moved";
export type PaymentPromise = {
  id: string; customer_id: string; promised_on: string; amount: number; note: string | null;
  status: PromiseStatus; made_on: string; created_by_name: string | null; created_at?: string;
};
/** at = 앱 입금을 기록한 시각 (원장 입금은 날짜만 있다) */
export type PayEvent = { customer_id: string; date: string; amount: number; at?: string | null };
export type PromiseState = "kept" | "late" | "partial" | "missed" | "upcoming" | "unknown" | "cancelled" | "moved";
export type PromiseView = PaymentPromise & { received: number; doneOn: string | null; state: PromiseState };

export const STATE_LABEL: Record<PromiseState, string> = {
  kept: "받음", late: "늦게 받음", partial: "일부 받음", missed: "못 받음", upcoming: "예정", unknown: "원장 확인 전", cancelled: "취소", moved: "미룸",
};
/** 배지 색 (밝은·어두운 화면 둘 다) */
export const STATE_TONE: Record<PromiseState, string> = {
  kept: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  late: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  partial: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  missed: "bg-destructive/15 text-destructive",
  upcoming: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  unknown: "bg-muted text-muted-foreground",
  cancelled: "bg-muted text-muted-foreground line-through",
  moved: "bg-muted text-muted-foreground",
};

/** 천년경영 원장 입금(기준일까지) + 기준일 뒤 앱 입금 */
export function payEvents(
  ledger: { customer_id: string | null; entry_date: string; paid_amount: number | null }[],
  app: { customer_id: string | null; paid_date: string; amount: number; created_at?: string | null }[],
  ledgerAsOf: string | null,
): PayEvent[] {
  const out: PayEvent[] = [];
  for (const l of ledger) if (l.customer_id && Number(l.paid_amount) > 0 && (!ledgerAsOf || l.entry_date <= ledgerAsOf)) out.push({ customer_id: l.customer_id, date: l.entry_date, amount: Number(l.paid_amount) });
  for (const p of app) if (p.customer_id && Number(p.amount) > 0 && (!ledgerAsOf || p.paid_date > ledgerAsOf)) out.push({ customer_id: p.customer_id, date: p.paid_date, amount: Number(p.amount), at: p.created_at ?? null });
  return out;
}

/**
 * 약속을 받은 뒤 들어온 돈만 센다. 같은 날 입금은 앱 기록 시각으로 가르고(약속 적기 전 입금은 그 약속 때문이 아니다),
 * 시각이 없으면(원장 입금) 「오늘 준다」는 약속일 때만 센다.
 */
function countsFor(v: PaymentPromise, pay: PayEvent): boolean {
  if (pay.date > v.made_on) return true;
  if (pay.date < v.made_on) return false;
  if (pay.at && v.created_at) return pay.at >= v.created_at;
  return v.promised_on === v.made_on;
}

export function evaluatePromises(promises: PaymentPromise[], pays: PayEvent[], today: string, ledgerAsOf: string | null): PromiseView[] {
  const views = new Map<string, PromiseView>(promises.map((p) => [p.id, { ...p, amount: Number(p.amount), received: 0, doneOn: null, state: "upcoming" as PromiseState }]));
  const byCust = new Map<string, PromiseView[]>();
  for (const v of views.values()) if (v.status === "open") byCust.set(v.customer_id, [...(byCust.get(v.customer_id) ?? []), v]);
  for (const [cid, list] of byCust) {
    list.sort((a, b) => a.promised_on.localeCompare(b.promised_on) || a.made_on.localeCompare(b.made_on));
    const ps = pays.filter((p) => p.customer_id === cid).sort((a, b) => a.date.localeCompare(b.date));
    for (const pay of ps) {
      let left = pay.amount;
      for (const v of list) {
        if (left <= 0) break;
        if (!countsFor(v, pay) || v.received >= v.amount) continue;
        const take = Math.min(left, v.amount - v.received);
        v.received += take;
        left -= take;
        if (v.received >= v.amount) v.doneOn = pay.date;
      }
    }
  }
  for (const v of views.values()) {
    if (v.status !== "open") { v.state = v.status; continue; }
    if (v.received >= v.amount) v.state = v.doneOn && v.doneOn > v.promised_on ? "late" : "kept";
    else if (v.promised_on >= today) v.state = "upcoming";
    else if (!ledgerAsOf || ledgerAsOf < v.promised_on) v.state = "unknown"; // 천년경영 입금은 원장을 가져와야 보인다
    else v.state = v.received > 0 ? "partial" : "missed";
  }
  return promises.map((p) => views.get(p.id)!);
}

export type MonthSummary = { count: number; promised: number; received: number; remaining: number; missed: number; upcoming: number };

/** 그 달(YYYY-MM)에 받기로 한 돈 */
export function monthSummary(views: PromiseView[], ym: string): MonthSummary {
  const list = views.filter((v) => v.promised_on.startsWith(ym) && v.status === "open");
  const promised = list.reduce((s, v) => s + v.amount, 0);
  const received = list.reduce((s, v) => s + Math.min(v.received, v.amount), 0);
  return {
    count: list.length, promised, received, remaining: promised - received,
    missed: list.filter((v) => v.state === "missed" || v.state === "partial").length,
    upcoming: list.filter((v) => v.state === "upcoming").length,
  };
}

/** 고객의 다음 약속 (아직 다 못 받은 것 중 가장 이른 것) */
export function nextPromise(views: PromiseView[], customerId: string): PromiseView | null {
  return views
    .filter((v) => v.customer_id === customerId && v.status === "open" && v.received < v.amount)
    .sort((a, b) => a.promised_on.localeCompare(b.promised_on))[0] ?? null;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** 같은 날짜로 n달 뒤 (31일 → 그달 말일) */
export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}

/** 나눠 주기로 한 약속: 천 원 단위로 고르게, 남는 돈은 마지막 회차에 */
export function splitPromise(total: number, count: number, firstDate: string): { promised_on: string; amount: number }[] {
  const n = Math.max(1, Math.floor(count));
  const base = n === 1 ? total : Math.floor(total / n / 1000) * 1000;
  return Array.from({ length: n }, (_, i) => ({ promised_on: addMonths(firstDate, i), amount: i === n - 1 ? total - base * (n - 1) : base }));
}

/** 이달 말, 다음 달 10일 같은 빠른 날짜 */
export function quickDates(today: string): { label: string; date: string }[] {
  const [y, m] = today.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const nextEnd = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  const in7 = new Date(Date.parse(today) + 7 * 86400_000).toISOString().slice(0, 10);
  return [
    { label: "일주일 뒤", date: in7 },
    { label: "이달 말", date: monthEnd },
    { label: "다음 달 10일", date: addMonths(`${today.slice(0, 7)}-10`, 1) },
    { label: "다음 달 말", date: nextEnd },
  ];
}
