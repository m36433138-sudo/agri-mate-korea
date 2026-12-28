/** 물어보기에서 화면과 서버가 같이 쓰는 것. 다른 것을 가져오지 않는 작은 순수 파일 (첫 화면 묶음에 들어간다) */

export type SourceKind = "customer" | "machine" | "repair" | "part" | "diagram" | "error" | "note" | "book" | "board" | "visits" | "calendar" | "work" | "sales" | "receivables" | "guide" | "start";
/** 답에 붙는 근거. n = 답 속 [자료 n]. book 은 옛 화면도 읽도록 id·title·page 를 같이 둔다 */
export type Source = { n: number; kind: SourceKind; label: string; url: string; id?: string; title?: string; page?: number };

/** DB 함수나 화면이 준 모양을 못 박지 않은 JSON (모양은 0141 의 ask_* 가 정한다) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;

/** 화면 글을 AI에 보내지 않는 주소: 원가표·급여·주민번호·기록이 보이는 곳. 화면 이름만 보낸다 */
export const PRIVATE_ROUTES = /^\/(price-book|hr|pay|payroll|salary|users|my-page|audit|ai-usage|location-history|leave|trash|privacy|documents|my-docs)(\/|$)/;

/** 글 속 [자료 1, 2] 의 번호들 */
export const citeNumbers = (text: string): number[] => [...text.matchAll(/\[자료([^\]\n]*)\]/g)].flatMap((m) => (m[1].match(/\d+/g) ?? []).map(Number));
/** 답이 실제로 가리킨 근거만 */
export function citedIn(text: string, list: Source[]): Source[] {
  const ns = new Set(citeNumbers(text));
  return list.filter((s) => ns.has(s.n));
}
