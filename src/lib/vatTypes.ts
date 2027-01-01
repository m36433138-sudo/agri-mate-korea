/**
 * 부가세 과세유형 번호 (매출 11~24, 매입 51~64). 매입매출전표입력·매입매출장·신고서가 이 표 하나를 쓴다.
 * 번호·이름·증빙·세율은 회계 프로그램 설명서의 「매출유형별/매입유형별 입력방법」 표(128~129쪽)에서 옮겼다. 표에 없는 규칙은 만들지 않는다.
 * 세액 셈은 지금 전산과 같다: 공급가액 × 10% 를 원 단위로 반올림 (purchases.ts vatTotals), 공급대가에서 거꾸로는 ÷ 1.1 반올림 (taxType.ts taxSplit).
 */
import type { ManualVat, TradeRow, VatPay } from "./ledgerBooks";

export type VatSide = "sale" | "buy";
/** tax = 10%, zero = 영세율 0%, free = 면세(해당 없음) */
export type VatTax = "tax" | "zero" | "free";
export type VatProof = "invoice" | "bill" | "card" | "cash" | "none";
export type VatType = {
  code: string; side: VatSide; name: string; tax: VatTax; /** 거래 증빙 */ proof: VatProof; /** 쉬운 설명 */ say: string;
  /** 손으로 적을 때 고를 수 있는지. false 면 why 에 까닭 */ use: boolean; why?: string;
  /** 공급가액 칸에 부가세가 든 금액(공급대가)을 적으면 나눠 주는 유형 */ gross?: boolean;
};
const T = (code: string, name: string, tax: VatTax, proof: VatProof, say: string, more: Partial<VatType> = {}): VatType => ({ code, side: code < "50" ? "sale" : "buy", name, tax, proof, say, use: true, ...more });
export const VAT_TYPES: VatType[] = [
  T("11", "과세", "tax", "invoice", "세금계산서를 끊어 준 매출"),
  T("12", "영세", "zero", "invoice", "영세율 세금계산서를 끊어 준 매출 (농업인에게 판 농기계)"),
  T("13", "면세", "free", "bill", "계산서를 끊어 준 면세 매출"),
  T("14", "건별", "tax", "none", "세금계산서도 현금영수증도 없이 판 과세 매출. 부가세가 든 금액을 적으면 나눠 줘요", { gross: true }),
  T("15", "종합", "tax", "none", "간이과세자의 매출", { use: false, why: "간이과세자만 쓰는 유형이에요" }),
  T("16", "수출", "zero", "none", "외국에 직접 수출한 매출"),
  T("17", "카과", "tax", "card", "카드로 받은 과세 매출"),
  T("18", "카면", "free", "card", "카드로 받은 면세 매출"),
  T("19", "카영", "zero", "card", "카드로 받은 영세율 매출"),
  T("20", "면건", "free", "none", "계산서 없이 판 면세 매출"),
  T("21", "전자", "tax", "none", "전자화폐로 받은 매출", { use: false, why: "전자화폐 매출은 쓰지 않아요" }),
  T("22", "현과", "tax", "cash", "현금영수증을 끊어 준 과세 매출"),
  T("23", "현면", "free", "cash", "현금영수증을 끊어 준 면세 매출"),
  T("24", "현영", "zero", "cash", "현금영수증을 끊어 준 영세율 매출"),
  T("51", "과세", "tax", "invoice", "세금계산서를 받은 매입"),
  T("52", "영세", "zero", "invoice", "영세율 세금계산서를 받은 매입"),
  T("53", "면세", "free", "bill", "계산서를 받은 면세 매입"),
  T("54", "불공", "tax", "invoice", "세금계산서는 받았지만 부가세를 돌려받지 못하는 매입. 까닭을 골라요"),
  T("55", "수입", "tax", "invoice", "세관장이 끊어 준 수입세금계산서", { use: false, why: "수입세금계산서는 분개가 달라서 세무사와 따로 적어요" }),
  T("56", "금전", "tax", "none", "금전등록기 영수증", { use: false, why: "금전등록기 영수증은 지금 매입세액을 돌려받지 못해요" }),
  T("57", "카과", "tax", "card", "카드로 낸 과세 매입"),
  T("58", "카면", "free", "card", "카드로 낸 면세 매입"),
  T("59", "카영", "zero", "card", "카드로 낸 영세율 매입"),
  T("60", "면건", "free", "none", "계산서 없이 산 면세 매입"),
  T("61", "현과", "tax", "cash", "현금영수증을 받은 과세 매입"),
  T("62", "현면", "free", "cash", "현금영수증을 받은 면세 매입"),
  T("63", "복지", "tax", "card", "복지카드로 낸 매입", { use: false, why: "복지카드는 쓰지 않아요" }),
  T("64", "매세", "tax", "invoice", "매입자가 끊은 세금계산서", { use: false, why: "매입자발행세금계산서는 세무사와 따로 적어요" }),
];
const BY = new Map(VAT_TYPES.map((t) => [t.code, t]));
export const vatType = (code: string | null | undefined): VatType | undefined => (code ? BY.get(code) : undefined);
export const vatSide = (code: string): VatSide | null => BY.get(code)?.side ?? null;
/** 「11 과세」 */
export const vatTypeText = (code: string | null | undefined) => { const t = vatType(code); return t ? `${t.code} ${t.name}` : code ?? ""; };
export const VAT_TAX_TEXT: Record<VatTax, string> = { tax: "10%", zero: "0%", free: "없음" };
/** 고를 수 있는 유형 (탭: 전체·매출·매입) */
export const usableTypes = (side?: VatSide) => VAT_TYPES.filter((t) => t.use && (!side || t.side === side));

