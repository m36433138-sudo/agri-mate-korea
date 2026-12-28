/** 세금·보험: 낼 돈을 모아 보여 주고, 고지서와 다르면 까닭을 적고, 낸 날을 남긴다. 신고·납부는 여기서 하지 않는다 */
import { useState } from "react";
import { ChevronRight, Download, FileText } from "lucide-react";
import { toast } from "sonner";
import { MoreMenu } from "@/components/page/MoreMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { todayKst } from "@/lib/kstDate";
import { dayText, ledgerRows, monthLabel, monthShort, signed, totalRows, type PayMonth, type Remit } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { Card, Chip, Field, Note, PayDialog, Tile, Won, WonInput } from "./PayParts";
import { saveXlsx, useCall } from "./payrollData";

const daysUntil = (d: string, today: string) => Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);
const amount = (r: Remit) => r.billed ?? r.employee_part + r.company_part;
const TO: Record<string, string> = { 소득세: "홈택스", 지방소득세: "위택스", 국민연금: "공단 고지서", 건강보험: "공단 고지서", 고용보험: "공단 고지서", 산재보험: "공단 고지서" };

export function RemitBoard({ m, month }: { m: PayMonth | undefined; month: string }) {
  const [open, setOpen] = useState<string | null>(null), log = useCall("log_payroll_export"), today = todayKst();
  if (!m) return <Skeleton className="h-80 rounded-3xl" />;
  const run = m.run, done = run?.status === "확정", left = m.remits.filter((r) => !r.paid_on), row = m.remits.find((r) => r.id === open);
  const save = async (what: string, file: string, sheets: () => Record<string, (string | number)[][]>) => { try { await log.mutateAsync({ p_run: run!.id, p_what: what }); } catch { return; } await saveXlsx(`${file}_${m.company!.name}_${month}.xlsx`, sheets()); };
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><h2 className="text-lg font-bold">세무사에게 넘길 자료</h2>
          <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground [word-break:keep-all]">{done ? `${monthLabel(month)} 급여의 합계예요. 이름이 없는 파일이라 메신저로 보내도 괜찮아요.` : "금액을 확정하면 여기서 합계 엑셀을 받을 수 있어요."}</p></div>
          {done && <MoreMenu actions={[{ label: "사람별 임금대장 엑셀", icon: FileText, onSelect: () => void save("사람별 임금대장", "임금대장", () => ({ 임금대장: ledgerRows(m), 합계: totalRows(m) })) }]} />}</div>
        {done && <Button className="mt-4 h-12 w-full gap-2 rounded-2xl text-base font-bold sm:w-auto sm:px-6" disabled={log.isPending} onClick={() => void save("이름 없는 합계", "급여합계", () => ({ 합계: totalRows(m) }))}><Download className="h-5 w-5" />합계 엑셀 받기</Button>}
        {done && <p className="mt-2 text-xs leading-relaxed text-muted-foreground">⋯ 안의 사람별 임금대장에는 이름과 금액이 다 들어 있어요. 받은 사람과 시각이 기록에 남아요.</p>}
      </Card>

      {m.remits.length > 0 && (
        <Card className="px-2 pb-2 sm:px-2">
          <h2 className="px-3 text-[17px] font-bold">낼 돈 {left.length ? <span className="text-sm font-semibold text-muted-foreground">{left.length}가지 남음</span> : <Chip tone="green">다 냈어요</Chip>}</h2>
          <ul className="mt-1">{m.remits.map((r) => {
            const d = daysUntil(r.due_on, today), diff = r.billed == null ? 0 : r.billed - r.employee_part - r.company_part;
            return (
              <li key={r.id}><button type="button" onClick={() => setOpen(r.id)} className="flex min-h-16 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-foreground/[0.04]">
                <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">{r.kind}{r.paid_on ? <Chip tone="green">{dayText(r.paid_on)} 냄</Chip> : <Chip tone={d < 0 ? "red" : d <= 7 ? "amber" : "gray"}>{d < 0 ? `${-d}일 지남` : d === 0 ? "오늘까지" : `${dayText(r.due_on)}까지`}</Chip>}{diff !== 0 && <Chip tone={r.diff_note ? "gray" : "amber"}>고지서와 다름</Chip>}</span>
                  <span className="mt-0.5 block text-[13px] text-muted-foreground">{monthShort(r.base_month)}분 · {TO[r.kind]}</span></span>
                <Won n={amount(r)} className={cn("shrink-0 text-[15px] font-bold", r.paid_on && "text-muted-foreground")} /><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button></li>
            );
          })}</ul>
        </Card>
      )}
      <Note>신고와 납부는 홈택스·위택스·은행에서 해요. 여기서는 낼 돈을 미리 알려 주고, 낸 날만 적어요. 보험료는 공단 고지서 금액이 맞고, 차이는 다음 달 급여나 정산에서 맞춰요.</Note>
      {row && <RemitDialog r={row} can={m.can} onClose={() => setOpen(null)} />}
    </div>
  );
}

function RemitDialog({ r, can, onClose }: { r: Remit; can: boolean; onClose: () => void }) {
  const call = useCall("save_payroll_remit"), ours = r.employee_part + r.company_part;
  const [billed, setBilled] = useState<number | null>(r.billed), [note, setNote] = useState(r.diff_note ?? ""), [on, setOn] = useState(r.paid_on ?? "");
  const diff = billed == null ? 0 : billed - ours, bill = TO[r.kind] === "공단 고지서";
  return (
    <PayDialog title={`${monthShort(r.base_month)}분 ${r.kind}`} onClose={onClose} saving={call.isPending}
      onSave={can ? () => call.mutate({ p: { id: r.id, billed, diff_note: note, paid_on: on || null } }, { onSuccess: () => { toast.success("저장했어요"); onClose(); } }) : undefined}>
      <div className="grid grid-cols-2 gap-2.5"><Tile label="직원에게서 뗀 돈"><Won n={r.employee_part} /></Tile><Tile label="회사가 내는 돈"><Won n={r.company_part} /></Tile></div>
      <Tile label="우리 계산으로 낼 돈" sub={`${dayText(r.due_on)}까지 · ${TO[r.kind]}`}><Won n={ours} /></Tile>
      <Field label={bill ? "고지서에 적힌 금액" : "실제로 신고한 금액"} hint="우리 계산과 같으면 비워 두세요."><WonInput value={billed} onChange={setBilled} label="고지 금액" disabled={!can} /></Field>
      {diff !== 0 && <><Note tone="warn">우리 계산보다 <Won n={diff} sign={signed} />예요.</Note><Field label="다른 까닭" hint="중간 입사·퇴사, 정산, 가산금처럼 나중에 봐도 알 수 있게 적어 주세요."><Input value={note} maxLength={300} disabled={!can} onChange={(e) => setNote(e.target.value)} className="h-11 rounded-xl" /></Field></>}
      <Field label="낸 날" hint={r.bank ? "통장 거래와 이어져 있어요. 바꾸려면 통장·자금에서 짝을 먼저 풀어 주세요." : "은행에서 낸 뒤에 적어 주세요. 비우면 「안 냄」이에요."}><Input type="date" value={on} max={todayKst()} disabled={!can || r.bank} onChange={(e) => setOn(e.target.value)} className="h-11 rounded-xl" /></Field>
      {!on && can && <Button variant="outline" className="h-11 rounded-xl" onClick={() => setOn(todayKst())}>오늘 냈어요</Button>}
    </PayDialog>
  );
}
