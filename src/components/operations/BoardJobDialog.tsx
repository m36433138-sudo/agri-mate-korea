import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ChevronDown, Copy, Loader2, MessageSquareText, Package, Phone, ShieldCheck, Square, SquareCheckBig } from "lucide-react";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { StaffPicker } from "@/components/StaffPicker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useUserRole } from "@/hooks/useUserRole";
import { asksPrice, dayWord, jobLine, jobSteps, type Consent, type ConsentHow, type JobPatch, type JobStepKey, type ToldWhat, type WaitNote } from "@/lib/boardJob";
import { hoursOf, kindOf, waitingText } from "@/lib/boardKind";
import { workKinds } from "@/lib/boardInsurance";
import { TOLD_LABEL, TOLD_WHATS, isMobileNo, messageText, smsHref, suggestTold } from "@/lib/boardMessage";
import { prepDoneLine } from "@/lib/boardPrep";
import { callRpc } from "@/lib/callRpc";
import { todayKst } from "@/lib/kstDate";
import { cn } from "@/lib/utils";
import { getStatus, type SheetRow } from "@/types/operations";
import { PrepTemplateDialog } from "./BoardPrepDialog";
import { useSaveJob } from "./boardJobData";
import { HoursInput, KindPick, WaitField } from "./BoardKindFields";
import { DayPick } from "./DayPick";
import { setPrepCheck } from "./stockBoardData";

const pill = "min-h-10 rounded-xl border px-3 text-sm font-semibold transition-colors disabled:opacity-50";
const on = "border-primary bg-primary/10 text-primary", off = "bg-card hover:border-primary/50";
const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="space-y-1.5"><p className="text-sm font-semibold">{label}{hint && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{hint}</span>}</p>{children}</div>
);

/**
 * 작업 챙기기: 한 작업의 약속 · 진단 · 부품 · 나가기 전 확인 · 손님께 알리기를 걸음마다 접어 둔 창.
 * 날짜·답·체크는 누르면 바로 저장되고, 글로 적는 칸(기사·고장·금액)은 창을 닫을 때도 저장된다. 단계(수리중…)는 카드의 단추가 그대로 맡는다.
 */
