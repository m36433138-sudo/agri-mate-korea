/**
 * 천년경영(신천년) 미수 ↔ 앱 미수금 맞추기.
 *
 * 고객마다 「천년경영 미수」 한 건(source_type 'ledger')을 두고, 남은 돈 = 천년경영 잔액 − 원장 기준일 뒤 앱 입금.
 * 앱에서 따로 적은 미수금(수리·부품 판매·직접 입력)이 이미 천년경영에 들어갔으면 그 건으로 합친다.
 * 금액 계산은 sync_mj_receivables RPC가 하고, 여기서는 무엇을 합칠지 기본값과 이유, 미리보기를 만든다.
 */

export type OpenAppReceivable = {
  id: string;
  customer_id: string;
  customer_name?: string | null;
  source_type: string;
  amount: number;
  paid_amount: number;
  created_at: string;
  notes: string | null;
  /** 수리에서 온 미수금이면 그 수리의 전산 기표 여부 */
  posted?: boolean | null;
  payments: { amount: number; paid_date: string }[];
};

export type MergeChoice = { rec: OpenAppReceivable; merge: boolean; reason: string };

/** timestamptz → 한국 날짜 */
export const kstDate = (ts: string) => new Date(Date.parse(ts) + 9 * 3600_000).toISOString().slice(0, 10);

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

/**
 * 합칠지 기본값과 이유. 천년경영 계정이 없는 손님(balance undefined)은 합칠 곳이 없어 목록에 올리지 않는다.
 */
export function mergeDefault(rec: OpenAppReceivable, asOf: string, mjBalance: number): { merge: boolean; reason: string } {
  const day = kstDate(rec.created_at);
  if (rec.source_type === "manual" && Number(rec.amount) === Number(mjBalance) && mjBalance > 0) {
    return { merge: true, reason: `천년경영 잔액(${won(mjBalance)})을 옮겨 적은 것 같아요` };
  }
  if (rec.source_type === "repair" && rec.posted === false) {
    return { merge: false, reason: "수리이력에서 아직 기표 안 된 수리예요 — 천년경영에 넣은 뒤 합쳐요" };
  }
  if (day <= asOf) return { merge: true, reason: `${day} 등록 — 원장 기준일(${asOf}) 전이라 천년경영에 들어 있어요` };
  return { merge: false, reason: `${day} 등록 — 원장 기준일 뒤라 아직 천년경영에 없어요` };
}

export type AppPayment = { id: string; customer_id: string; customer_name?: string | null; amount: number; paid_date: string };
export type LedgerPayment = { customer_id: string; entry_date: string; paid_amount: number };

const dayNum = (d: string) => Date.parse(d) / 86400_000;

/**
 * 앱에서 기록한 입금 중 천년경영 원장에 같은 금액 입금이 안 보이는 것 (기준일까지, 지난번 맞춘 기준일 뒤).
 * 이런 입금은 맞추면 「천년경영에 들어간 것」으로 보고 잔액이 다시 올라가니, 천년경영에 넣었는지 확인해야 한다.
 */
export function paymentsMissingInLedger(app: AppPayment[], ledger: LedgerPayment[], from: string | null, asOf: string, windowDays = 7): AppPayment[] {
  const pool = ledger.filter((l) => Number(l.paid_amount) > 0).map((l) => ({ ...l, used: false }));
  return app
    .filter((p) => p.paid_date <= asOf && (!from || p.paid_date > from))
    .sort((a, b) => a.paid_date.localeCompare(b.paid_date))
    .filter((p) => {
      const hit = pool
        .filter((l) => !l.used && l.customer_id === p.customer_id && Number(l.paid_amount) === Number(p.amount) && Math.abs(dayNum(l.entry_date) - dayNum(p.paid_date)) <= windowDays)
        .sort((a, b) => Math.abs(dayNum(a.entry_date) - dayNum(p.paid_date)) - Math.abs(dayNum(b.entry_date) - dayNum(p.paid_date)))[0];
      if (hit) { hit.used = true; return false; }
      return true;
    });
}

