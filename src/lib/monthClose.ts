/**
 * 월마감 (세무·마감 → 월마감): 장부 시작일(ledger_settings.switch_date)부터 마감일(closed_through)까지의
 * 돈 기록은 DB 트리거가 새로 넣기·금액/날짜 고치기·지우기를 막는다 (migration 0102).
 * 마감일은 하나뿐이라 어느 달을 마감하면 그 앞 달도 같이 마감되고, 다시 열면 그 뒤 날짜가 모두 열린다.
 */

export type CloseSettings = { switch_date: string; closed_through: string | null };

export type CloseTotals = {
  from: string;
  to: string;
  sales: { n: number; total: number; vat: number };
  refunds: number;
  discounts: number;
  received: number;
  repairs: number;
  part_sales: number;
  machine_sales: number;
  purchases: { n: number; total: number; vat: number };
  expenses: { n: number; total: number; vat: number };
  vendor_paid: number;
};

export type CloseChecks = {
  deposits_pending: number;
  onsite_unrecorded: number;
  purchases_no_invoice: number;
  expenses_no_vat: number;
  receipts_waiting: number;
  /** 통장·자금에서 아직 정리하지 않은 출금 (0107부터) */
  bank_out_pending?: number;
  /** 고객이 없거나 청구를 안 올려서 거래 원장에 없는 거래 (0145부터) */
  outside_ledger?: number;
  /** 어느 대출·어음인지 안 고르고 정리한 출금 (0146부터) */
  bank_loose?: number;
  /** 석 달 넘게 맡고 있는 계약금 (0146부터) */
  advances_old?: number;
};

export type ClosePreview = {
  switch_date: string;
  closed_through: string | null;
  from: string;
  to: string;
  totals: CloseTotals;
  checks: CloseChecks;
};

export type MonthStatus = "closed" | "partial" | "open" | "running";

export type CloseMonth = {
  ym: string;
  /** 그 달에서 장부가 시작하는 날 (첫 달은 switch_date) */
  from: string;
  /** 그 달 마지막 날 */
  to: string;
  status: MonthStatus;
  /** 관리자가 「이 달까지 마감」을 누를 수 있는지 (달이 끝났고 아직 다 마감 안 됨) */
  canClose: boolean;
  /** 「다시 열기」를 누를 수 있는지 (마감일이 이 달 안이나 뒤) */
  canReopen: boolean;
};

const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM 의 마지막 날 */
export function monthEnd(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${pad(last)}`;
}

/** 날짜 + n일 (YYYY-MM-DD) */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function nextYm(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
}

/** 그 날짜가 마감한 기간(장부 시작일 ~ 마감일) 안인지. DB _is_closed_date 와 같은 규칙 */
export function isClosedDate(date: string | null | undefined, s: CloseSettings | null | undefined): boolean {
  if (!date || !s?.closed_through) return false;
  const d = date.slice(0, 10);
  return d >= s.switch_date && d <= s.closed_through;
}

/** 장부 시작 달부터 이번 달까지, 최근 달이 위로 */
export function closeMonths(s: CloseSettings, today: string): CloseMonth[] {
  const out: CloseMonth[] = [];
  const startYm = s.switch_date.slice(0, 7);
  const endYm = today.slice(0, 7);
  if (startYm > endYm) return out;
  const ct = s.closed_through && s.closed_through >= s.switch_date ? s.closed_through : null;
  for (let ym = startYm; ym <= endYm; ym = nextYm(ym)) {
    const from = ym === startYm ? s.switch_date : `${ym}-01`;
    const to = monthEnd(ym);
    const finished = to < today;
    let status: MonthStatus;
    if (ct && ct >= to) status = "closed";
    else if (ct && ct >= from) status = "partial";
    else status = finished ? "open" : "running";
    out.push({ ym, from, to, status, canClose: finished && status !== "closed", canReopen: status === "closed" || status === "partial" });
  }
  return out.reverse();
}

/** 「다시 열기」로 이 달부터 열 때 새 마감일: 그 달 시작 전날, 장부 시작 전이면 null(모두 열기) */
export function reopenTarget(month: Pick<CloseMonth, "from">, s: CloseSettings): string | null {
  const prev = addDays(month.from, -1);
  return prev < s.switch_date ? null : prev;
}

/** 마감할 때 같이 묶이는 기간: 지금 마감일 다음 날(없으면 장부 시작일) ~ 새 마감일 */
export function closeRange(s: CloseSettings, through: string): { from: string; to: string } {
  const ct = s.closed_through && s.closed_through >= s.switch_date ? s.closed_through : null;
  return { from: ct && ct < through ? addDays(ct, 1) : s.switch_date, to: through };
}

/** 마감은 어제 날짜까지만 (DB set_accounting_close 와 같음) */
export function closeProblem(s: CloseSettings, through: string, today: string): string | null {
  if (through < s.switch_date) return `장부 시작일(${krDate(s.switch_date)}) 뒤 날짜만 마감할 수 있어요`;
  if (through >= today) return "마감은 어제 날짜까지만 할 수 있어요";
  if (s.closed_through && through <= s.closed_through) return "이미 그 날짜까지 마감돼 있어요";
  return null;
}

export function reopenProblem(note: string): string | null {
  return note.trim().length < 2 ? "다시 여는 이유를 적어 주세요" : null;
}

export function krDate(d: string): string {
  return `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
}

