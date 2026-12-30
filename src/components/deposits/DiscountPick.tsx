import { useState } from "react";
import { Chip, MoneyInput } from "@/components/bank/BankParts";
import { digits } from "@/components/bank/bankData";
import { won } from "@/components/purchases/purchaseData";
import { roundingDiscount } from "@/lib/paymentSlips";

/** 받고도 남는 미수를 어떻게 할지: 그대로 두기 · 끝전 할인 · 전부 할인 · 직접 적기. 고른 할인은 승인할 때 입금과 같이 저장된다 */
export function DiscountPick({ owe, paid, value, onChange }: { owe: number; paid: number; value: number; onChange: (n: number) => void }) {
  const [typing, setTyping] = useState(false);
  const rest = Math.max(0, owe - paid), tail = roundingDiscount(owe, paid);
  if (rest <= 0) return null;
  const pick = (n: number) => { setTyping(false); onChange(n); };
  return (
    <div className="space-y-2 rounded-lg border bg-background p-3">
      <p className="text-sm">받고도 <b className="tabular-nums">{won(rest)}</b>이 남아요. 어떻게 할까요?</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="남는 미수">
        <Chip on={!typing && value === 0} onClick={() => pick(0)}>그대로 미수</Chip>
        {tail > 0 && tail < rest && <Chip on={!typing && value === tail} onClick={() => pick(tail)}>끝전 할인 {won(tail)}</Chip>}
        <Chip on={!typing && value === rest} onClick={() => pick(rest)}>전부 할인 {won(rest)}</Chip>
        <Chip on={typing} onClick={() => { setTyping(true); onChange(0); }}>할인 직접 적기</Chip>
      </div>
      {typing && <MoneyInput label="할인금액" className="h-11" value={value ? value.toLocaleString("ko-KR") : ""} onChange={(v) => onChange(Math.min(digits(v), rest))} />}
      {value > 0 && <p className="text-xs text-muted-foreground tabular-nums">할인 {won(value)} · 남는 미수 {won(rest - value)}</p>}
    </div>
  );
}
