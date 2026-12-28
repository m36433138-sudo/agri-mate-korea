import { maskResident } from "@/lib/hometaxExcel";
import { vatLabel } from "../../supabase/functions/_shared/flows/vat_prep.ts";

/** 부가세 준비: 숫자는 SQL _vat_ready(0144)가 세고, 여기서는 사람이 읽을 줄과 세무사 엑셀로 바꾼다. 모두 「예상」이다 */
export { vatLabel };
type NV = { n: number; vat: number };
type NS = { n: number; supply: number };
export type VatReady = {
  company: string; from: string; to: string; key: string; has_rules: boolean;
  sales: { n: number; tax: NS & NV; zero: NS; free: NS; inter: NS & NV; no_customer: number; uploaded: string | null; last: string | null };
  loose: { n: number; supply: number; vat: number; over_n: number; ask_n: number };
  buys: { n: number; open: number; invoice: NS & NV; card: NV; no_deduct: number; no_deduct_n: number; ask: number; ask_n: number; only_book: NV; ok: number; card_no_vat: number; uploaded: string | null; last: string | null };
  out_vat: number; in_vat: number; diff: number; zero_book: number; unknown: number; mj_unknown: number; farm_n: number; zero_unconfirmed: number; prepaid: number;
  task: { id: string; state: string; amount: number | null; done_on: string | null; updated_at: string; memo: string | null } | null;
};
export type BuyRow = { src: string; id: string; d: string; party: string | null; biz_no: string | null; item: string | null; supply: number; vat: number; state: "공제" | "공제 안 됨" | "확인 필요" | "장부에만"; reason: string | null; category: string | null; linked: boolean };
export type DiffRow = { customer_id: string; name: string | null; book_supply: number; book_vat: number; inv_supply: number; inv_vat: number; reason: string | null; by: string | null };
export type SaleRow = { d: string; party: string; biz_no: string | null; tax_type: string; supply: number; vat: number; inter: boolean };
export type VatDetail = { buys: BuyRow[]; free_buys: { d: string; party: string; biz_no: string | null; supply: number }[]; sales: SaleRow[]; diffs: DiffRow[] };
export type ZeroRow = { d: string; src: string; customer_id: string | null; name: string | null; branch: string | null; item: string | null; qty: number | null; supply: number; company_id: string | null; cls: string; model: string | null; serial: string | null; proof: boolean };
export type ZeroData = {
  rows: ZeroRow[]; monthly: { ym: string; cls: string; n: number; qty: number; supply: number }[];
  people: { id: string; name: string | null; branch: string | null; proof: boolean; n: number; supply: number }[];
  proofs: { id: string; customer_id: string; kind: string; checked_on: string; valid_until: string | null; photo_path: string | null; memo: string | null; by: string | null }[];
  rules: { item_class: string; zero_ok: boolean; basis: string | null; valid_from: string; by: string | null }[];
};
export const DIFF_REASONS = ["카드·현금영수증으로 받음", "계산서를 나중에 끊음", "다른 기간 거래", "원장을 고쳐야 함", "그 밖"] as const;
export const FARM_KINDS = ["농업경영체 등록", "농업회사법인·영농조합", "기타"] as const;

/** 고를 수 있는 신고 기간: 가장 가까운 기한의 기간이 맨 앞 */
export function vatKeys(today: string, quarters = false): string[] {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)), out: string[] = [];
  let [yy, h] = m <= 1 ? [y - 1, 2] : m <= 7 ? [y, 1] : [y, 2];
  for (let i = 0; i < 4; i++) {
    out.push(`${yy}h${h}`);
    if (quarters) out.push(`${yy}q${h * 2}`, `${yy}q${h * 2 - 1}`);
    if (h === 1) { yy -= 1; h = 2; } else h = 1;
  }
  return out;
}

export type VatLine = { label: string; value: number; sign: 1 | -1 | 0; sub?: string; strong?: boolean };
/** 계산이 어떻게 나왔는지 한 줄씩. sign 을 곱해 다 더하면 diff 가 된다 */
export function vatLines(r: VatReady): VatLine[] {
  const b = r.buys, n = (x: number, u = "건") => `${x.toLocaleString("ko-KR")}${u}`;
  const out: VatLine[] = [
    { label: "끊은 매출 계산서의 부가세", value: r.sales.tax.vat, sign: 1, sub: `과세 ${n(r.sales.tax.n, "장")}${r.sales.inter.n ? ` · 우리 사업자끼리 ${n(r.sales.inter.n, "장")} 포함` : ""}` },
    { label: "계산서 없이 판 과세 매출", value: r.loose.vat, sign: 1, sub: `고객 ${n(r.loose.n, "명")} · 카드·현금영수증·현금` },
    { label: "받은 매입 계산서의 부가세", value: b.invoice.vat, sign: -1, sub: `홈택스 ${n(b.n, "장")}` },
    { label: "카드·현금영수증의 부가세", value: b.card.vat, sign: -1, sub: n(b.card.n) },
    { label: "공제 안 되는 것", value: b.no_deduct, sign: 1, sub: `접대·승용차 등 ${n(b.no_deduct_n)}` },
  ];
  if (b.ask_n) out.push({ label: "공제되는지 아직 안 정한 것", value: b.ask, sign: 1, sub: `${n(b.ask_n)} · 정할 때까지 빼지 않아요` });
  return out;
}
export const diffLabel = (v: number) => (v < 0 ? "돌려받을 돈 (예상)" : v > 0 ? "낼 돈 (예상)" : "낼 돈이 없어요 (예상)");

