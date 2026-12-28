/**
 * 아침 알림 한 통의 글 (due-digest 함수와 시험이 같이 쓴다).
 * 잠금 화면에도 보이므로 금액은 넣지 않는다. 제목에 적힌 이름과 날짜만.
 */
export type DigestLine = { title: string; days: number };
/** claim_due_digest 한 줄: 이 사람에게 오늘 새로 알릴 기한들 */
export type DigestRow = { user_id: string; n: number; overdue: number; today_n: number; lines: DigestLine[] };

const when = (d: number) => (d < 0 ? `${-d}일 지남` : d === 0 ? "오늘" : d === 1 ? "내일" : `${d}일 뒤`);
const SHOW = 3;

export function digestMessage(r: DigestRow): { title: string; body: string; url: string; tag: string } {
  const soon = r.n - r.overdue - r.today_n;
  // 급한 것부터 센다: 오늘까지인 것 → 지난 것 → 다가오는 것
  const parts = [r.today_n && `오늘까지 ${r.today_n}가지`, r.overdue && `지난 것 ${r.overdue}가지`, soon && `다가오는 것 ${soon}가지`].filter(Boolean);
  const order = [...r.lines].sort((a, b) => Number(a.days < 0) - Number(b.days < 0) || a.days - b.days);
  const more = r.n - Math.min(order.length, SHOW);
  return {
    title: `기한 알림 · ${parts.join(", ")}`,
    body: order.slice(0, SHOW).map((l) => `${when(l.days)} ${l.title}`).join("\n") + (more > 0 ? `\n외 ${more}가지` : ""),
    url: "/due",
    tag: "due-digest",
  };
}