/**
 * 공제받지 못하는 매입세액의 까닭 (54 불공). 차례와 이름은 설명서 「공제받지못할매입세액명세서」(314~315쪽)의 항목 그대로다.
 * 번호는 그 차례일 뿐이고, 신고서 서식의 칸은 부가세 화면(vatForm)이 정한다.
 */
export const NO_DEDUCT: { no: string; name: string }[] = [
  { no: "1", name: "필요적 기재사항 누락" }, { no: "2", name: "사업과 직접 관련 없는 지출" }, { no: "3", name: "비영업용 소형 승용 자동차 구입과 유지" }, { no: "4", name: "접대비와 비슷한 비용" },
  { no: "5", name: "면세사업 관련" }, { no: "6", name: "토지의 자본적 지출" }, { no: "7", name: "사업자등록 전 매입세액" }, { no: "8", name: "금, 구리 스크랩 거래계좌 미사용" },
];
export const noDeductName = (no: string | null | undefined) => NO_DEDUCT.find((r) => r.no === no)?.name ?? null;

const round = (n: number) => Math.sign(n) * Math.round(Math.abs(n));
/** 공급가액 → 부가세. 과세만 10%, 영세·면세는 0 */
export const vatOf = (code: string, supply: number): number => (BY.get(code)?.tax === "tax" ? round(supply * 0.1) : 0);
/** 부가세가 든 금액(공급대가) → 공급가액과 부가세 */
export function splitGross(code: string, total: number): { supply: number; vat: number } {
  if (BY.get(code)?.tax !== "tax") return { supply: total, vat: 0 };
  const supply = round(total / 1.1);
  return { supply, vat: total - supply };
}
/** 유형에 따른 분개유형의 처음 값: 카드 유형은 카드, 나머지는 외상 */
export const defaultPay = (code: string): VatPay => (BY.get(code)?.proof === "card" ? "card" : "credit");
/** 분개유형 번호 (1 현금 2 외상 3 혼합 4 카드). 0 분개없음은 쓰지 않는다: 장부에 안 들어가는 전표를 만들지 않으려고 */
export const PAY_CODES: { no: string; pay: VatPay; name: string; say: string }[] = [
  { no: "1", pay: "cash", name: "현금", say: "현금으로 주고받았어요" }, { no: "2", pay: "credit", name: "외상", say: "외상매출금이나 외상매입금으로 잡아요" },
  { no: "3", pay: "mix", name: "혼합", say: "상대 계정을 아래에서 직접 적어요" }, { no: "4", pay: "card", name: "카드", say: "카드로 주고받았어요" },
];
export const payName = (pay: VatPay | null | undefined) => PAY_CODES.find((p) => p.pay === pay)?.name ?? "";

