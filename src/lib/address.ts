/**
 * 주소: 우편번호 검색(다음 우편번호 서비스) 결과 → 우편번호·기본 주소, 그리고 상세주소를 붙인 한 줄 주소.
 * customers.address 는 지금처럼 한 줄 전체 주소(지도·인쇄가 쓴다), address_detail 은 고칠 때 다시 나누려고 따로 둔다.
 */
export type PostcodeResult = {
  zonecode: string; roadAddress: string; jibunAddress: string; autoJibunAddress?: string;
  userSelectedType: "R" | "J"; bname?: string; buildingName?: string; apartment?: "Y" | "N";
};

/** 고른 주소(도로명/지번)와 참고 항목(동·건물명)까지 */
export function addressFromPostcode(d: PostcodeResult): { zip: string; base: string } {
  if (d.userSelectedType === "J") return { zip: d.zonecode, base: d.jibunAddress || d.autoJibunAddress || d.roadAddress };
  const extra = [d.bname && /[동로가]$/.test(d.bname) ? d.bname : "", d.buildingName && d.apartment === "Y" ? d.buildingName : ""].filter(Boolean).join(", ");
  return { zip: d.zonecode, base: extra ? `${d.roadAddress} (${extra})` : d.roadAddress };
}

export const composeAddress = (base: string, detail: string) => [base.trim(), detail.trim()].filter(Boolean).join(" ");

/** 저장된 한 줄 주소에서 상세주소를 떼어 기본 주소로 */
export function splitAddress(full: string | null | undefined, detail: string | null | undefined): { base: string; detail: string } {
  const f = (full ?? "").trim(), d = (detail ?? "").trim();
  if (d && f.endsWith(d)) return { base: f.slice(0, f.length - d.length).trim(), detail: d };
  return { base: f, detail: d && !f ? d : f.includes(d) ? "" : d };
}

/** 주민등록번호 입력: 숫자만 13자리, 6자리 뒤에 「-」 */
export function formatResident(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 13);
  return d.length > 6 ? `${d.slice(0, 6)}-${d.slice(6)}` : d;
}
export const residentComplete = (v: string) => v.replace(/\D/g, "").length === 13;

/** 사업자등록번호 000-00-00000 */
export function formatBusinessNumber(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 10);
  if (d.length <= 3) return d;
  if (d.length <= 5) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;
}
