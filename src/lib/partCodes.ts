/**
 * 품번 가족: 같은 부품의 정품·YNK(얀마코리아 제작)·사제(-GM, 우리 회사)와 설계 변경(구품번 → 신품번).
 * - 1A0750-40670-YNK : 일본 정품이 너무 비싸 얀마코리아가 따로 만든 것
 * - 1A0750-40670-GM  : 우리 회사가 들여온 사제 (품번을 우리가 붙인다)
 * - 25666-123 → 25667-123, 끝자리 0→1→2… : 설계 변경으로 번호가 바뀐 경우가 많다 (도면에서는 4 → 4-1)
 */
export type PartVariant = "정품" | "YNK" | "사제";

export const normCode = (c: string | null | undefined) => (c ?? "").trim().toUpperCase().replace(/\s+/g, "");

/** 품번 끝의 -YNK / -GM 을 떼어 본래 품번과 종류를 돌려준다 */
export function splitVariant(code: string): { base: string; variant: PartVariant } {
  const c = normCode(code);
  const m = c.match(/^(.*?)-?(YNK|GM)$/);
  if (m && m[1]) return { base: m[1].replace(/-$/, ""), variant: m[2] === "YNK" ? "YNK" : "사제" };
  return { base: c, variant: "정품" };
}

export const ynkCode = (base: string) => `${normCode(base)}-YNK`;
export const gmCode = (base: string) => `${normCode(base)}-GM`;
export const variantCodes = (code: string) => { const { base } = splitVariant(code); return [base, ynkCode(base), gmCode(base)]; };

/**
 * 번호 규칙으로 본 「설계 변경일 수 있는」 품번 후보 (재고·공급가표에서 찾아 이름이 같은 것만 쓴다)
 * - 첫 마디 숫자 ±1, ±2 (25666 → 25667)
 * - 마지막 글자 숫자 0~9 (…40670 → …40671)
 */
export function patternCandidates(code: string): string[] {
  const { base } = splitVariant(code);
  const out = new Set<string>();
  const segs = base.split("-");
  const head = segs[0].match(/^(.*?)(\d+)$/);
  if (head && segs.length > 1) {
    const [, pre, num] = head;
    for (const d of [-2, -1, 1, 2]) {
      const n = Number(num) + d;
      if (n < 0) continue;
      out.add([`${pre}${String(n).padStart(num.length, "0")}`, ...segs.slice(1)].join("-"));
    }
  }
  const last = base.match(/^(.*)(\d)$/);
  if (last) for (let d = 0; d <= 9; d++) out.add(`${last[1]}${d}`);
  out.delete(base);
  return [...out];
}

/** 이름이 같은 부품인지 (띄어쓰기·괄호·쉼표 무시, 앞 4글자 이상 같으면) */
export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = (s: string | null | undefined) => (s ?? "").replace(/[\s,()（）[\]·.-]/g, "").toUpperCase();
  const x = n(a), y = n(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const k = Math.min(x.length, y.length, 6);
  return k >= 4 && x.slice(0, k) === y.slice(0, k);
}

export type CodeLink = { id?: string; old_code: string; new_code: string; kind: string; source: string; note?: string | null };

/** 설계 변경 사슬: 이 품번에서 앞으로(신품번)·뒤로(구품번) 이어진 번호들 (최대 5단계) */
export function linkChain(code: string, links: CodeLink[]): { newer: string[]; older: string[] } {
  const c = splitVariant(code).base;
  const walk = (start: string, dir: "new" | "old") => {
    const seen: string[] = []; let cur = start;
    for (let i = 0; i < 5; i++) {
      const nx = links.find((l) => (dir === "new" ? normCode(l.old_code) === cur : normCode(l.new_code) === cur));
      if (!nx) break;
      const nextCode = normCode(dir === "new" ? nx.new_code : nx.old_code);
      if (nextCode === c || seen.includes(nextCode)) break;
      seen.push(nextCode); cur = nextCode;
    }
    return seen;
  };
  return { newer: walk(c, "new"), older: walk(c, "old") };
}

/** 같은 도면에서 그림 번호 n 과 n-1 이 둘 다 있으면 n-1 은 설계 변경품 */
export function isRevisionCallout(no: string | null | undefined, allNos: Set<string>): boolean {
  const m = (no ?? "").match(/^(\d+)-1$/);
  return !!m && allNos.has(m[1]);
}