export function BoardJobDialog({ row, notes, step: first, onClose, onParts, onInsurance }: {
  row: SheetRow; notes: WaitNote[]; step?: JobStepKey; onClose: () => void; onParts: () => void; onInsurance: () => void;
}) {
  const { save, saving } = useSaveJob();
  const [open, setOpen] = useState<JobStepKey | null>(first ?? jobLine(row, notes).step);
  const [tech, setTech] = useState(row.수리기사), [diag, setDiag] = useState(row._diagnosis ?? ""), [amount, setAmount] = useState(row._quoteAmount ? String(row._quoteAmount) : ""), [hours, setHours] = useState(row._hours ? String(row._hours) : ""), [wait, setWait] = useState(row._waitingFor ?? "");
  // 다른 사람이 고친 값은 내가 손대지 않은 칸에만 따라온다
  const seen = useRef({ tech: row.수리기사, diag: row._diagnosis ?? "", amount: row._quoteAmount ? String(row._quoteAmount) : "", hours: row._hours ? String(row._hours) : "", wait: row._waitingFor ?? "" });
  useEffect(() => {
    const now = { tech: row.수리기사, diag: row._diagnosis ?? "", amount: row._quoteAmount ? String(row._quoteAmount) : "", hours: row._hours ? String(row._hours) : "", wait: row._waitingFor ?? "" }, was = seen.current;
    seen.current = now;
    setTech((v) => (v === was.tech ? now.tech : v)); setDiag((v) => (v === was.diag ? now.diag : v)); setAmount((v) => (v === was.amount ? now.amount : v));
    setHours((v) => (v === was.hours ? now.hours : v)); setWait((v) => (v === was.wait ? now.wait : v));
  }, [row.수리기사, row._diagnosis, row._quoteAmount, row._hours, row._waitingFor]);

  const typed: JobPatch = {
    ...(tech.trim() !== (row.수리기사 ?? "").trim() ? { technician: tech.trim() || null } : {}),
    ...(diag.trim() !== (row._diagnosis ?? "").trim() ? { diagnosis: diag.trim() || null } : {}),
    ...((Number(amount) || undefined) !== row._quoteAmount ? { quote_amount: Number(amount) || null } : {}),
    ...(hoursOf(hours) !== (row._hours ?? null) ? { machine_hours: hoursOf(hours) } : {}),
    ...(wait.trim() !== (row._waitingFor ?? "") ? { waiting_for: wait.trim() || null } : {}),
  };
  const dirty = Object.keys(typed).length > 0;
  const put = (patch: JobPatch, done?: string) => save(row, { ...typed, ...patch }, done);
  const finish = async () => { if (!dirty || await save(row, typed, "저장했어요") || await confirmAction("적은 글을 저장하지 못했어요. 그냥 닫을까요?", "discard")) onClose(); };
  const saveTyped = (key: keyof JobPatch) => key in typed && <Button type="button" className="h-11 w-full rounded-xl" disabled={saving} onClick={() => void save(row, typed, "저장했어요")}>저장</Button>;

  const today = todayKst(), steps = jobSteps(row, notes, today), kinds = workKinds(row), priced = asksPrice(row);
  const who = [row.손님성명, [row.기계, row.품목].filter(Boolean).join(" ")].filter(Boolean).join(" · ");

  const body: Record<JobStepKey, ReactNode> = {
    machine: (<>
      <Field label="기계 사용시간" hint="수리내역의 시간과 같이 바뀌어요">
        <HoursInput value={hours} onChange={setHours} />
      </Field>
      {saveTyped("machine_hours")}
      <Field label="무슨 일이에요?" hint="누르면 바로 저장돼요">
        <KindPick value={kindOf(row)} disabled={saving} onPick={(k) => void put({ work_kind: k })} />
      </Field>
    </>),
    plan: (<>
      <Field label="누가 해요?">
        <StaffPicker pushHint multiple value={tech} onChange={setTech} placeholder="기사 고르기" className="h-11" />
      </Field>
      {saveTyped("technician")}
      <Field label="언제까지 해 드리기로 했어요?" hint="손님과 약속한 날">
        <DayPick label="약속한 날" value={row._promisedOn} disabled={saving} clearLabel="지우기" onPick={(d) => void put({ promised_on: d })} />
      </Field>
      <Field label="언제 고칠 거예요?" hint="하루 일감에 나와요">
        <DayPick label="하는 날" value={row._planOn} days={[0, 1, 2]} disabled={saving} clearLabel="지우기" onPick={(d) => void put({ plan_on: d })} />
      </Field>
      {row._planOn && row._promisedOn && row._planOn > row._promisedOn && <p className="text-sm text-amber-700 dark:text-amber-300">약속한 날보다 늦게 고치는 것으로 돼 있어요.</p>}
    </>),
    diag: (<>
      {row.손님요구사항 && <p className="whitespace-pre-wrap rounded-xl bg-muted/60 px-3 py-2 text-sm"><span className="font-semibold">손님 말씀</span> {row.손님요구사항}</p>}
      <Field label="살펴보니 어디가 고장이에요?">
        <Textarea value={diag} onChange={(e) => setDiag(e.target.value)} rows={3} maxLength={1000} placeholder="예: 연료 필터가 막혔어요. 갈아야 해요." />
      </Field>
      {priced ? (<>
        <Field label="예상 금액" hint="부가세 포함 · 손님께 말씀드릴 금액이라 장부에는 안 들어가요">
          <div className="flex items-center gap-2">
            <Input inputMode="numeric" value={amount ? Number(amount).toLocaleString("ko-KR") : ""} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 9))} placeholder="0" aria-label="예상 금액" className="h-11 text-right text-base font-semibold tabular-nums" />
            <span className="shrink-0 text-sm">원</span>
          </div>
        </Field>
        {("diagnosis" in typed || "quote_amount" in typed) && saveTyped("diagnosis" in typed ? "diagnosis" : "quote_amount")}
        {!!Number(amount) && <ConsentPick row={row} changed={"quote_amount" in typed} busy={saving} onSave={(consent, how) => void put({ consent, consent_how: how }, consent ? "적었어요" : undefined)} />}
      </>) : (<>
        {saveTyped("diagnosis")}
        {kinds.insurance && !row._machineId && (
          <Button type="button" variant="outline" className="h-11 w-full gap-1.5" onClick={onInsurance}><ShieldCheck className="h-4 w-4" />금액은 보험수리에서 봐요</Button>
        )}
      </>)}
    </>),
    parts: (<>
      <Field label="기다리는 부품이 있어요?" hint="적으면 「부품 대기」에 모여요">
        <WaitField value={wait} onChange={setWait} />
      </Field>
      {saveTyped("waiting_for")}
      {!("waiting_for" in typed) && !!waitingText(row) && <Button type="button" className="h-11 w-full rounded-xl" disabled={saving} onClick={() => void put({ waiting_for: null }, "다 왔다고 적었어요")}>다 왔어요</Button>}
      <p className="text-sm text-muted-foreground">{notes.some((n) => !n.is_done) ? "조달 창에서 언제 오는지, 왔는지 적어요." : "필요한 부품이 있으면 조달에 적어 주세요. 재고와 도면도 거기서 봐요."}</p>
      <Button type="button" variant="outline" className="h-11 w-full gap-1.5" onClick={() => void (async () => { if (!dirty || await save(row, typed)) onParts(); })()}><Package className="h-4 w-4" />조달 열기</Button>
    </>),
    check: <CheckStep row={row} />,
    tell: <TellStep row={row} notes={notes} busy={saving} onTold={(told) => void put({ told }, told ? "알렸다고 적었어요" : undefined)} />,
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) void finish(); }}>
      <DialogContent className={cn(formDialogContentClass, "flex max-h-[92dvh] flex-col sm:max-w-lg [&>button:last-child]:hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="작업 챙기기" onClose={() => void finish()} onSave={() => void finish()} saving={saving} />
        <div className={cn(formDialogBodyClass, "min-h-0 flex-1 overflow-y-auto")}>
          <DialogDescription className="pb-3 text-sm"><b className="text-base text-foreground">{who}</b><span className="block">지금 {getStatus(row)} · 날짜와 답은 누르면 바로 저장돼요.</span></DialogDescription>
          <ol className="divide-y rounded-2xl border">
            {steps.map((s, i) => (
              <li key={s.key}>
                <button type="button" aria-expanded={open === s.key} onClick={() => setOpen(open === s.key ? null : s.key)} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left">
                  <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold", s.done ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>
                    {s.done ? <Check className="h-4 w-4" aria-label="됨" /> : i + 1}
                  </span>
                  <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">{s.title}</span><span className="block truncate text-xs text-muted-foreground">{s.text}</span></span>
                  <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open === s.key && "rotate-180")} />
                </button>
                {open === s.key && <div className="space-y-4 px-3.5 pb-4 pt-1">{body[s.key]}</div>}
              </li>
            ))}
          </ol>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 예상 금액을 듣고 손님이 뭐라고 했는지 */
