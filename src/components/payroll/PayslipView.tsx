import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { atText, dayText, docHours, docTitle, hm, monthLabel, payslipHtml, won, type PayDoc } from "@/lib/payroll";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import { cn } from "@/lib/utils";
import { Note } from "./PayParts";

/** 임금명세서 한 장 (본인 화면과 급여 담당 화면이 같다) */
export function PayslipView({ d }: { d: PayDoc }) {
  const fixed = d.kind === "정정";
  const part = (side: "지급" | "공제", total: number) => (
    <section className="rounded-2xl border">
      <h3 className="border-b px-4 py-2.5 text-[15px] font-bold">{side === "지급" ? "받는 돈" : "빼는 돈"}</h3>
      <ul className="divide-y">
        {d.lines.filter((l) => l.side === side).map((l) => (
          <li key={l.code + l.name} className="px-4 py-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-[15px]">{l.name}{l.qty != null && l.unit && <span className="ml-1.5 text-sm text-muted-foreground">{l.unit === "시간" ? hm(Math.round(l.qty * 60)) : `${l.qty}일`}</span>}</span>
              <span className={cn("shrink-0 text-[15px] font-semibold tabular-nums", fixed && l.was !== l.amount && "text-primary")}>{won(l.amount)}</span>
            </div>
            {fixed && l.was !== l.amount ? <p className="mt-0.5 text-[13px] text-muted-foreground">고치기 전 {won(l.was)}</p> : l.formula && <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground [word-break:keep-all]">{l.formula}</p>}
          </li>
        ))}
        {!d.lines.some((l) => l.side === side) && <li className="px-4 py-3 text-sm text-muted-foreground">없어요</li>}
      </ul>
      <p className="flex justify-between border-t bg-foreground/[0.03] px-4 py-2.5 text-[15px] font-bold"><span>{side} 합계</span><span className="tabular-nums">{won(total)}</span></p>
    </section>
  );
  const info: [string, string][] = ([["이름", d.name], ["생년월일", d.birth ?? ""], ["사원번호", d.emp_no], ["하는 일", d.job ?? ""], ["지점", d.branch ?? ""], ["입사일", d.join ?? ""], ["근태 계산 기간", d.period_from ? `${dayText(d.period_from)} ~ ${dayText(d.period_to)}` : ""],
    ["통상시급", `${d.hourly.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}원`], ...docHours(d)] as [string, string][]).filter(([, v]) => v);
  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-foreground px-5 py-5 text-background">
        <p className="text-sm opacity-70">{docTitle(d)} · {d.company}</p>
        <p className="mt-1 text-3xl font-bold tabular-nums">{won(d.net)}</p>
        <p className="mt-1 text-sm opacity-80">{fixed ? `${dayText(d.pay_date)}에 ${d.diff! >= 0 ? `${won(d.diff)}을 더 드려요` : `${won(-d.diff!)}이 줄어요`}` : `월급날 ${dayText(d.pay_date)}`}</p>
      </div>
      {fixed && <Note tone="info"><b>고친 까닭</b> {d.reason}</Note>}
      {d.memo && <Note tone="info">{d.memo}</Note>}
      {part("지급", d.gross)}{part("공제", d.deducted)}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-2xl border px-4 py-3.5 sm:grid-cols-3">{info.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="text-sm font-medium [word-break:keep-all]">{v}</dd></div>)}</dl>
      <p className="text-xs leading-relaxed text-muted-foreground">통상시급은 {d.ordinary.toLocaleString("ko-KR")}원 ÷ {d.monthly_hours}시간이에요. {monthLabel(d.month)} 급여이고 지급일은 {d.pay_date}이에요.{d.issued_at && ` ${atText(d.issued_at)}에 나왔어요.`}</p>
      <Button variant="outline" className="h-12 w-full gap-2 rounded-xl" onClick={() => void printHtmlDocument(payslipHtml(d))}><Printer className="h-4 w-4" />인쇄 · PDF로 저장</Button>
    </div>
  );
}
