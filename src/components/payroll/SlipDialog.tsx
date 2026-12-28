/** 한 사람의 급여: 확정 전이면 고치고, 확정 뒤면 명세서·정정·물어본 것 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Loader2, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { callRpc } from "@/lib/callRpc";
import { addDaysKst, todayKst } from "@/lib/kstDate";
import { amountsOf, atText, dayText, hm, ITEM_NAME, monthShort, signed, won, type PayCheck, type PayDoc, type PayMonth, type Slip, type SlipLine } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { Chip, Field, Go, Note, PayDialog, selectClass, Won, WonInput } from "./PayParts";
import { PAY_KEY, pushTo, useCall, usePaySetup } from "./payrollData";
import { PayslipView } from "./PayslipView";

export function SlipDialog({ m, slip: s, onClose }: { m: PayMonth; slip: Slip; onClose: () => void }) {
  return m.run?.status === "확정" ? <Fixed m={m} s={s} onClose={onClose} /> : <Draft m={m} s={s} onClose={onClose} />;
}

function Draft({ m, s, onClose }: { m: PayMonth; s: Slip; onClose: () => void }) {
  const call = useCall<number>("edit_payroll");
  const [edit, setEdit] = useState<SlipLine | null>(null), [adding, setAdding] = useState(false), [more, setMore] = useState(false);
  const tax = s.lines.find((l) => l.item_code === "itax");
  const [won0, setWon0] = useState<number | null>(tax?.filled ? tax.amount : null), [memo, setMemo] = useState(s.memo ?? "");
  const op = (p: Record<string, unknown>, then?: () => void) => call.mutate({ p_run: m.run!.id, p_rev: m.run!.rev, p }, { onSuccess: () => { toast.success("고쳤어요"); then?.(); } });
  const checks = m.checks.filter((c) => c.employee_id === s.employee_id);
  const row = (l: SlipLine) => {
    const before = s.prev ? s.prev[l.item_code] ?? 0 : null, now = amountsOf(s)[l.item_code], diff = before == null ? 0 : now - before;
    return (
      <li key={l.id} className="px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 text-[15px] font-medium">{l.name}{!!l.tax_free_amount && <span className="ml-1.5 whitespace-nowrap text-xs text-muted-foreground">비과세 <Won n={l.tax_free_amount} /></span>}</span>
          <Won n={l.amount} className="text-[15px] font-semibold" />
          {m.can && l.item_code !== "itax" && (l.manual
            ? <button type="button" aria-label={`${l.name} 지우기`} disabled={call.isPending} onClick={() => op({ op: "remove", line_id: l.id })} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06]"><Trash2 className="h-4 w-4" /></button>
            : <button type="button" aria-label={`${l.name} 금액 고치기`} onClick={() => setEdit(l)} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06]"><Pencil className="h-4 w-4" /></button>)}
        </div>
        {l.formula && <p className="pr-10 text-[13px] leading-snug text-muted-foreground [word-break:keep-all]">{l.formula}</p>}
        {diff !== 0 && l.seq === 0 && <p className="text-[13px] font-medium text-primary">{monthShort(m.prev_month!)}보다 <Won n={diff} sign={signed} /></p>}
        {l.fix_reason && <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-amber-800 dark:text-amber-300">고침: {l.fix_reason} (전산 계산 <Won n={l.calc_amount} />)
          {m.can && <button type="button" className="inline-flex min-h-9 items-center gap-1 font-semibold underline underline-offset-4" onClick={() => op({ op: "calc", line_id: l.id })}><RotateCcw className="h-3.5 w-3.5" />계산값으로</button>}</p>}
      </li>
    );
  };
  const gone = s.prev ? Object.entries(s.prev).filter(([k, v]) => v !== 0 && !k.endsWith("_co") && !s.lines.some((l) => l.item_code === k)) : [];
  return (
    <PayDialog title={`${s.emp_name} · ${monthShort(m.month)}`} onClose={onClose} hint={`${[s.branch, s.job].filter(Boolean).join(" · ")} · 통상시급 ${s.hourly_wage.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}원`}>
      {checks.map((c) => <CheckNote key={c.key + c.text} c={c} />)}
      {tax && m.can && (
        <section className={cn("rounded-2xl border p-4", !tax.filled && "border-primary/50 bg-primary/[0.04]")}>
          <Field label="소득세 (세무사가 준 금액)" hint="없으면 0을 넣어 주세요. 지방소득세는 10%로 저절로 들어가요."><span className="flex gap-2"><WonInput label="소득세" value={won0} onChange={setWon0} placeholder="예: 78,000" className="flex-1" />
            <Button className="h-11 shrink-0 rounded-xl" disabled={won0 == null || call.isPending || (tax.filled && won0 === tax.amount)} onClick={() => op({ op: "itax", slip_id: s.id, amount: won0 })}>넣기</Button></span></Field>
          {!tax.filled && s.prev?.itax != null && <button type="button" className="mt-1 min-h-10 text-sm font-semibold text-primary" onClick={() => setWon0(s.prev!.itax)}>{monthShort(m.prev_month!)}과 같게 {won(s.prev.itax)}</button>}
        </section>
      )}
      {(["지급", "공제"] as const).map((side) => (
        <section key={side} className="rounded-2xl border">
          <h3 className="flex items-center justify-between border-b px-3.5 py-2.5 font-bold"><span>{side === "지급" ? "주는 돈" : "빼는 돈"}</span><Won n={side === "지급" ? s.gross : s.deducted} /></h3>
          <ul className="divide-y">{s.lines.filter((l) => l.side === side).map(row)}{gone.filter(([k]) => ["np", "hi", "ltc", "ei", "itax", "ltax", "other_ded"].includes(k) === (side === "공제")).map(([k, v]) => <li key={k} className="px-3.5 py-2.5 text-[13px] text-muted-foreground">{ITEM_NAME[k] ?? k}: {monthShort(m.prev_month!)}에는 <Won n={v} />, 이번에는 없어요</li>)}</ul>
        </section>
      ))}
      {m.can && !adding && <Button variant="outline" className="h-11 w-full gap-1.5 rounded-xl" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />이 달에만 주거나 빼는 것 더하기</Button>}
      {adding && <AddLine busy={call.isPending} onClose={() => setAdding(false)} onAdd={(p) => op({ op: "add", slip_id: s.id, ...p }, () => setAdding(false))} />}
      <div className="flex items-baseline justify-between rounded-2xl border-2 border-foreground/80 px-4 py-3"><span className="font-bold">줄 돈</span><Won n={s.net} className="text-xl font-bold" /></div>
      <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="flex min-h-11 w-full items-center justify-between text-sm font-medium text-muted-foreground">근태 시간·회사 부담·한마디 <ChevronDown className={cn("h-4 w-4 transition-transform", more && "rotate-180")} /></button>
      {more && <Extra m={m} s={s} memo={memo} setMemo={setMemo} busy={call.isPending} onSave={() => op({ op: "memo", slip_id: s.id, memo })} />}
      {edit && <EditLine l={edit} busy={call.isPending} onClose={() => setEdit(null)} onSave={(amount, reason) => op({ op: "fix", line_id: edit.id, amount, reason }, () => setEdit(null))} />}
    </PayDialog>
  );
}
export const CheckNote = ({ c }: { c: PayCheck }) => <Note tone={c.level === "block" ? "bad" : "warn"}>{c.text}{c.url && <> <Go to={c.url}>고치러 가기</Go></>}</Note>;

function Extra({ m, s, memo, setMemo, busy, onSave }: { m: PayMonth; s: Slip; memo: string; setMemo: (v: string) => void; busy: boolean; onSave: () => void }) {
  const t: [string, string][] = [["일한 날", `${s.work_days}일`], ["연장", hm(s.ot_min)], ["야간", hm(s.night_min)], ["휴일 8시간까지", hm(s.hol_min)], ["휴일 8시간 넘음", hm(s.hol_over_min)], ["결근·무급", hm(s.absent_min)]];
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-3 gap-3 rounded-2xl bg-foreground/[0.04] p-3.5">{t.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="text-sm font-semibold">{v}</dd></div>)}</dl>
      <div className="rounded-2xl bg-foreground/[0.04] p-3.5 text-sm"><p className="flex justify-between"><span>연장·야간·휴일 수당, 법 기준</span><Won n={s.law_pay} className="font-semibold" /></p><p className="mt-1 flex justify-between"><span>지금 방식(시간 × 정한 시급)</span><Won n={s.old_pay} className="font-semibold" /></p></div>
      <ul className="rounded-2xl bg-foreground/[0.04] p-3.5 text-sm">{s.lines.filter((l) => l.side === "회사부담").map((l) => <li key={l.id} className="flex justify-between py-0.5"><span>{l.name}</span><Won n={l.amount} /></li>)}<li className="mt-1 flex justify-between border-t pt-1.5 font-semibold"><span>회사가 내는 돈</span><Won n={s.company_cost} /></li></ul>
      {m.can && <div className="space-y-2"><Field label="명세서에 적을 한마디 (본인에게 보여요)"><Textarea rows={2} maxLength={300} value={memo} onChange={(e) => setMemo(e.target.value)} /></Field><Button variant="outline" className="h-10 rounded-xl" disabled={busy || memo === (s.memo ?? "")} onClick={onSave}>한마디 저장</Button></div>}
    </div>
  );
}
function EditLine({ l, busy, onClose, onSave }: { l: SlipLine; busy: boolean; onClose: () => void; onSave: (amount: number, reason: string) => void }) {
  const [a, setA] = useState<number | null>(Math.abs(l.amount)), [why, setWhy] = useState(l.fix_reason ?? "");
  const bad = [a == null && "금액을 넣어 주세요", why.trim().length < 2 && "고치는 이유를 적어 주세요"].filter((x): x is string => !!x);
  return (
    <PayDialog title={`${l.name} 고치기`} onClose={onClose} saving={busy} blocked={bad} onSave={() => onSave(a!, why.trim())} hint={`전산이 셈한 금액은 ${won(l.calc_amount)}이에요. 다시 계산해도 고친 금액이 남아요.`}>
      <Field label={l.item_code === "absent" ? "뺄 금액" : "금액"}><WonInput label="금액" value={a} onChange={setA} /></Field>
      <Field label="고치는 이유"><Textarea rows={2} maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="예: 공단 고지서 금액에 맞춤" /></Field>
    </PayDialog>
  );
}
function AddLine({ busy, onClose, onAdd }: { busy: boolean; onClose: () => void; onAdd: (p: Record<string, unknown>) => void }) {
  const items = (usePaySetup().data?.items ?? []).filter((i) => i.how === "그때" && i.active);
  const [code, setCode] = useState("bonus"), [name, setName] = useState(""), [amount, setAmount] = useState<number | null>(null), [days, setDays] = useState("");
  const it = items.find((i) => i.code === code), leave = code === "leave_pay", needName = code === "other_pay" || code === "other_ded";
  const ok = leave ? Number(days) > 0 : !!amount && (!needName || name.trim().length >= 2);
  return (
    <section className="space-y-3 rounded-2xl border border-primary/40 p-4">
      <Field label="무엇을" hint={it?.hint}><select value={code} onChange={(e) => setCode(e.target.value)} className={selectClass}>{items.map((i) => <option key={i.code} value={i.code}>{i.name} ({i.side === "지급" ? "더 줌" : "뺌"})</option>)}</select></Field>
      {!leave && <Field label={needName ? "명세서에 찍힐 이름" : "명세서에 찍힐 이름 (안 적으면 항목 이름)"}><Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="h-11 rounded-xl" placeholder={code === "other_ded" ? "예: 가불금 갚음" : "예: 설 상여"} /></Field>}
      {leave ? <Field label="연차 날수" hint="통상시급 × 8시간 × 날수로 셈해요"><Input inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value.replace(/[^\d.]/g, ""))} className="h-11 rounded-xl" /></Field> : <Field label="금액"><WonInput label="금액" value={amount} onChange={setAmount} /></Field>}
      <div className="flex gap-2"><Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={onClose}>그만두기</Button><Button className="h-11 flex-1 rounded-xl" disabled={!ok || busy} onClick={() => onAdd(leave ? { code, days: Number(days) } : { code, name: name.trim(), amount })}>더하기</Button></div>
    </section>
  );
}

function Fixed({ m, s, onClose }: { m: PayMonth; s: Slip; onClose: () => void }) {
  const doc = useQuery({ queryKey: [...PAY_KEY, "doc", s.id], staleTime: 60_000, queryFn: () => callRpc<PayDoc>("payslip_view", { p_slip: s.id }) });
  const [fix, setFix] = useState(false), [text, setText] = useState("");
  const answer = useCall<string>("answer_payslip"), fixes = m.fixes.filter((f) => f.parent === s.id);
  const reply = () => answer.mutate({ p_slip: s.id, p_answer: text }, { onSuccess: (name) => { void pushTo([name], "급여 물어본 것에 답이 왔어요", "내 급여에서 확인해 주세요", "/my-pay", `pay-answer-${s.id}`); toast.success("답을 보냈어요"); setText(""); } });
  return (
    <PayDialog title={`${s.emp_name} · ${monthShort(m.month)}`} onClose={onClose}>
      <div className="flex flex-wrap gap-1.5">
        {s.issued_at ? <Chip tone="green">{s.issued_how === "종이" ? "종이로 줌" : "보냄"} {atText(s.issued_at)}</Chip> : <Chip tone="amber">명세서 보내기 전</Chip>}
        {s.issued_how === "사내 전산" && (s.first_viewed_at ? <Chip tone="green">읽음 {atText(s.first_viewed_at)}</Chip> : <Chip>아직 안 봄</Chip>)}
        {s.paid ? <Chip tone="green">{s.paid.method} {dayText(s.paid.on)}{s.paid.bank ? " · 통장과 이어짐" : ""}</Chip> : <Chip tone="amber">이체 전</Chip>}
      </div>
      {s.question && (
        <section className="space-y-2 rounded-2xl border border-primary/40 p-4">
          <p className="text-sm font-bold">본인이 물어봤어요</p><p className="text-[15px] leading-relaxed">{s.question}</p>
          {s.answer ? <p className="rounded-xl bg-foreground/[0.04] px-3 py-2 text-sm">{s.answered_by_name}: {s.answer}</p>
            : m.can && <><Textarea rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="답을 적어 주세요 (본인에게만 보여요)" /><Button className="h-11 rounded-xl" disabled={text.trim().length < 2 || answer.isPending} onClick={reply}>답 보내기</Button></>}
        </section>
      )}
      {fixes.map((f) => <Note key={f.slip_id} tone="info">정정 명세서 {atText(f.issued_at)} · 차액 <Won n={f.net} sign={signed} /> · {f.reason}{f.net < 0 ? " (다음 급여에서 「그 밖의 공제」로 빼거나 돌려받아 주세요)" : f.paid ? ` · ${dayText(f.paid.on)} 보냄` : ` · ${dayText(f.pay_date)}에 줄 차액`}</Note>)}
      {doc.error ? <p className="text-sm text-destructive">{(doc.error as Error).message}</p> : !doc.data ? <Skeleton className="h-72 rounded-2xl" /> : <PayslipView d={doc.data} />}
      {m.can && s.issued_at && <Button variant="outline" className="h-11 w-full rounded-xl" onClick={() => setFix(true)}>틀린 것이 있어요 (정정 명세서)</Button>}
      {fix && <CorrectDialog m={m} s={s} onClose={() => setFix(false)} />}
    </PayDialog>
  );
}

type Preview = { before: { gross: number; deducted: number; net: number }; after: { gross: number; deducted: number; net: number }; diff: number; how: string | null; name: string };
/** 정정: 고친 뒤 금액만 적으면 차이를 보여 주고, 「정정 보내기」를 눌러야 만들어진다 */
function CorrectDialog({ m, s, onClose }: { m: PayMonth; s: Slip; onClose: () => void }) {
  const base = amountsOf(s);
  const [want, setWant] = useState<Record<string, number | null>>({}), [why, setWhy] = useState(""), [on, setOn] = useState(m.run!.pay_date > todayKst() ? m.run!.pay_date : addDaysKst(0)), [extra, setExtra] = useState(""), [see, setSee] = useState<Preview | null>(null);
  const items = usePaySetup().data?.items ?? [];
  const call = useCall<Preview>("correct_payslip");
  const codes = [...new Set([...s.lines.map((l) => l.item_code), ...Object.keys(want)])];
  const lines = Object.entries(want).filter(([k, v]) => v != null && v !== Math.abs(base[k] ?? 0)).map(([code, v]) => ({ code, amount: code === "absent" ? -v! : v }));
  const bad = [!lines.length && "고친 뒤 금액을 넣어 주세요", why.trim().length < 2 && "고치는 이유를 적어 주세요 (본인에게 보여요)", !on && "차액을 줄 날을 넣어 주세요"].filter((x): x is string => !!x);
  const run = (dry: boolean) => call.mutate({ p_slip: s.id, p_lines: lines, p_reason: why.trim(), p_pay_date: on, p_dry: dry }, { onSuccess: (r) => {
    if (dry) { setSee(r); return; }
    if (r.how === "사내 전산") void pushTo([r.name], "정정 명세서가 나왔어요", `${monthShort(m.month)} 월급 명세서를 고쳤어요. 확인해 주세요`, "/my-pay", `payslip-fix-${s.id}`);
    toast.success("정정 명세서를 보냈어요", r.how === "종이" ? { description: "로그인 계정이 없는 분이라 인쇄해서 드려야 해요" } : undefined); onClose();
  } });
  return (
    <PayDialog title="정정 명세서" onClose={onClose} saving={call.isPending} blocked={bad} saveLabel={see ? "정정 보내기" : "차이 보기"} onSave={() => run(!see)}
      hint="원래 명세서는 그대로 두고, 고친 명세서를 하나 더 보내요. 바뀐 칸에만 고친 뒤 금액을 적어 주세요. 보험료와 세금은 저절로 안 바뀌니, 바꿀 것이 있으면 같이 적어요.">
      {see && (
        <div className="rounded-2xl border-2 border-foreground/80 p-4"><p className="text-sm text-muted-foreground">줄 돈</p><p className="text-lg font-bold tabular-nums">{won(see.before.net)} → {won(see.after.net)}</p>
          <p className="mt-1 text-sm font-semibold">{see.diff > 0 ? `${won(see.diff)}을 더 줘요. ${dayText(on)}에 이체해 주세요.` : see.diff < 0 ? `${won(-see.diff)}을 더 줬어요. 다음 급여에서 빼거나 돌려받아 주세요 (본인 동의가 필요해요).` : "줄 돈은 그대로예요."}</p></div>
      )}
      <Field label="고치는 이유 (본인에게 보여요)"><Textarea rows={2} maxLength={300} value={why} onChange={(e) => { setWhy(e.target.value); setSee(null); }} /></Field>
      <Field label="차액을 주는 날"><Input type="date" value={on} min={m.run!.pay_date} onChange={(e) => { setOn(e.target.value); setSee(null); }} className="h-11 rounded-xl" /></Field>
      <ul className="divide-y rounded-2xl border">
        {codes.map((c) => <li key={c} className="flex items-center gap-3 px-3.5 py-2"><span className="min-w-0 flex-1 text-sm"><span className="block truncate font-medium">{items.find((i) => i.code === c)?.name ?? c}</span><span className="text-muted-foreground tabular-nums">{won(base[c] ?? 0)}</span></span>
          <WonInput label={`${c} 고친 뒤 금액`} value={want[c] ?? null} onChange={(v) => { setWant({ ...want, [c]: v }); setSee(null); }} placeholder="그대로" className="w-32" /></li>)}
      </ul>
      <Field label="빠졌던 항목 더하기"><select value={extra} onChange={(e) => { const c = e.target.value; if (c) setWant({ ...want, [c]: null }); setExtra(""); }} className={selectClass}><option value="">고르기</option>{items.filter((i) => !codes.includes(i.code) && i.side !== "회사부담").map((i) => <option key={i.code} value={i.code}>{i.name}</option>)}</select></Field>
    </PayDialog>
  );
}
