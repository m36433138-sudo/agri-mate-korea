/** 도면은 수만 장이어도 기종명은 백여 가지라, 같은 이름은 한 번만 계산한다 */
function remember<T>(work: (name: string) => T): (name?: string | null) => T {
  const seen = new Map<string, T>();
  return (name) => {
    const key = name ?? "";
    if (!seen.has(key)) seen.set(key, work(key));
    return seen.get(key)!;
  };
}

/** 도면 분류: YT488은 따로, YT490·5101·5113(공용 엔진 포함)은 하나로 묶는다. */
export const modelGroup = remember((name): string => {
  if (!name) return "";
  const yt = name.toUpperCase().match(/\bYT(488|490|5101|5113)(AR|A|R)?\b/);
  if (yt) {
    const suffix = yt[2] ?? "";
    if (yt[1] === "488") return "YT488" + suffix;
    return ["YT490", "YT5101", "YT5113"].map(m => m + suffix).join(" / ");
  }
  return name;
});

/** 여러 기종이 함께 쓰는 공용 책(예: YH470·570·5101 커터, AW465·473·573 커터): 각 기종 버튼에 모두 보이게 한다 */
const SHARED_BOOKS: Record<string, string[]> = {
  "YH470 / YH570 / YH5101": ["YH470 / YH570", "YH5101"],
  "AW465 / AW473 / AW573": ["AW465 / AW573", "AW473"],
  "YR06 / YR08": ["YR06", "YR08"], // 6조·8조 이앙기 실물 사진 (같은 차체)
};

const FULL_MODEL = /^([A-Z]{1,4})\s?(\d{1,5}[A-Z0-9-]*)$/;
const BARE_MODEL = /^\d{2,5}[A-Z0-9-]*$/;

/**
 * 기종명 쓰는 방식을 하나로: 「YH6140/7140」·「YH6140, 7140」·「yh6140 / yh7140」 → 「YH6140 / YH7140」.
 * 앞 기종의 영문자를 숫자만 쓴 기종에 이어 붙인다. 기종 번호가 아닌 이름(「어라운드 뷰 카메라」 등)은 그대로 둔다.
 */
export const canonicalModelName = remember((name): string => {
  const raw = name.trim();
  if (!raw) return "";
  const parts = raw.toUpperCase().split(/\s*[/,·、]\s*|\s+(?=[A-Z]{1,4}\d)/).map((t) => t.trim()).filter(Boolean);
  if (parts.length < 2) return raw;
  const out: string[] = [];
  let prefix = "";
  for (const t of parts) {
    const full = FULL_MODEL.exec(t);
    if (full) { prefix = full[1]; out.push(full[1] + full[2]); continue; }
    if (prefix && BARE_MODEL.test(t)) { out.push(prefix + t); continue; }
    return raw;
  }
  return out.join(" / ");
});

/** 공용 엔진(YT488·490·5101·5113)처럼 여러 기종에 걸친 도면이면 해당 기종들을 펼쳐 반환 */
export const modelsOf = remember((rawName): string[] => {
  const name = canonicalModelName(rawName);
  if (!name) return [];
  if (SHARED_BOOKS[name]) return SHARED_BOOKS[name];
  // YT488·490 묶음이 들어간 공용 책만 펼친다. 「YT6135 / YT6145」 같은 한 권짜리 책은 버튼 하나로 둔다.
  const yt = name.toUpperCase().match(/\bYT\d{3,4}(?:AR|A|R)?\b/g);
  if (yt && yt.length > 1 && yt.some((m) => m.startsWith("YT488") || modelGroup(m) !== m)) {
    const set = new Set<string>();
    yt.forEach((m) => set.add(modelGroup(m)));
    return Array.from(set);
  }
  return [modelGroup(name)];
});

/** 도면 분류 탭 순서 */
export const DIAGRAM_CATEGORIES = ["이앙기", "콤바인", "트랙터", "부속장치"] as const;
export type DiagramCategory = (typeof DIAGRAM_CATEGORIES)[number];

const categoryByName = remember((name): DiagramCategory | null => {
  const m = name.trim().toUpperCase();
  if (/^(YH|AW)/.test(m)) return "콤바인";
  if (/^(YT|EG)/.test(m)) return "트랙터";
  return /^(VP|YR)/.test(m) ? "이앙기" : null;
});

/**
 * 기종명 앞글자로 분류: YH·AW 콤바인, YT·EG 트랙터, VP·YR 이앙기.
 * 앞글자로 모르면 등록된 기계 종류를 따르고, 그 외(로타리·방제기 등)는 부속장치.
 */
export function categoryOf(modelName?: string | null, machineType?: string | null): DiagramCategory {
  const byName = categoryByName(modelName);
  if (byName) return byName;
  const t = machineType ?? "";
  if (t.includes("이앙기")) return "이앙기";
  if (t.includes("콤바인")) return "콤바인";
  if (t.includes("트랙터")) return "트랙터";
  return "부속장치";
}

/** 제조사: 얀마가 기본이고 LS·TYM·대동·구보다 등 타사 도면은 따로 고른다 */
export const DIAGRAM_BRANDS = ["얀마", "LS", "TYM", "대동", "구보다", "존디어", "삼원", "기타"] as const;
export function brandOf(manufacturer?: string | null): string {
  const m = (manufacturer ?? "").trim();
  if (/^(?:john[ -]?deere|jd|존\s*디어)$/i.test(m)) return "존디어";
  return m || "얀마";
}

/**
 * 얀마 YR 이앙기 이름을 계열과 사양 글자로 나눈다. 기계는 「YR6DZA-F」, 책은 「YR6DA」처럼 적혀 있어
 * 부품책이 나뉘지 않는 Z·T·F와 한국 표시(KR)는 빼고 A·G·R 같은 글자만 남긴다. 이앙기가 아니면 null.
 */
export function planterModel(name: string): { series: string; flags: string } | null {
  const m = name.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/KR$/, "").match(/^(YR\d{1,2}D?)([A-Z]*)$/);
  return m && { series: m[1], flags: [...new Set(m[2].replace(/[ZTF]/g, ""))].sort().join("") };
}

/** 얀마 트랙터 모델은 뒤 사양 중 변경형·자율주행 표기를 구분한다. 이앙기 책은 그 사양 글자가 기계에도 있어야 맞는다. */
export function matchesModel(name: string, machine: string) {
  const book = planterModel(name), planter = planterModel(machine);
  if (book && planter) return book.series === planter.series && [...book.flags].every(f => planter.flags.includes(f));
  if (/^(YT|EG)\d+(AR|A|R)?$/.test(name) && /^(YT|EG)\d+/.test(machine)) {
    return name === machine.match(/^(?:YT|EG)\d+(?:AR|A|R)?/)?.[0];
  }
  return machine.startsWith(name) || name.startsWith(machine);
}
