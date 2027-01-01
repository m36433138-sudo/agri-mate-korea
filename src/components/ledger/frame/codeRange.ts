/** 코드 구간: 조회 조건의 「102~110」. 한쪽만 적으면 그 번호 하나, 「~110」 은 처음부터, 「102~」 는 끝까지 */
export type CodeRange = { from: string; to: string };
/** 적은 글 → 구간. 「102~110」 「102-110」 「102 110」 「102」. 숫자가 아니거나 비었으면 null, 앞뒤가 바뀌었으면 바로잡는다 */
export function parseCodeRange(text: string): CodeRange | null {
  const t = text.trim().replace(/\s*[~\-–〜]\s*/g, "~").replace(/\s+/g, "~");
  if (!t) return null;
  const parts = t.split("~");
  if (parts.length > 2 || !parts.every((x) => /^\d{0,6}$/.test(x)) || parts.every((x) => !x)) return null;
  const [a, b] = parts.length === 1 ? [parts[0], parts[0]] : parts;
  const from = a || "", to = b || "";
  return from && to && Number(from) > Number(to) ? { from: to, to: from } : { from, to };
}
export const codeRangeText = (r: CodeRange | null | undefined) => (!r || (!r.from && !r.to) ? "" : r.from === r.to ? r.from : `${r.from}~${r.to}`);
/** 번호가 구간 안인지 (숫자로 견준다: 「98000」 은 「101~97999」 밖) */
export function inCodeRange(code: string | number, r: CodeRange | null | undefined): boolean {
  if (!r || (!r.from && !r.to)) return true;
  const n = Number(code);
  return Number.isFinite(n) && (!r.from || n >= Number(r.from)) && (!r.to || n <= Number(r.to));
}
