import { useState, type Ref } from "react";
import { cn } from "@/lib/utils";
import { parseMoney } from "./Money";

export type MoneyBoxProps = {
  /** 금액. 비었으면 null */
  value: number | null;
  onChange: (v: number | null) => void;
  /** Enter 를 치면 (다음 칸으로) */
  onEnter?: () => void;
  /** 표 안의 칸: 테두리 없이 줄 높이에 맞춘다 */
  dense?: boolean;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** 음수도 받는다 (기본은 0 이상) */
  minus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  id?: string;
  className?: string;
};
/** 「+」 = 000: 커서 자리와 상관없이 끝에 0 셋을 붙인다 (회계 프로그램의 금액 칸 버릇) */
export const plusZeros = (text: string) => (/\d/.test(text) ? `${text.replace(/[,\s]/g, "")}000` : text);
const fmt = (v: number | null) => (v === null ? "" : `${v < 0 ? "-" : ""}${Math.abs(v).toLocaleString("ko-KR")}`);
/**
 * 금액 칸: 쉼표를 저절로 찍고, 「+」 를 누르면 000 이 붙는다. 숫자가 아닌 글은 받지 않는다.
 * <MoneyBox label="차변" value={dr} onChange={setDr} onEnter={next} dense />
 */
export function MoneyBox({ value, onChange, onEnter, dense, label, minus, invalid, inputRef, className, ...rest }: MoneyBoxProps) {
  const [text, setText] = useState<string | null>(null);
  const take = (raw: string) => {
    const t = raw.replace(/[^\d-]/g, "").replace(/(?!^)-/g, ""), clean = minus ? t : t.replace(/-/g, "");
    setText(clean === "" || clean === "-" ? clean : fmt(parseMoney(clean)));
    onChange(clean === "" || clean === "-" ? null : parseMoney(clean));
  };
  return (
    <input {...rest} ref={inputRef} type="text" inputMode="numeric" autoComplete="off" aria-label={label} aria-invalid={invalid || undefined} value={text ?? fmt(value)}
      onChange={(e) => take(e.target.value)} onFocus={(e) => e.target.select()} onBlur={() => setText(null)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "+") { e.preventDefault(); take(plusZeros(e.currentTarget.value)); }
        else if (e.key === "Enter" && onEnter) { e.preventDefault(); onEnter(); }
      }}
      className={cn("w-full min-w-0 bg-transparent text-right tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
        dense ? "h-9 rounded-none px-2.5 text-[13px] focus-visible:bg-primary/[0.06] focus-visible:[box-shadow:inset_0_0_0_2px_hsl(var(--ring))]" : "h-11 rounded-xl border bg-card px-3 text-base focus-visible:ring-2 focus-visible:ring-ring md:h-9 md:rounded-[8px] md:px-2.5 md:text-[13px]",
        invalid && "[box-shadow:inset_0_0_0_1px_hsl(var(--destructive))]", className)} />
  );
}
