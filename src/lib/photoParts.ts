/** 부품 사진 여러 장 → 부품 목록 (read-part-label 결과를 사진마다 합친다) */

export type LabelMatch = { read: string; part_code: string; part_name: string | null; source: string };
export type LabelRead = { codes: string[]; matches: LabelMatch[] };

export type PhotoPart = {
  /** 같은 부품을 묶는 열쇠 (대문자·영숫자만) */ key: string;
  code: string;
  name: string | null;
  /** 재고·도면에서 찾은 번호인지 (못 찾으면 읽은 글자 그대로) */ known: boolean;
  source: string | null;
  /** 몇 장의 사진에서 읽었는지 */ photos: number;
  /** 같은 라벨에서 나온 다른 후보 (예: -YNK) — 기본은 안 고름 */ alt: boolean;
  /** 이 작업에 이미 넣은 부품 */ already: boolean;
  checked: boolean;
  qty: number;
};

export const partKey = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, "");

/**
 * 사진 한 장 결과를 지금 목록에 더한다. 이미 있는 부품은 사진 수만 올리고 직원이 고른 것·수량은 그대로 둔다.
 * 라벨 하나에 후보가 여럿이면 읽은 번호와 같은 것(없으면 첫째)만 고르고, 이미 넣은 부품은 고르지 않는다.
 */
export function addLabelRead(list: PhotoPart[], read: LabelRead, existing: Iterable<string> = []): PhotoPart[] {
  const have = new Set([...existing].map(partKey));
  const out = list.map((p) => ({ ...p }));
  const seenThisPhoto = new Set<string>();
  const bump = (p: Omit<PhotoPart, "photos" | "checked" | "qty" | "already">, wantChecked: boolean) => {
    if (seenThisPhoto.has(p.key)) return;
    seenThisPhoto.add(p.key);
    const cur = out.find((x) => x.key === p.key);
    if (cur) {
      cur.photos += 1;
      // 다른 사진에서 본 번호와 같은 부품이면 후보가 아니다
      if (cur.alt && !p.alt) { cur.alt = false; if (!cur.already) cur.checked = true; }
      return;
    }
    const already = have.has(p.key);
    out.push({ ...p, photos: 1, already, checked: wantChecked && !already, qty: 1 });
  };
  for (const code of read.codes) {
    const ms = read.matches.filter((m) => m.read === code);
    if (!ms.length) {
      bump({ key: partKey(code), code: code.trim().toUpperCase(), name: null, known: false, source: null, alt: false }, false);
      continue;
    }
    const exact = ms.findIndex((m) => partKey(m.part_code) === partKey(code));
    const first = exact >= 0 ? exact : 0;
    ms.forEach((m, i) => bump({ key: partKey(m.part_code), code: m.part_code, name: m.part_name, known: true, source: m.source, alt: i !== first }, i === first));
  }
  // 코드 목록에 없이 대조만 된 줄도 놓치지 않는다
  for (const m of read.matches) if (!read.codes.includes(m.read)) {
    bump({ key: partKey(m.part_code), code: m.part_code, name: m.part_name, known: true, source: m.source, alt: false }, true);
  }
  return out;
}

/** 넣을 부품 줄 (부품명이 없으면 번호를 이름으로) */
export function chosenParts(list: PhotoPart[], prices: Map<string, number | null> = new Map()) {
  return list.filter((p) => p.checked && p.qty > 0).map((p) => ({
    part_code: p.code, part_name: p.name?.trim() || p.code, quantity: p.qty, unit_price: prices.get(p.code) ?? 0,
  }));
}