export function rangeText(from: string, to: string): string {
  if (from.slice(0, 4) === to.slice(0, 4)) {
    return `${krDate(from)} ~ ${Number(to.slice(5, 7))}월 ${Number(to.slice(8, 10))}일`;
  }
  return `${krDate(from)} ~ ${krDate(to)}`;
}

export function closedLabel(s: CloseSettings | null | undefined): string {
  if (!s?.closed_through || s.closed_through < s.switch_date) return "아직 마감한 기간이 없어요";
  return `${krDate(s.closed_through)}까지 마감돼 있어요`;
}

export const MONTH_STATUS_LABEL: Record<MonthStatus, string> = {
  closed: "마감됨",
  partial: "일부 마감",
  open: "마감 전",
  running: "이번 달",
};

export type CheckKey = keyof CloseChecks;

/** 마감 전에 볼 것: 이름, 어디서 고치는지, 막는 건 아니고 확인만 */
export const CLOSE_CHECKS: { key: CheckKey; label: string; hint: string; to: string }[] = [
  { key: "deposits_pending", label: "아직 처리 안 한 입금 문자", hint: "입금 문자를 고객 입금으로 넣거나 무시로 정리해 주세요", to: "/receivables" },
  { key: "bank_out_pending", label: "정리 안 한 통장 출금", hint: "통장·자금에서 무슨 돈인지 골라 정리해 주세요", to: "/bank" },
  { key: "bank_loose", label: "어느 대출·어음인지 안 고른 출금", hint: "거래 내역에서 되돌린 뒤 대출이나 어음을 골라 주세요", to: "/bank?tab=tx" },
  { key: "advances_old", label: "석 달 넘게 맡고 있는 계약금", hint: "판 기계 값으로 쓰거나 돌려줬는지 확인해 주세요", to: "/receivables?tab=advance" },
  { key: "outside_ledger", label: "장부에 안 들어간 거래", hint: "고객 없는 판매, 구매자 모르는 기계 판매, 장부에 안 올린 보험 청구예요. 매출·부가세에서 빠져 있어요", to: "/accounting?tab=close&outside=1" },
  { key: "onsite_unrecorded", label: "수리 기록 없는 완료 방문수리", hint: "수리 이력을 넣거나 「기록 없이 정리」해 주세요", to: "/onsite-repairs?need=1" },
  { key: "receipts_waiting", label: "입고 대기 부품 명세서", hint: "부품관리 「부품 입고」에서 받기를 눌러 주세요", to: "/parts?tab=receiving" },
  { key: "purchases_no_invoice", label: "「계산서 받음」 표시 안 된 매입", hint: "세금계산서를 받은 매입이면 표시해 주세요", to: "/purchases" },
  { key: "expenses_no_vat", label: "부가세 안 적힌 지출", hint: "면세 품목이 아니면 부가세를 적어 주세요", to: "/expenses" },
];

export function checkCount(c: CloseChecks | null | undefined): number {
  if (!c) return 0;
  return CLOSE_CHECKS.reduce((n, k) => n + (Number(c[k.key]) || 0), 0);
}

/** 마감 기록 한 줄 설명 */
export function logLine(l: { action: string; through_before: string | null; through_after: string | null }): string {
  if (l.action === "close") {
    return `${l.through_after ? krDate(l.through_after) : "—"}까지 마감`;
  }
  if (!l.through_after) return `모두 다시 열기 (전에는 ${l.through_before ? krDate(l.through_before) : "—"}까지)`;
  return `${krDate(addDays(l.through_after, 1))}부터 다시 열기`;
}

/** 원장 줄 합계를 보기 좋게 (null/문자 섞인 jsonb 대비) */
export function readTotals(t: unknown): CloseTotals | null {
  if (!t || typeof t !== "object") return null;
  const o = t as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
  const amt = (v: unknown) => {
    const a = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return { n: num(a.n), total: num(a.total), vat: num(a.vat) };
  };
  return {
    from: String(o.from ?? ""),
    to: String(o.to ?? ""),
    sales: amt(o.sales),
    refunds: num(o.refunds),
    discounts: num(o.discounts),
    received: num(o.received),
    repairs: num(o.repairs),
    part_sales: num(o.part_sales),
    machine_sales: num(o.machine_sales),
    purchases: amt(o.purchases),
    expenses: amt(o.expenses),
    vendor_paid: num(o.vendor_paid),
  };
}

/** DB 마감 거절 메시지인지 (화면에서 안내를 덧붙일 때) */
export function isClosedError(message: string | null | undefined): boolean {
  return !!message && message.includes("마감한 기간이에요");
}
