/** 월급날의 세 가지 저장 창: 확정 · 명세서 보내기 · 이체. 급여대장과 「순서대로 하기」가 같이 쓴다 */
import { useState } from "react";
import { Copy, Download, Loader2, Printer, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { callRpc } from "@/lib/callRpc";
import { todayKst } from "@/lib/kstDate";
import { dayText, monthShort, payslipHtml, signed, transferRows, type PayDoc, type PayMonth, type TransferRow } from "@/lib/payroll";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import { cn } from "@/lib/utils";
import { Chip, Note, PayDialog, Tile, Won } from "./PayParts";
import { fetchTransfer, pushTo, saveXlsx, useCall } from "./payrollData";

type Props = { m: PayMonth; onClose: () => void; onDone: () => void };

export function ConfirmPayDialog({ m, onClose, onDone }: Props) {
  const call = useCall<{ already: boolean }>("confirm_payroll");
  const run = m.run!, warns = m.checks.filter((c) => c.level === "warn"), blocks = m.checks.filter((c) => c.level === "block");
  const before = m.slips.reduce((n, s) => n + (s.prev_net ?? 0), 0);
  const save = () => call.mutate({ p_run: run.id, p_rev: run.rev }, { onSuccess: () => { toast.success("금액을 확정했어요", { description: "이제 명세서를 보내면 돼요" }); onDone(); } });
  return (
    <PayDialog title="금액 확정" saveLabel="확정" saving={call.isPending} onClose={onClose} onSave={save} blocked={blocks.map((b) => b.text)}
      hint="확정하면 금액이 잠기고, 명세서를 보내기 전까지만 이유를 적고 풀 수 있어요.">
      <div className="grid grid-cols-2 gap-2.5">
        <Tile label="사람 수">{m.slips.length}명</Tile><Tile label="월급날">{dayText(run.pay_date)}</Tile>
        <Tile label="지급 합계"><Won n={run.gross} /></Tile><Tile label="공제 합계"><Won n={run.deducted} /></Tile>
      </div>
      <div className="rounded-2xl border-2 border-foreground/80 px-4 py-3.5">
        <p className="text-sm text-muted-foreground">직원에게 줄 돈</p><p className="text-2xl font-bold"><Won n={run.net} /></p>
        {before > 0 && <p className="mt-0.5 text-sm text-muted-foreground">{monthShort(m.prev_month!)}보다 <Won n={run.net - before} sign={signed} /></p>}
      </div>
      {blocks.map((b) => <Note key={b.text} tone="bad">{b.text}</Note>)}
      {warns.length > 0 && <div className="space-y-2"><p className="text-sm font-bold">알고 넘어갈 것 {warns.length}가지</p>{warns.map((w) => <Note key={w.text} tone="warn">{w.text}</Note>)}</div>}
    </PayDialog>
  );
}

export function IssueDialog({ m, onClose, onDone }: Props) {
  const call = useCall<{ count: number; names: string[]; left: number }>("issue_payslips");
  const [printing, setPrinting] = useState<string | null>(null);
  const run = m.run!, left = m.slips.filter((s) => !s.issued_at), online = left.filter((s) => s.user), paper = left.filter((s) => !s.user);
  const send = (how: "사내 전산" | "종이", slips: string[]) => call.mutate({ p_run: run.id, p_slips: slips, p_how: how }, {
    onSuccess: (r) => {
      if (how === "사내 전산") void pushTo(r.names, "임금명세서가 나왔어요", `${monthShort(m.month)} 월급 명세서를 확인해 주세요`, "/my-pay", `payslip-${m.month}`);
      toast.success(how === "종이" ? "종이로 준 것으로 적었어요" : `${r.count}명에게 보냈어요`); if (r.left === 0) onDone();
    },
  });
  const print = async (id: string) => { setPrinting(id); try { await printHtmlDocument(payslipHtml(await callRpc<PayDoc>("payslip_view", { p_slip: id }))); } catch (e) { toast.error((e as Error).message); } setPrinting(null); };
  return (
    <PayDialog title="명세서 보내기" onClose={onClose} hint="각자 「내 급여」 화면에서 자기 것만 봐요. 휴대폰 알림에는 금액이 안 들어가요.">
      {online.length > 0 && (
        <section className="space-y-3 rounded-2xl border p-4">
          <p className="font-bold">사내 전산으로 {online.length}명</p><p className="text-sm text-muted-foreground">{online.map((s) => s.emp_name).join(", ")}</p>
          <Button className="h-12 w-full gap-2 rounded-xl text-base font-bold" disabled={call.isPending} onClick={() => send("사내 전산", online.map((s) => s.id))}>{call.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}{online.length}명에게 보내기</Button>
        </section>
      )}
      {paper.length > 0 && (
        <section className="space-y-2 rounded-2xl border p-4">
          <p className="font-bold">종이로 줄 사람 {paper.length}명</p><p className="text-sm text-muted-foreground">로그인 계정이 없어요. 인쇄해서 주고 「줬어요」를 눌러 주세요.</p>
          {paper.map((s) => (
            <div key={s.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium">{s.emp_name}</span>
              <Button variant="outline" className="h-11 gap-1.5 rounded-xl" disabled={printing === s.id} onClick={() => void print(s.id)}><Printer className="h-4 w-4" />인쇄</Button>
              <Button className="h-11 rounded-xl" disabled={call.isPending} onClick={() => send("종이", [s.id])}>줬어요</Button></div>
          ))}
        </section>
      )}
      {!left.length && <Note tone="good">모두에게 보냈어요.</Note>}
    </PayDialog>
  );
}

export function TransferDialog({ m, onClose, onDone }: Props) {
  const [list, setList] = useState<Map<string, TransferRow> | null>(null), [busy, setBusy] = useState(false), [on, setOn] = useState(todayKst()), [cash, setCash] = useState(false);
  const call = useCall<number>("mark_payroll_paid");
  const todo = [...m.slips.filter((s) => s.net > 0 && !s.paid).map((s) => ({ run: m.run!.id, id: s.id, name: s.emp_name, net: s.net, bank: s.bank, fix: false })),
    ...m.fixes.filter((f) => f.net > 0 && !f.paid).map((f) => ({ run: f.run_id, id: f.slip_id, name: f.name, net: f.net, bank: m.slips.find((s) => s.id === f.parent)?.bank ?? null, fix: true }))];
  const runs = [...new Set(todo.map((t) => t.run))], sum = todo.reduce((n, t) => n + t.net, 0), noBank = todo.filter((t) => !t.bank);
  const load = async () => { if (list) return list; setBusy(true); try { const r = new Map((await Promise.all(runs.map(fetchTransfer))).flat().map((x) => [x.slip_id, x])); setList(r); return r; } catch (e) { toast.error((e as Error).message); return null; } finally { setBusy(false); } };
  const excel = async () => { const r = await load(); if (r) await saveXlsx(`급여이체_${m.company!.name}_${m.month}.xlsx`, { 이체: transferRows([...r.values()], m.month) }); };
  const copy = async (t: string, what: string) => { try { await navigator.clipboard.writeText(t); toast.success(`${what} 복사했어요`); } catch { toast.error("복사가 안 돼요. 눌러서 직접 옮겨 주세요"); } };
  const paid = (rows: typeof todo) => { for (const run of [...new Set(rows.map((t) => t.run))]) call.mutate({ p_run: run, p_slips: rows.filter((t) => t.run === run).map((t) => t.id), p_on: on, p_method: cash ? "현금" : "은행" }, { onSuccess: () => { toast.success(rows.length === 1 ? `${rows[0].name}님께 보낸 것으로 적었어요` : `${rows.length}명 이체를 적었어요`); if (rows.length === todo.length) onDone(); } }); };
  return (
    <PayDialog title="이체" onClose={onClose} hint="돈은 은행에서 직접 보내요. 전산은 목록을 만들어 주고, 보낸 뒤 표시만 해요.">
      <div className="grid grid-cols-2 gap-2.5"><Tile label="보낼 사람">{todo.length}명</Tile><Tile label="보낼 돈"><Won n={sum} /></Tile></div>
      {noBank.length > 0 && <Note tone="warn">{noBank.map((t) => t.name).join(", ")}님 받을 계좌가 비어 있어요. 「직원 조건」에서 넣으면 목록에 나와요.</Note>}
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="outline" className="h-12 gap-2 rounded-xl" disabled={busy || !todo.length} onClick={() => void excel()}><Download className="h-4 w-4" />은행에 올릴 엑셀</Button>
        <Button variant="outline" className="h-12 gap-2 rounded-xl" disabled={busy || !!list || !todo.length} onClick={() => void load()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />}한 사람씩 계좌 보기</Button>
      </div>
      <p className="text-xs text-muted-foreground">은행마다 올리는 양식이 달라요. 칸 이름을 은행 화면에 맞춰 옮겨 주세요. 받은 사람과 시각이 기록에 남아요.</p>
      {todo.length > 0 && m.can && <div className="rounded-2xl bg-foreground/[0.04] p-4">
          <div className="grid grid-cols-2 gap-3"><label className="text-sm font-medium">보낸 날<Input type="date" value={on} max={todayKst()} onChange={(e) => setOn(e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
            <div className="text-sm font-medium">어떻게<div className="mt-1 grid h-11 grid-cols-2 rounded-xl bg-foreground/[0.06] p-1">{(["은행", "현금"] as const).map((x) => <button key={x} type="button" aria-pressed={cash === (x === "현금")} onClick={() => setCash(x === "현금")} className={cn("rounded-lg text-sm", cash === (x === "현금") ? "bg-card font-semibold shadow-sm" : "text-muted-foreground")}>{x}</button>)}</div></div></div>
        </div>}
      <ul className="divide-y rounded-2xl border">
        {todo.map((t) => { const r = list?.get(t.id); return (
          <li key={t.id} className="space-y-1.5 px-3.5 py-3">
            <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-semibold">{t.name} {t.fix && <Chip tone="blue">정정 차액</Chip>}</span><Won n={t.net} className="font-bold" /></div>
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><span className={cn("min-w-0 flex-1", r?.number ? "basis-full select-all break-all tabular-nums text-foreground" : "truncate")}>{r?.number ? `${r.bank} ${r.number} ${r.holder}` : t.bank ?? "계좌 없음"}</span>
              {r?.number && <><button type="button" className="h-10 flex-1 rounded-lg border px-2.5 text-[13px] font-medium" onClick={() => void copy(r.number!, "계좌번호를")}>계좌 복사</button><button type="button" className="h-10 flex-1 rounded-lg border px-2.5 text-[13px] font-medium" onClick={() => void copy(String(t.net), "금액을")}>금액 복사</button></>}
              {m.can && <button type="button" disabled={call.isPending} className={cn("h-10 rounded-lg bg-foreground/[0.07] px-3.5 text-[13px] font-semibold text-foreground", r?.number && "flex-1")} onClick={() => paid([t])}>보냈어요</button>}</div>
          </li>); })}
        {!todo.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">모두 보냈어요.</li>}
      </ul>
      {todo.length > 0 && m.can && (
        <div>
          <Button className="h-12 w-full rounded-xl text-base font-bold" disabled={call.isPending || !on} onClick={() => paid(todo)}>{call.isPending && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}{todo.length > 1 ? `${todo.length}명 모두 보냈어요` : `${todo[0].name}님께 보냈어요`}</Button>
        </div>
      )}
    </PayDialog>
  );
}
