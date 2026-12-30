import { cn } from "@/lib/utils";

/** 장부의 금액 글: 천 단위 쉼표, 음수는 괄호가 아니라 −, 0 은 「-」, 모르는 값(null)은 빈칸 */
export function money(n: number | null | undefined, zero = "-"): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "";
  const v = Math.round(n);
  return v === 0 ? zero : `${v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("ko-KR")}`;
}
/** 적어 넣은 글 → 숫자. 쉼표·원·빈칸을 지우고, 숫자가 아니면 null */
export function parseMoney(s: string): number | null {
  const t = s.replace(/[,\s원]/g, "").replace(/^[−–]/, "-");
  return t !== "" && /^-?\d+$/.test(t) ? Number(t) : null;
}
/**
 * 금액 한 칸. 표 안에서는 오른쪽 맞춤·같은 너비 숫자로 줄이 맞는다.
 * @param unknown 모르는 값(null)일 때 보일 글 (예: "모름"). 0 으로 치지 않는다
 * @param tone 음수를 붉게(minus) 또는 양수는 푸르게·음수는 붉게(sign)
 */
export function Money({ v, zero = "-", unknown = "", unit, tone, className }: { v: number | null | undefined; zero?: string; unknown?: string; unit?: boolean; tone?: "minus" | "sign"; className?: string }) {
  const none = v === null || v === undefined || Number.isNaN(v), n = none ? 0 : Math.round(v as number);
  return (
    <span className={cn("whitespace-nowrap tabular-nums", none || n === 0 ? "text-muted-foreground" : tone && n < 0 ? "text-rose-600 dark:text-rose-400" : tone === "sign" && n > 0 ? "text-sky-700 dark:text-sky-300" : undefined, className)}>
      {none ? unknown : money(n, zero)}{unit && !none && n !== 0 ? "원" : ""}
    </span>
  );
}
