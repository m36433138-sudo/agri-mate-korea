/** 지출 증빙과 부가세 공제. 저장할 때 전산이 채우는 규칙은 SQL _proof_guess · _deduct_guess(0143)와 같다 */
export const PROOFS = ["세금계산서", "계산서", "카드", "현금영수증", "간이영수증", "없음"] as const;
export type Proof = (typeof PROOFS)[number];
export const NO_DEDUCT = ["접대", "승용차", "면세 관련", "사업과 무관", "계산서 없음"] as const;
export type NoDeduct = (typeof NO_DEDUCT)[number];
export const PROOF_HINT: Record<Proof, string> = {
  세금계산서: "홈택스에 오는 계산서(부가세 있음)", 계산서: "면세 계산서(부가세 없음)", 카드: "카드 영수증", 현금영수증: "사업자번호로 끊은 것", 간이영수증: "손으로 쓴 영수증", 없음: "영수증이 없음",
};
export const NO_DEDUCT_HINT: Record<NoDeduct, string> = {
  접대: "손님·거래처 식사와 선물", 승용차: "승용차 기름값·수리비(트럭·승합·경차는 공제돼요)", "면세 관련": "면세 품목", "사업과 무관": "회사 일이 아닌 것", "계산서 없음": "간이영수증이나 영수증 없음",
};

export type ProofRow = {
  category: string; source?: string | null; payment_method?: string | null; card_id?: string | null; amount: number; vat?: number | null;
  proof_type?: Proof | null; vat_deductible?: boolean | null; no_deduct_reason?: NoDeduct | null; proof_checked_by?: string | null; guests?: string | null;
};
export const guessProof = (r: Pick<ProofRow, "source" | "payment_method" | "card_id">): Proof | null =>
  r.source === "tax_invoice" ? "세금계산서" : r.card_id || /카드/.test(r.payment_method ?? "") ? "카드" : /현금영수증/.test(r.payment_method ?? "") ? "현금영수증" : null;
/** ok null = 사람이 골라야 한다 (기름값이 트럭인지 승용차인지 등) */
export function guessDeduct(category: string, proof: Proof | null): { ok: boolean | null; reason: NoDeduct | null } {
  if (category === "접대") return { ok: false, reason: "접대" };
  if (proof === "간이영수증" || proof === "없음") return { ok: false, reason: "계산서 없음" };
  if (proof === "계산서") return { ok: false, reason: "면세 관련" };
  if (category === "유류비" || category === "차량 유지") return { ok: null, reason: null };
  return { ok: proof ? true : null, reason: null };
}
/** 화면에 보일 값: 저장된 값이 있으면 그대로, 예전 줄은 같은 규칙으로 계산만 */
export function proofView(r: ProofRow) {
  const proof = r.proof_type ?? guessProof(r), g = guessDeduct(r.category, proof), kept = !!r.proof_checked_by || (r.vat_deductible ?? null) !== null;
  return { proof, ok: kept ? r.vat_deductible ?? null : g.ok, reason: kept ? r.no_deduct_reason ?? null : g.reason, byHand: !!r.proof_checked_by };
}
export const deductText = (r: ProofRow) => { const v = proofView(r); return v.ok === null ? "" : v.ok ? "공제" : `안 됨(${v.reason ?? "확인"})`; };
/** 부품·기계 매입 줄의 부가세는 매입 전표에서 세므로 지출 줄에는 묻지 않는다 */
export const countsInPurchase = (category: string) => /^(부품|기계|작업기) 매입$/.test(category);
/** 3만원이 넘는데 계산서·카드·현금영수증이 아니면 비용으로 인정받기 어렵다 */
export const PROOF_LIMIT = 30_000;
export const lacksProof = (r: ProofRow) => { const p = proofView(r).proof; return Number(r.amount) > PROOF_LIMIT && (p === "간이영수증" || p === "없음"); };
/** 목록에 붙일 한마디. 문제없으면 null 이라 조용하다 */
export function proofNote(r: ProofRow): { text: string; tone: "warn" | "ask" | "mute" } | null {
  const v = proofView(r);
  if (lacksProof(r)) return { text: "증빙 없음", tone: "warn" };
  if (r.category === "접대" && !r.guests) return { text: "누구와인지 적어 주세요", tone: "ask" };
  if (v.ok === false) return { text: `부가세 공제 안 됨 · ${v.reason ?? "확인"}`, tone: "mute" };
  if (v.ok === null && v.proof && Number(r.vat ?? 0) > 0) return { text: "공제되는지 골라 주세요", tone: "ask" };
  return null;
}
