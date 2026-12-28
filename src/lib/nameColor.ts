/** 사람마다 지도 핀·표의 색: 이름을 코드에 적어 두지 않고 이름에서 계산한다 (같은 이름은 늘 같은 색) */
export const NAME_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#f43f5e", "#06b6d4", "#84cc16", "#d946ef", "#f97316", "#14b8a6", "#6366f1", "#a16207"] as const;

const hash = (name: string) => { let h = 0; for (const ch of name.replace(/\s+/g, "")) h = (h * 31 + ch.codePointAt(0)!) >>> 0; return h; };
export const nameColor = (name: string | null | undefined): string => (name?.trim() ? NAME_COLORS[hash(name) % NAME_COLORS.length] : "#6b7280");

/** 한 화면에 같이 나오는 사람들: 색이 겹치면 다음 빈 색으로 옮긴다 (사람이 색 수보다 많을 때만 겹친다). 순서와 상관없이 같은 결과 */
export function nameColors(names: Iterable<string>): Map<string, string> {
  const out = new Map<string, string>(), used = new Set<number>();
  for (const n of [...new Set(names)].filter((x) => x.trim()).sort()) {
    let i = hash(n) % NAME_COLORS.length;
    for (let k = 0; used.has(i) && k < NAME_COLORS.length; k++) i = (i + 1) % NAME_COLORS.length;
    used.add(i); out.set(n, NAME_COLORS[i]);
  }
  return out;
}
