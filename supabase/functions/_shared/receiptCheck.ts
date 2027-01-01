/**
 * AI가 읽은 영수증·명세서 검산 (서버 read-receipt와 화면이 같이 쓴다. 다른 것을 가져오지 않는 순수 파일).
 * 종이에 찍힌 숫자끼리 맞는지만 본다: 수량×단가 = 금액, 줄 합계(+세액) = 합계, 세액 ≤ 합계의 11분의 1, 날짜, 거래처가 우리 회사인지.
 */
export type ReceiptProblem = { kind: "line" | "sum" | "vat" | "date" | "self" | "biz"; text: string };

export type ReceiptCheck = {
  problems: ReceiptProblem[];
  /** 찍힌 합계와 줄 합계를 맞춰 봤고 맞았다 */
  sumOk: boolean;
  /** 안 맞아서 한 번 더 읽었다 */
  reread?: boolean;
  /** 두 번 읽은 숫자가 같다 → 종이에 그렇게 적혀 있을 가능성이 크다 */
  same?: boolean;
  /** 정해 둔 AI를 못 써서 한 단계 아래 AI로 읽었다 */
  degraded?: boolean;
};

export type ReceiptNumbers = {
  doc_type?: string | null;
  vendor?: string | null;
  business_number?: string | null;
  date?: string | null;
  total: number | null;
  vat: number | null;
  items: { description: string; quantity: number | null; unit_price: number | null; amount: number }[];
};

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const core = (s: string | null | undefined) => (s ?? "").replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, "").replace(/[\s()[\]{}.,·\-_/]/g, "").toLowerCase();

/** 사업자등록번호 10자리 검증(마지막 자리 = 검사 숫자). 한 자리만 잘못 읽어도 걸린다 */
export function validBizNo(s: string | null | undefined): boolean {
  const d = digits(s);
  if (d.length !== 10) return false;
  const n = [...d].map(Number);
  const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  const sum = w.reduce((t, k, i) => t + k * n[i], 0) + Math.floor((n[8] * 5) / 10);
  return (10 - (sum % 10)) % 10 === n[9];
}

const dayNo = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

/** 줄 합계가 찍힌 합계와 맞는지: 그대로, 세액을 더해서, 세액을 못 읽었으면 10%를 더해서 */
export function sumMatches(r: Pick<ReceiptNumbers, "items" | "total" | "vat">): boolean {
  const sum = r.items.reduce((s, i) => s + (num(i.amount) ? i.amount : 0), 0);
  if (!num(r.total)) return false;
  const near = (a: number) => Math.abs(a - r.total!) <= Math.max(10, r.items.length);
  return near(sum) || (num(r.vat) && r.vat > 0 ? near(sum + r.vat) : near(sum * 1.1));
}

export function receiptProblems(r: ReceiptNumbers, today: string, own: { number?: string | null; name?: string | null }[] = []): ReceiptProblem[] {
  const out: ReceiptProblem[] = [];
  const card = r.doc_type === "카드명세서";
  const items = r.items.filter((i) => num(i.amount));
  if (!card) {
    for (const i of items) {
      if (!num(i.quantity) || !num(i.unit_price) || !i.quantity || !i.unit_price || !i.amount) continue;
      const want = i.quantity * i.unit_price;
      const near = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) <= Math.max(10, Math.abs(i.quantity!));
      // 단가는 공급가, 금액은 부가세 포함(또는 반대)으로 적는 거래처도 있다
      if (near(want, i.amount) || near(want * 1.1, i.amount) || near(want, i.amount * 1.1)) continue;
      out.push({ kind: "line", text: `「${i.description.trim().slice(0, 30)}」 ${i.quantity.toLocaleString("ko-KR")} × ${won(i.unit_price)} = ${won(want)}인데 금액은 ${won(i.amount)}이에요` });
    }
  }
  if (items.length && num(r.total) && r.total !== 0 && !sumMatches({ ...r, items })) {
    const sum = items.reduce((s, i) => s + i.amount, 0);
    out.push({ kind: "sum", text: `줄 합계는 ${won(sum)}${num(r.vat) && r.vat > 0 ? `(세액 더하면 ${won(sum + r.vat)})` : ""}인데 찍힌 합계는 ${won(r.total)}이에요` });
  }
  if (num(r.vat) && num(r.total) && r.vat > 0 && r.total > 0 && r.vat > r.total / 11 + Math.max(10, items.length)) {
    out.push({ kind: "vat", text: `세액 ${won(r.vat)}이 합계 ${won(r.total)}의 11분의 1보다 커요. 합계에 부가세가 빠졌을 수 있어요` });
  }
  if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !Number.isNaN(dayNo(r.date))) {
    const d = dayNo(r.date) - dayNo(today);
    if (d > 1 || d < -370) out.push({ kind: "date", text: `날짜가 ${r.date}로 읽혔어요` });
  }
  if (!card) {
    const v = core(r.vendor), b = digits(r.business_number);
    if (own.some((o) => (b.length === 10 && digits(o.number) === b) || (core(o.name).length >= 2 && v.startsWith(core(o.name))))) {
      out.push({ kind: "self", text: "거래처가 우리 회사로 읽혔어요. 판 곳(공급자) 이름을 확인해 주세요" });
    }
  }
  return out;
}

/** 두 번 읽은 것 중 쓸 것: 문제가 적은 쪽, 같으면 두 번째(더 좋은 AI) */
export function pickReading<T extends ReceiptNumbers>(first: T, firstProblems: ReceiptProblem[], second: T, secondProblems: ReceiptProblem[]): { read: T; problems: ReceiptProblem[]; same: boolean } {
  const key = (r: ReceiptNumbers) => JSON.stringify([r.date, r.total, r.vat, r.items.map((i) => [i.quantity, i.unit_price, i.amount])]);
  const same = key(first) === key(second);
  return secondProblems.length <= firstProblems.length ? { read: second, problems: secondProblems, same } : { read: first, problems: firstProblems, same };
}

/** 지금 화면의 합계 − 종이에 찍힌 합계 (10원까지는 끝자리 차이로 본다). 찍힌 합계를 모르면 null */
export function totalGap(now: number, printed: number | null | undefined): number | null {
  if (printed == null || !Number.isFinite(printed) || !printed) return null;
  const d = Math.round(now) - Math.round(printed);
  return Math.abs(d) <= 10 ? 0 : d;
}

export type BillingNumbers = { labor_cost: number; parts: { quantity: number; unit_price: number }[] };

/** 청구서 PDF: 나눈 수리 건 합계와 찍힌 합계의 차이 (0 = 맞음, null = 찍힌 합계 모름) */
export const billingGap = (groups: BillingNumbers[], printed: number | null | undefined) =>
  totalGap(groups.reduce((s, g) => s + (g.labor_cost || 0) + g.parts.reduce((t, p) => t + p.quantity * p.unit_price, 0), 0), printed);
