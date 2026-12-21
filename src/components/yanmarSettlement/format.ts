/** 얀마 정산 화면들이 같이 쓰는 날짜·금액 글자 */
export const day = (d: string | null | undefined) => (d ? `${d.slice(2, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}` : null);
export const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
export const fmtMoney = (n: number | null | undefined) => (n == null ? "" : Math.abs(Math.round(n)).toLocaleString("ko-KR"));
export const parseMoney = (s: string): number | null => { const d = s.replace(/[^0-9]/g, "").slice(0, 13); return d ? Number(d) : null; };
