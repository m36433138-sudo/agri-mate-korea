/** 세무사가 준 소득세를 한 번에 넣기. 전산은 소득세를 셈하지 않는다 (세액표를 확실한 원문으로 못 구했고, 세무사 금액이 기준이다) */
import { useState } from "react";
import { toast } from "sonner";
import { amountsOf, monthShort, won, type PayMonth } from "@/lib/payroll";
import { Note, PayDialog, WonInput } from "./PayParts";
import { useCall } from "./payrollData";

export function TaxDialog({ m, onClose }: { m: PayMonth; onClose: () => void }) {
  const save = useCall<number>("edit_payroll");
  const [v, setV] = useState<Record<string, number | null>>(() => Object.fromEntries(m.slips.map((s) => [s.id, s.lines.some((l) => l.item_code === "itax" && l.filled) ? amountsOf(s).itax ?? 0 : null])));
  const [was] = useState(v);
  const rows = m.slips.filter((s) => v[s.id] != null && v[s.id] !== was[s.id]).map((s) => ({ slip_id: s.id, amount: v[s.id]! })), left = m.slips.filter((s) => v[s.id] == null).length;
  const go = () => save.mutate({ p_run: m.run!.id, p_rev: m.run!.rev, p: { op: "itax_all", rows } }, { onSuccess: () => { toast.success(`${rows.length}명의 소득세를 넣었어요`, left ? { description: `아직 ${left}명이 남았어요` } : undefined); onClose(); } });
  return (
    <PayDialog title={`${monthShort(m.month)} 소득세`} onClose={onClose} onSave={go} saving={save.isPending} blocked={rows.length ? [] : ["금액을 넣은 사람이 없어요"]} hint="세무사가 준 급여대장의 「소득세」 칸을 그대로 옮겨 적어 주세요. 뗄 세금이 없는 사람은 0을 넣어요.">
      <ul className="divide-y rounded-2xl border">
        {m.slips.map((s) => <li key={s.id} className="flex items-center gap-3 px-3.5 py-2.5"><span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{s.emp_name}</span><span className="block text-[13px] text-muted-foreground tabular-nums">{s.prev?.itax != null ? `${monthShort(m.prev_month!)}에는 ${won(s.prev.itax)}` : `세금 붙는 급여 ${won(s.gross - s.tax_free)}`}</span></span>
          <WonInput label={`${s.emp_name} 소득세`} value={v[s.id] ?? null} onChange={(n) => setV({ ...v, [s.id]: n })} placeholder="0" className="w-32 shrink-0" /></li>)}
      </ul>
      <Note>지방소득세는 소득세의 10%로 저절로 들어가요 (10원 아래는 버려요).</Note>
    </PayDialog>
  );
}