/** 셀에 주민번호 꼴이 있으면 가린다 */
const clean = <T extends Record<string, unknown>>(rows: T[]) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" ? maskResident(v) : v])) as T);
export type SheetOut = { name: string; rows: Record<string, unknown>[] };
export function taxPack(company: string, r: VatReady, d: VatDetail, z: ZeroData): SheetOut[] {
  const buys = (s: BuyRow["state"], inv?: boolean) => d.buys.filter((b) => b.state === s && (inv === undefined || (b.src === "계산서") === inv))
    .map((b) => ({ 날짜: b.d, 증빙: b.src, 거래처: b.party ?? "", 사업자번호: b.biz_no ?? "", 내용: b.item ?? "", 분류: b.category ?? "", 공급가액: b.supply, 세액: b.vat, ...(b.reason ? { 이유: b.reason } : {}) }));
  const unconfirmed = z.rules.filter((x) => !x.basis).map((x) => x.item_class);
  const info: Record<string, unknown>[] = [
    { 항목: "사업자", 내용: company }, { 항목: "신고 기간", 내용: `${vatLabel(r.key)} (${r.from} ~ ${r.to})` },
    ...vatLines(r).map((l) => ({ 항목: l.label, 내용: l.sign === -1 ? -l.value : l.value, 비고: l.sub ?? "" })),
    { 항목: diffLabel(r.diff), 내용: r.diff, 비고: "매출세액 − 매입세액. 세무사 확인 전 예상 금액" },
    ...(r.prepaid ? [{ 항목: "예정고지로 낸 돈", 내용: r.prepaid, 비고: "위 금액에서 빼지 않았어요" }] : []),
    { 항목: "영세율 매출(원장)", 내용: r.zero_book, 비고: `농민 확인이 없는 고객 ${r.farm_n}명` },
    { 항목: "장부에만 있는 매입 부가세", 내용: r.buys.only_book.vat, 비고: `홈택스 계산서를 못 찾은 ${r.buys.only_book.n}건. 공제에 넣지 않았어요` },
    ...(r.buys.card_no_vat ? [{ 항목: "부가세가 안 적힌 카드 지출", 내용: r.buys.card_no_vat, 비고: "얼마인지 몰라 공제에 넣지 않았어요" }] : []),
    { 항목: "사업자를 모르는 거래", 내용: r.unknown, 비고: "어느 사업자 것인지 안 정해 이 자료에서 빠졌어요" },
    ...(unconfirmed.length ? [{ 항목: "세무사 확인이 필요한 것", 내용: "영세율 적용 품목", 비고: `${unconfirmed.join(", ")}: 영세 고객에게 판 것을 모두 영세율로 두었어요` }] : []),
  ];
  const sheets: SheetOut[] = [
    { name: "안내", rows: info },
    { name: "매출 계산서", rows: d.sales.map((s) => ({ 작성일: s.d, 거래처: s.party, 사업자번호: s.biz_no ?? "", 과세구분: s.tax_type === "영세" ? "영세율" : s.tax_type, 공급가액: s.supply, 세액: s.vat, 비고: s.inter ? "우리 사업자끼리" : "" })) },
    { name: "원장과 다른 고객", rows: d.diffs.map((x) => ({ 고객: x.name ?? "", 원장공급가: x.book_supply, 원장세액: x.book_vat, 계산서공급가: x.inv_supply, 계산서세액: x.inv_vat, 차이: x.book_vat - x.inv_vat, 이유: x.reason ?? "" })) },
    { name: "매입 계산서", rows: buys("공제", true) },
    { name: "면세 매입", rows: d.free_buys.map((b) => ({ 작성일: b.d, 거래처: b.party, 사업자번호: b.biz_no ?? "", 공급가액: b.supply })) },
    { name: "카드·현금영수증", rows: buys("공제", false) },
    { name: "공제 안 되는 것", rows: buys("공제 안 됨") },
    { name: "확인 필요", rows: buys("확인 필요") },
    { name: "장부에만 있는 매입", rows: buys("장부에만") },
    { name: "영세율 판매", rows: z.rows.filter((x) => x.company_id === r.company).map((x) => ({ 날짜: x.d, 고객: x.name ?? "", 종류: x.cls, 품목: x.item ?? "", 기종: x.model ?? "", 제조번호: x.serial ?? "", 수량: x.qty ?? 1, 금액: x.supply, 농민확인: x.proof ? "확인함" : "없음" })) },
    { name: "월별 영세율 판매액", rows: monthlyZero(z.rows.filter((x) => x.company_id === r.company)) },
  ];
  return sheets.map((s) => ({ name: s.name, rows: clean(s.rows.length ? s.rows : [{ 안내: "해당하는 것이 없어요" }]) }));
}
/** 달 × 품목 종류: 수량과 금액 */
export function monthlyZero(rows: ZeroRow[]) {
  const m = new Map<string, { 달: string; 종류: string; 건수: number; 수량: number; 금액: number }>();
  for (const x of rows) {
    const k = `${x.d.slice(0, 7)}|${x.cls}`, o = m.get(k) ?? { 달: x.d.slice(0, 7), 종류: x.cls, 건수: 0, 수량: 0, 금액: 0 };
    o.건수 += 1; o.수량 += Number(x.qty ?? 1); o.금액 += x.supply; m.set(k, o);
  }
  return [...m.values()].sort((a, b) => a.달.localeCompare(b.달) || a.종류.localeCompare(b.종류));
}
