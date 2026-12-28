import type { ReceiptCheck } from "@/lib/receiptCheck";
import { deductText, proofView, type NoDeduct, type Proof } from "@/lib/expenseProof";

/** 예전에 쓰던 분류. 지난 지출을 읽을 수 있게 목록에는 두고 새로 고를 때는 「세금·공과금」과 「수수료」로 나눈다 */
export const OLD_CATEGORY = "세금·수수료";
/** 지출 분류 (AI 판독 함수 read-receipt 와 같은 목록) */
export const EXPENSE_CATEGORIES = [
  "부품 매입", "유류비", "차량 유지", "공구·장비", "소모품", "식대", "복리후생", "접대", "여비·교통", "운송·택배",
  "통신비", "전기·수도·가스", "임대료", "보험료", "세금·공과금", "수수료", "수선", "교육", "이자", "경조사", "광고·인쇄", "기타", OLD_CATEGORY,
] as const;
/** 고르는 목록: 예전 분류는 그 줄이 이미 그 분류일 때만 */
export const categoryChoices = (current?: string | null) => EXPENSE_CATEGORIES.filter((c) => c !== OLD_CATEGORY || c === current);
export const CATEGORY_HINT: Record<string, string> = {
  식대: "직원끼리 먹은 밥", 복리후생: "직원 간식·회식·작업복·건강검진", 접대: "손님·거래처와 먹은 밥, 선물(부가세 공제 안 됨)", "여비·교통": "출장 숙박·버스·주차",
  "세금·공과금": "재산세·자동차세·협회비·과태료", 수수료: "세무사·법무사·은행·카드 수수료", 수선: "건물·사무실·기계 고친 것", 교육: "얀마 교육비·강의", 이자: "대출 이자", 경조사: "축의금·조의금·화환", "공구·장비": "공구와 값나가는 장비",
};

export type Expense = {
  id: string;
  expense_date: string;
  vendor: string | null;
  business_number: string | null;
  category: string;
  description: string;
  quantity: number | null;
  unit_price: number | null;
  amount: number;
  vat: number | null;
  payment_method: string | null;
  branch: string | null;
  notes: string | null;
  receipt_path: string | null;
  receipt_group: string | null;
  source: string;
  created_at: string;
  card_id?: string | null;
  used_by?: string | null;
  /** 증빙·부가세 공제 (0143). 규칙은 src/lib/expenseProof.ts */
  proof_type?: Proof | null;
  vat_deductible?: boolean | null;
  no_deduct_reason?: NoDeduct | null;
  guests?: string | null;
  proof_checked_by?: string | null;
};

export type ReceiptRead = {
  doc_type?: "영수증" | "거래명세서" | "세금계산서" | "카드명세서" | "기타" | null;
  card_last4?: string | null;
  statement_balance?: number | null;
  vendor: string | null;
  business_number: string | null;
  date: string | null;
  payment_method: string | null;
  total: number | null;
  vat: number | null;
  /** 서버가 검산한 결과 (예전 함수 응답에는 없다) */
  check?: ReceiptCheck;
  items: { date?: string | null; merchant?: string | null; description: string; quantity: number | null; unit_price: number | null; amount: number; category: string }[];
};

const isDate = (s: string | null | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/**
 * AI가 읽은 영수증 → 저장할 지출 줄. 금액 0원 줄(메모·안내문)은 빼고,
 * 줄이 하나도 없으면 합계로 한 줄 만든다. 날짜를 못 읽으면 오늘.
 */
export function receiptToRows(r: ReceiptRead, today: string, extra: { receipt_path: string | null; receipt_group: string }) {
  const date = isDate(r.date) ? r.date! : today;
  const cat = (c: string) => ((EXPENSE_CATEGORIES as readonly string[]).includes(c) ? c : "기타");
  let items = r.items.filter((i) => Number.isFinite(i.amount) && i.amount !== 0);
  if (items.length === 0 && r.total) items = [{ description: r.vendor ? `${r.vendor} 결제` : "영수증", quantity: null, unit_price: null, amount: r.total, category: "기타" }];
  // 카드명세서는 줄마다 이용일·가맹점이 다르다
  return items.map((i) => ({
    expense_date: isDate(i.date) ? i.date! : date,
    vendor: i.merchant?.trim() || r.vendor,
    business_number: r.business_number,
    payment_method: r.payment_method,
    category: cat(i.category),
    description: i.description.trim(),
    quantity: i.quantity,
    unit_price: i.unit_price,
    amount: Math.round(i.amount),
    vat: null as number | null,
    source: "ai",
    ...extra,
  }));
}

/**
 * 영수증에 찍힌 부가세를 줄마다 금액 비율로 나눈다(합계는 찍힌 값 그대로).
 * 줄 합계가 찍힌 합계와 다르거나 부가세가 합계의 1/11을 넘으면 믿을 수 없어 비워 둔다.
 */
export function spreadVat<T extends { amount: number; vat: number | null }>(rows: T[], total: number | null | undefined, vat: number | null | undefined): T[] {
  const sum = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
  if (!vat || vat <= 0 || !total || Math.abs(sum - total) > 1 || vat > total / 11 + 1 || rows.some((r) => r.vat != null || r.amount < 0)) return rows;
  let left = Math.round(vat);
  return rows.map((r, i) => { const v = i === rows.length - 1 ? left : Math.min(left, Math.round((vat * r.amount) / sum)); left -= v; return { ...r, vat: v }; });
}

/** 분류별 합계 (큰 순) */
export function totalsByCategory(rows: Pick<Expense, "category" | "amount">[]) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.category, (m.get(r.category) ?? 0) + Number(r.amount || 0));
  return [...m.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
}

/** 엑셀로 내보낼 표 (머리글 + 줄 + 합계) */
export function expenseSheet(rows: Expense[]): (string | number)[][] {
  const head = ["날짜", "거래처", "사업자번호", "분류", "내용", "수량", "단가", "금액", "부가세", "결제수단", "증빙", "부가세 공제", "누구와", "지점", "메모"];
  const body = rows.map((r) => [
    r.expense_date, r.vendor ?? "", r.business_number ?? "", r.category, r.description,
    r.quantity ?? "", r.unit_price ?? "", Number(r.amount), r.vat ?? "", r.payment_method ?? "", proofView(r).proof ?? "", deductText(r), r.guests ?? "", r.branch ?? "", r.notes ?? "",
  ]);
  const total = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
  return [head, ...body, ["합계", "", "", "", "", "", "", total, ...Array(head.length - 8).fill("")]];
}