/** 부가세 칸의 문제. 저장을 막는다 (서버의 HINT gl_vat 와 같은 규칙) */
export function vatProblems(v: Pick<ManualVat, "type" | "supply" | "vat" | "total" | "no_deduct">): string[] {
  const t = BY.get(v.type), out: string[] = [];
  if (!t) return ["유형 번호를 골라 주세요"];
  if (!t.use) out.push(`${t.code} ${t.name}: ${t.why}`);
  if (!v.supply) out.push("공급가액을 적어 주세요");
  if (t.tax !== "tax" && v.vat) out.push(`${t.code} ${t.name}은 부가세가 없는 유형이에요`);
  if (t.tax === "tax" && v.supply && !v.vat) out.push("부가세가 0원이에요. 부가세가 없는 거래면 영세나 면세 유형을 골라 주세요");
  if (v.supply && v.vat && Math.sign(v.supply) !== Math.sign(v.vat)) out.push("공급가액과 부가세의 부호가 달라요");
  if (v.total !== v.supply + v.vat) out.push("합계가 공급가액 더하기 부가세와 달라요");
  if (t.code === "54" && !noDeductName(v.no_deduct)) out.push("돌려받지 못하는 까닭을 골라 주세요");
  if (t.code !== "54" && v.no_deduct) out.push("까닭은 54 불공에만 적어요");
  return out;
}
/** 알려 주기만 하는 것: 세금계산서의 세액과 끝전이 다를 수 있어 막지 않는다 */
export function vatNotes(v: Pick<ManualVat, "type" | "supply" | "vat">): string[] {
  const want = vatOf(v.type, v.supply);
  return BY.get(v.type)?.tax === "tax" && v.vat && Math.abs(v.vat - want) > 10 ? [`부가세가 공급가액의 10%(${want.toLocaleString("ko-KR")}원)와 달라요. 세금계산서의 금액이 맞는지 봐 주세요`] : [];
}

/**
 * 장부에 든 거래의 유형 번호. 전산이 만든 전표는 세금 구분(과세·영세·면세)만 알기 때문에 증빙을 보고 번호를 정한다.
 * sure = false: 증빙을 아직 몰라 짐작한 번호 (매입매출장이 「확인 전」으로 보인다). code = null: 부가세 신고에 들어갈 증빙이 없는 과세 매입.
 */
export function tradeType(r: Pick<TradeRow, "side" | "code" | "kind" | "proof" | "no_deduct">): { code: string | null; sure: boolean; why?: string } {
  const base = BY.get(r.code);
  if (r.kind === "manual" && base) return { code: base.code, sure: true };
  const tax: VatTax = base?.tax ?? "tax", p = r.proof;
  const pick = (m: Record<VatTax, string>) => m[tax];
  if (r.side === "sale") {
    if (p.card) return { code: pick({ tax: "17", zero: "19", free: "18" }), sure: true };
    if (p.cash_receipt) return { code: pick({ tax: "22", zero: "24", free: "23" }), sure: true };
    if (p.invoice === true) return { code: pick({ tax: "11", zero: "12", free: "13" }), sure: true };
    if (p.invoice === false) return tax === "zero" ? { code: "12", sure: false, why: "영세율인데 이어진 세금계산서가 없어요" } : { code: pick({ tax: "14", zero: "12", free: "20" }), sure: true };
    return { code: pick({ tax: "11", zero: "12", free: "13" }), sure: false, why: "세금계산서와 아직 맞춰 보지 않았어요" };
  }
  if (p.card) return p.deduct === false && tax === "tax" ? { code: null, sure: true, why: "공제받지 않는 카드 매입" } : { code: pick({ tax: "57", zero: "59", free: "58" }), sure: p.deduct !== null || tax !== "tax", why: p.deduct === null && tax === "tax" ? "공제받을지 아직 정하지 않았어요" : undefined };
  if (p.cash_receipt) {
    if (tax === "zero") return { code: null, sure: false, why: "현금영수증 영세율 매입은 유형 번호가 없어요" };
    return p.deduct === false && tax === "tax" ? { code: null, sure: true, why: "공제받지 않는 현금영수증 매입" } : { code: tax === "tax" ? "61" : "62", sure: p.deduct !== null || tax !== "tax", why: p.deduct === null && tax === "tax" ? "공제받을지 아직 정하지 않았어요" : undefined };
  }
  if (p.invoice === true) return { code: tax === "tax" && (p.deduct === false || !!r.no_deduct) ? "54" : pick({ tax: "51", zero: "52", free: "53" }), sure: true };
  if (p.invoice === false) return tax === "free" ? { code: "60", sure: true } : { code: null, sure: true, why: "세금계산서가 없는 매입" };
  return { code: pick({ tax: "51", zero: "52", free: "53" }), sure: false, why: "세금계산서와 아직 맞춰 보지 않았어요" };
}
