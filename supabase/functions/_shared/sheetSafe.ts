/**
 * 구글 시트로 보내는 값과 자리를 확인한다 (google-sheets 함수가 쓰고 시험이 그대로 부른다).
 * 화면이 보낸 글자는 주소(범위)에 그대로 넣지 않고, 칸에는 글로만 들어가게 한다.
 */
/** 탭 이름을 범위에 쓰는 꼴로: 작은따옴표를 두 번 적어 다른 탭으로 새지 않게 한다 */
export const tabRef = (name: string) => `'${name.replace(/'/g, "''")}'`;

/** 줄 번호: 1 이상의 정수만 */
export function rowNo(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,6}$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 200_000) throw new Error("시트의 줄 번호가 올바르지 않아요");
  return n;
}
/** 칸 이름: A~ZZ 만 */
export function colName(v: unknown): string {
  if (typeof v !== "string" || !/^[A-Z]{1,2}$/.test(v)) throw new Error("시트의 칸 이름이 올바르지 않아요");
  return v;
}

/** 앱이 스스로 만드는 수식은 이것뿐: 칼갈이 사진 보기 줄 */
const OUR_LINK = /^=HYPERLINK\("https:\/\/cs\.gwangmun\.com\/[A-Za-z0-9/?=&_-]*","사진 \d{1,3}장"\)$/;
/** 사람이 적은 글이 시트에서 수식으로 돌지 않게 한다. 숫자·날짜·「-」 는 그대로 */
export function cellValue(v: unknown): string | number | boolean {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "boolean") return v;
  const s = (typeof v === "string" ? v : JSON.stringify(v)).slice(0, 5000);
  if (OUR_LINK.test(s)) return s;
  return /^\s*[=+@]/.test(s) || /^\s*-(?!\s*$|[\d.,]+\s*$)/.test(s) ? `'${s}` : s;
}
export function cellValues(v: unknown): (string | number | boolean)[] {
  if (!Array.isArray(v) || v.length > 30) throw new Error("시트에 적을 값이 올바르지 않아요");
  return v.map(cellValue);
}

/** 돈이 적힌 탭(현금출납부, 통장, 급여 …)은 통장·자금 권한이 있어야 읽는다 */
export const isMoneyTab = (tab: string) => /현금|출납|통장|자금|급여|월급|연봉|대출/.test(tab.normalize("NFC").replace(/\s+/g, ""));

/** 화면에 돌려줄 오류: 우리가 적은 한국말만. 구글이 준 글(시트 주소가 들어 있다)은 기록에만 남긴다 */
export function sheetError(e: unknown): string {
  const m = e instanceof Error ? e.message : "";
  return /^[^A-Za-z]*[가-힣]/.test(m) ? m : "구글 시트와 주고받지 못했어요. 잠시 뒤 다시 해 주세요";
}
