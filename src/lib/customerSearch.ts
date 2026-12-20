// 고객관리 검색: 이름·연락처·주소. 띄어 쓴 낱말은 모두 맞아야 해서
// 「김철수 대덕」처럼 이름과 마을로 동명이인을 좁힐 수 있다.
// 연락처는 하이픈 없이 숫자만 쳐도 찾는다(01012345678 → 010-1234-5678).

export type SearchableCustomer = {
  name: string;
  phone?: string | null;
  phone2?: string | null;
  address?: string | null;
};

const digits = (s: string) => s.replace(/\D/g, "");

function tokenMatches(c: SearchableCustomer, token: string): boolean {
  const t = token.toLowerCase();
  const texts = [c.name, c.phone, c.phone2, c.address];
  if (texts.some((v) => typeof v === "string" && v.toLowerCase().includes(t))) return true;
  // 숫자·하이픈만 있는 낱말은 연락처 숫자끼리 비교 (3자리 이상)
  if (/^[\d-]+$/.test(token)) {
    const d = digits(token);
    if (d.length >= 3) return [c.phone, c.phone2].some((p) => !!p && digits(p).includes(d));
  }
  return false;
}

export function customerMatches(c: SearchableCustomer, query: string): boolean {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  return tokens.every((t) => tokenMatches(c, t));
}

export function filterCustomers<T extends SearchableCustomer>(rows: T[] | undefined, query: string): T[] {
  if (!rows) return [];
  if (!query.trim()) return rows;
  return rows.filter((c) => customerMatches(c, query));
}
