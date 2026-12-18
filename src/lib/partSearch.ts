/** JD-는 사내 표기다. 원번호 전체가 일치할 때만 재고 별칭으로 본다. */
export function jdVariants(code: string) {
  const value = code.trim().toUpperCase();
  const raw = value.replace(/^JD-/, "");
  if (!/^(?=.*\d)[A-Z0-9]{5,20}$/.test(raw)) return [value];
  return [value, value === raw ? "JD-" + raw : raw];
}

/**
 * 부품번호 검색어 → 서버 조회 조건.
 * 「77200」처럼 뒷자리만, 「12996177200」처럼 하이픈 없이 쳐도 129961-77200을 찾는다.
 */
export function partQueryVariants(term: string): string[] {
  const t = term.trim().replace(/[,()*%\\]/g, "");
  if (!t) return [];
  const out = new Set<string>([t]);
  if (/^JD-/i.test(t)) for (const v of jdVariants(t)) out.add(v);
  const bare = t.replace(/[\s-]/g, "").toUpperCase();
  if (/^[0-9A-Z]{9,14}$/.test(bare) && !t.includes("-")) {
    // 얀마 번호는 5-6 / 6-5 / 6-6 자리 묶음이라 하이픈을 넣어 본다
    for (const cut of [5, 6]) if (bare.length - cut >= 4) out.add(`${bare.slice(0, cut)}-${bare.slice(cut)}`);
  }
  return [...out];
}

/** PostgREST .or() 문자열 (부품코드·한글/영문 부품명·설계변경코드 부분 일치) */
export function inventorySearchFilter(term: string): string {
  const parts: string[] = [];
  for (const v of partQueryVariants(term)) {
    parts.push(`part_code.ilike.%${v}%`, `alt_part_code.ilike.%${v}%`);
  }
  const name = term.trim().replace(/[,()*%\\]/g, "");
  if (name) parts.push(`part_name.ilike.%${name}%`, `part_name_en.ilike.%${name}%`);
  return parts.join(",");
}

/** 수리에는 실제 창고 품번이 필요하다. 대체품·접미품으로 바꾸지 않는다. */
export function jdStockCode(code: string, inventory: { part_code: string }[]) {
  const variants = jdVariants(code);
  if (variants.length === 1) return code;
  for (const value of variants) {
    const hit = inventory.find(r => r.part_code.trim().toUpperCase() === value);
    if (hit) return hit.part_code;
  }
  return code;
}