export type LedgerRecord = { id: string; customer_id: string; amount: number; paid_amount: number; is_paid: boolean; payments: { amount: number; paid_date: string }[] };
export type SyncPreviewRow = { customer_id: string; name: string | null; before: number; after: number; mj: number };

const outstanding = (r: { amount: number; paid_amount: number }) => Math.max(0, Number(r.amount) - Number(r.paid_amount));

/**
 * 맞춘 뒤 고객별 남은 돈 미리보기 (RPC와 같은 규칙).
 * before = 지금 천년경영 미수 건 + 합칠 앱 미수금, after = 천년경영 잔액 − 기준일 뒤 입금(천년경영 미수 건 + 합치며 옮길 입금).
 */
export function previewSync(
  balances: Map<string, number>, ledgerRecs: LedgerRecord[], merging: OpenAppReceivable[], asOf: string, names: Map<string, string>,
): SyncPreviewRow[] {
  const byCust = new Map(ledgerRecs.map((r) => [r.customer_id, r]));
  const mergeBy = new Map<string, OpenAppReceivable[]>();
  for (const m of merging) mergeBy.set(m.customer_id, [...(mergeBy.get(m.customer_id) ?? []), m]);
  const ids = new Set([...balances.keys(), ...byCust.keys(), ...mergeBy.keys()]);
  const out: SyncPreviewRow[] = [];
  for (const id of ids) {
    const bal = balances.get(id) ?? 0;
    const rec = byCust.get(id);
    const ms = mergeBy.get(id) ?? [];
    if (!rec && bal <= 0 && !ms.length) continue;
    const before = (rec && !rec.is_paid ? outstanding(rec) : 0) + ms.reduce((s, m) => s + outstanding(m), 0);
    const after_ = [...(rec?.payments ?? []), ...ms.flatMap((m) => m.payments)].filter((p) => p.paid_date > asOf).reduce((s, p) => s + Number(p.amount), 0);
    const after = Math.max(0, Math.max(bal, 0) - after_);
    out.push({ customer_id: id, name: names.get(id) ?? null, before, after, mj: bal });
  }
  return out.sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before));
}

/** 천년경영 미수 건 한 줄 설명: 「천년경영 잔액 10,662,000원 (11-26 기준) · 그 뒤 입금 7,000,000원」 */
export function ledgerRecordLine(rec: { mj_balance?: number | null; finance_payments?: { amount: number; paid_date: string }[] | null }, asOf: string | null): string {
  const after = asOf ? (rec.finance_payments ?? []).filter((p) => p.paid_date > asOf).reduce((s, p) => s + Number(p.amount), 0) : 0;
  const base = rec.mj_balance == null ? "천년경영 잔액" : `천년경영 잔액 ${won(Number(rec.mj_balance))}`;
  return `${base}${asOf ? ` (${asOf.slice(5)} 원장 기준)` : ""}${after > 0 ? ` · 그 뒤 앱 입금 ${won(after)}` : ""}`;
}

/** 고객 계정(거래 원장 잔액) 한 줄 설명: 「이월 1,234원 (11/30 천년경영) · 12월 1일부터 CSGM 거래」 */
export function accountRecordLine(rec: { mj_balance?: number | null }, switchDate: string | null): string {
  if (!switchDate) return rec.mj_balance == null ? "천년경영 잔액" : `천년경영 잔액 ${won(Number(rec.mj_balance))}`;
  const [, m, d] = switchDate.split("-").map(Number);
  const prev = new Date(Date.parse(`${switchDate}T00:00:00Z`) - 86_400_000).toISOString().slice(5, 10).replace("-", "/");
  return `이월 ${won(Number(rec.mj_balance ?? 0))} (${prev} 천년경영) · ${m}월 ${d}일부터 CSGM 거래`;
}