function ConsentPick({ row, changed, busy, onSave }: { row: SheetRow; changed: boolean; busy: boolean; onSave: (c: Consent | null, how: ConsentHow | null) => void }) {
  const [how, setHow] = useState<ConsentHow>("전화");
  const said = !changed && row._consent;
  if (said) return (
    <div className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold", said === "동의" ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300" : "bg-amber-500/15 text-amber-800 dark:text-amber-200")}>
      <span className="min-w-0 flex-1">{said === "동의" ? "고쳐 달라고 하셨어요" : "안 고치신대요"}
        <span className="block text-xs font-normal">{[row._consentHow, row._consentAt && dayWord(todayKst(new Date(row._consentAt)), todayKst()), row._consentBy].filter(Boolean).join(" · ")}</span></span>
      <button type="button" disabled={busy} className="min-h-10 shrink-0 px-2 text-xs underline-offset-2 hover:underline" onClick={() => onSave(null, null)}>다시 적기</button>
    </div>
  );
  return (
    <Field label="손님이 뭐라고 하세요?">
      {changed && row._consent && <p className="text-xs text-amber-700 dark:text-amber-300">금액이 바뀌어서 다시 여쭤 봐야 해요.</p>}
      <div role="radiogroup" aria-label="답 받은 방법" className="flex gap-1.5">
        {(["전화", "만나서", "문자"] as const).map((h) => <button key={h} type="button" role="radio" aria-checked={how === h} onClick={() => setHow(h)} className={cn(pill, how === h ? on : off)}>{h}</button>)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" className="h-11 rounded-xl" disabled={busy} onClick={() => onSave("동의", how)}>고쳐 달래요</Button>
        <Button type="button" variant="outline" className="h-11 rounded-xl" disabled={busy} onClick={() => onSave("안 함", how)}>안 고친대요</Button>
      </div>
      <p className="text-xs text-muted-foreground">아직 답이 없으면 그냥 두세요. 카드에 「손님 답 기다려요」로 보여요.</p>
    </Field>
  );
}

