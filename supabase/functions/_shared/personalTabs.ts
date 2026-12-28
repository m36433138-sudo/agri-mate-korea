/**
 * 「기계 입, 출고 현황」 시트의 개인 탭(탭 이름 = 직원 이름, 본인이 출퇴근 시각을 적는다)은 본인과 관리자만 연다.
 * google-sheets 함수가 쓰고 시험이 그대로 부른다.
 */
export type TabPerson = { name: string; user_id: string | null };
const key = (s: string) => s.normalize("NFC").replace(/\s+/g, "").toLowerCase();
/** 탭이 어떤 직원의 것인지: 이름과 같거나 「이름(지점)」 꼴 */
export const ownersOfTab = <T extends TabPerson>(tab: string, people: T[]): T[] =>
  people.filter((p) => { const n = key(p.name), t = key(tab); return n.length > 1 && (t === n || t.startsWith(`${n}(`) || t.startsWith(`${n}（`)); });
/** 막아야 하면 이유, 열어도 되면 null */
export function personalTabRefusal(tab: string, people: TabPerson[], me: { userId: string; admin: boolean }): string | null {
  const owners = ownersOfTab(tab, people);
  if (!owners.length || me.admin || owners.some((o) => o.user_id === me.userId)) return null;
  return "다른 직원의 출퇴근 탭은 본인과 관리자만 볼 수 있어요";
}