/** 나가기 전 확인: 손님 기계. 저장은 재고 기계의 「출고 준비」와 같은 함수 */
function CheckStep({ row }: { row: SheetRow }) {
  const qc = useQueryClient(), { isAdmin } = useUserRole();
  const [busy, setBusy] = useState<string | null>(null), [tpl, setTpl] = useState(false);
  const items = row._prepChecks ?? [];
  const run = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key);
    try { await f(); await qc.invalidateQueries({ queryKey: ["sheets", row._branch] }); }
    catch (e) { toast.error("저장하지 못했어요", { description: (e as Error).message }); }
    finally { setBusy(null); }
  };
  return (
    <>
      {!items.length ? (<>
        <p className="text-sm text-muted-foreground">수리가 끝나면 손님께 드리기 전에 하나씩 확인해요.</p>
        <Button type="button" className="h-11 w-full rounded-xl" disabled={!!busy} onClick={() => void run("start", () => callRpc("start_board_check", { p_row: row._id }))}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}확인 시작</Button>
      </>) : (
        <ul className="-mx-2">
          {items.map((i) => (
            <li key={i.k}>
              <button type="button" disabled={!!busy} aria-pressed={!!i.done_at} onClick={() => void run(i.k, () => setPrepCheck(row._id!, i.k, !i.done_at))} className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-muted/60">
                {busy === i.k ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" /> : i.done_at ? <SquareCheckBig className="h-5 w-5 shrink-0 text-emerald-600" /> : <Square className="h-5 w-5 shrink-0 text-muted-foreground" />}
                <span className="min-w-0 flex-1 text-sm font-medium">{i.label}{i.done_at && <span className="block text-[11px] font-normal text-muted-foreground">{prepDoneLine(i)}</span>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {isAdmin && <button type="button" className="min-h-10 text-xs text-muted-foreground underline underline-offset-2" onClick={() => setTpl(true)}>기본 목록 고치기 (관리자)</button>}
      {isAdmin && tpl && <PrepTemplateDialog open onOpenChange={setTpl} initialKind="customer" />}
    </>
  );
}

/** 손님께 알리기: 글을 만들어 복사하거나 휴대폰 문자 앱을 연다. 여기서 저절로 나가는 문자는 없다 */
function TellStep({ row, notes, busy, onTold }: { row: SheetRow; notes: WaitNote[]; busy: boolean; onTold: (w: ToldWhat | null) => void }) {
  const ready = ["수리완료", "출고대기"].includes(getStatus(row));
  const whats = row._machineId ? (["다 됨"] as ToldWhat[]) : TOLD_WHATS.filter((w) => (w !== "예상 금액" || (!!row._quoteAmount && asksPrice(row))) && (w !== "부품" || notes.some((n) => !n.is_done)));
  const [what, setWhat] = useState<ToldWhat>(() => { const s = suggestTold(row, notes, ready); return whats.includes(s) ? s : whats[0]; });
  const [text, setText] = useState(() => messageText(what, row, notes)), [touched, setTouched] = useState(false);
  // 약속한 날·금액이 바뀌면 글도 따라 바뀐다 (직접 고친 글은 그대로)
  const fresh = messageText(what, row, notes);
  useEffect(() => { if (!touched) setText(fresh); }, [fresh, touched]);
  const phone = row._machineId ? row._buyerPhone : row.전화번호;
  const pick = (w: ToldWhat) => { setWhat(w); setTouched(false); setText(messageText(w, row, notes)); };
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast.success("글을 복사했어요"); } catch { toast.error("복사하지 못했어요. 글을 길게 눌러 복사해 주세요"); } };
  return (
    <>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="알릴 말">
        {whats.map((w) => <button key={w} type="button" aria-pressed={what === w} onClick={() => pick(w)} className={cn(pill, what === w ? on : off)}>{TOLD_LABEL[w]}</button>)}
      </div>
      <Textarea value={text} onChange={(e) => { setText(e.target.value); setTouched(true); }} rows={7} aria-label="문자 글" className="text-[15px] leading-relaxed" />
      {touched && text !== fresh && <button type="button" className="min-h-9 text-xs font-semibold text-primary" onClick={() => pick(what)}>처음 글로 되돌리기</button>}
      <div className="grid grid-cols-2 gap-2">
        {isMobileNo(phone)
          ? <Button asChild className="h-11 rounded-xl"><a href={smsHref(phone!, text)}><MessageSquareText className="mr-1.5 h-4 w-4" />문자 앱 열기</a></Button>
          : phone ? <Button asChild variant="outline" className="h-11 rounded-xl"><a href={`tel:${phone}`}><Phone className="mr-1.5 h-4 w-4" />전화하기</a></Button>
          : <p className="self-center text-xs text-muted-foreground">전화번호가 없어요. 카드의 「수정」에서 적어 주세요.</p>}
        <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => void copy()}><Copy className="mr-1.5 h-4 w-4" />글 복사</Button>
      </div>
      <p className="text-xs text-muted-foreground">여기서는 문자가 저절로 나가지 않아요. 문자 앱에서 보낸 뒤 아래를 눌러 적어 두세요.</p>
      <Button type="button" variant="secondary" className="h-11 w-full rounded-xl" disabled={busy} onClick={() => onTold(what)}><Check className="mr-1.5 h-4 w-4" />알렸어요</Button>
      {row._toldAt && row._toldWhat && (
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span>마지막: {dayWord(todayKst(new Date(row._toldAt)), todayKst())} 「{TOLD_LABEL[row._toldWhat as ToldWhat] ?? row._toldWhat}」{row._toldBy && ` · ${row._toldBy}`}</span>
          <button type="button" disabled={busy} className="min-h-9 underline underline-offset-2" onClick={() => onTold(null)}>잘못 눌렀어요</button>
        </p>
      )}
    </>
  );
}
