import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Copy, FileSpreadsheet, Loader2, MessageSquare, Phone, Printer, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Warn } from "@/components/machines/FilingForm";
import { CompanyPicker, rememberCompany, type PrintCompany } from "@/components/print/CompanyPicker";
import { useDebt, useDebtAction } from "@/components/receivables/debtData";
import { PromiseDialog } from "@/components/receivables/PromiseDialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { copyText } from "@/lib/copyText";
import { balanceHtml, courtSheets, demandHtml } from "@/lib/debtDocs";
import { claimId, courtDue, freshClaims, isOver, isQuietHour, limitView, nextDebtStep, SMS_TONES, smsText, sumOpen, type DebtClaim, type DebtDetail, type DebtEvent, type DebtEventKind, type DebtPerson, type DebtStep, type SmsTone } from "@/lib/debtLimits";
import { addDaysKst } from "@/lib/kstDate";
import { wonText } from "@/lib/paperHtml";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import { cn } from "@/lib/utils";

const dot = (d: string) => d.replace(/-/g, "."), CO_KEY = "debt.companyId";
const TONE = { over: "text-amber-800 dark:text-amber-200", weak: "text-red-700 dark:text-red-300", soon: "text-red-700 dark:text-red-300", ok: "text-muted-foreground", unknown: "text-muted-foreground" };
const NOTE_HINT = "예: 이달 말에 절반 준대요";

/** 고객 한 명의 못 받은 돈: 위에서 아래로 하나씩. 보내는 일은 모두 사람이 한다 */
export function DebtDialog({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const { data: d, error, refetch } = useDebt(customerId);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={cn("flex max-h-[92vh] flex-col sm:max-w-2xl [&>button:last-child]:hidden", formDialogContentClass)} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="-mx-6 -mt-6 flex items-center gap-2 border-b px-6 pb-3 pt-4 max-sm:-mx-4 max-sm:mt-0 max-sm:px-3 max-sm:pb-2 max-sm:pt-[max(0.5rem,var(--sat))]"><Button variant="outline" className="h-11 shrink-0" onClick={onClose}>닫기</Button><DialogTitle className="min-w-0 flex-1 truncate text-center text-base sm:text-lg">{d ? `${d.customer.name}님 받을 돈` : "받을 돈"}</DialogTitle><span className="w-[3.6rem] shrink-0" /></div>
        <DialogDescription className="sr-only">시효를 보고 연락부터 차례로 하는 화면이에요</DialogDescription>
        <div className={cn("min-h-0 flex-1 space-y-3 overflow-y-auto pb-6", formDialogBodyClass)}>
          {error ? <div role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{(error as Error).message}<Button variant="link" onClick={() => void refetch()}>다시 불러오기</Button></div> : !d ? <Skeleton className="h-80 rounded-2xl" /> : <Steps d={d} customerId={customerId} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Steps({ d, customerId }: { d: DebtDetail; customerId: string }) {
  const next = nextDebtStep(d);
  const [open, setOpen] = useState<DebtStep | null>(next.step);
  // 한 일을 적으면 다음 할 일을 저절로 연다
  useEffect(() => { setOpen(next.step); }, [next.step]);
  // 거래한 사람마다 종이가 따로다 (미수 함께)
  const debtors = d.people.filter((p) => d.claims.some((c) => c.debtor_id === p.id));
  const [who, setWho] = useState(debtors[0]?.id ?? customerId);
  const person = d.people.find((p) => p.id === who) ?? d.customer;
  const mine = d.claims.filter((c) => c.debtor_id === person.id);
  const soon = d.claims.filter((c) => limitView(c, d.today).tone === "soon").map((c) => c.proof_until!).sort()[0];
  const [picked, setPicked] = useState<Set<string>>(() => new Set(freshClaims(d.claims, d.today).map(claimId)));
  const chosen = mine.filter((c) => picked.has(claimId(c)));
  const [coId, setCoId] = useState<string | null>(null), [co, setCo] = useState<PrintCompany | null>(null), [coOpen, setCoOpen] = useState(false);
  const events = d.events.filter((e) => e.customer_id === person.id), has = (...k: DebtEventKind[]) => events.find((e) => k.includes(e.kind));
  const props = { d, person, chosen, events, co, print: (html: string) => { rememberCompany(CO_KEY, coId); printHtmlDocument(html); } };
  const list: { key: DebtStep; title: string; done?: string; body: ReactNode }[] = [
    { key: "look", title: "얼마인지 보기", body: <Look d={d} mine={mine} picked={picked} setPicked={setPicked} customerId={customerId} /> },
    { key: "contact", title: "연락하기", done: has("연락") && `${dot(has("연락")!.on_date)} 연락`, body: <Contact {...props} /> },
    { key: "paper", title: "잔액 확인서 받기", done: has("잔액 확인서", "서명한 약속") && `${dot(has("잔액 확인서", "서명한 약속")!.on_date)} 서명받음`, body: <Paper {...props} /> },
    { key: "plan", title: "언제 낼지 정하기", done: d.promises.some((p) => p.on >= d.today) ? `${dot(d.promises.find((p) => p.on >= d.today)!.on)} 약속` : undefined, body: <Plan d={d} person={person} owed={sumOpen(chosen)} /> },
    { key: "mail", title: "내용증명 보내기", done: has("내용증명") && `${dot(has("내용증명")!.on_date)} 보냄`, body: <Mail {...props} /> },
    { key: "court", title: "법원에 낼 자료", done: has("지급명령 신청", "소송", "확정") && `${dot(has("지급명령 신청", "소송", "확정")!.on_date)} ${has("지급명령 신청", "소송", "확정")!.kind}`, body: <Court {...props} /> },
  ];
  return <>
    <section className="rounded-2xl bg-muted/50 p-4">
      <p className="text-sm text-muted-foreground">남은 돈</p><p className="text-2xl font-bold tabular-nums">{wonText(d.owed)}</p>
      <p className="mt-2 text-[15px] leading-relaxed [word-break:keep-all]"><b>지금 할 일: {list.find((s) => s.key === next.step)!.title}.</b> {next.why}</p>
      {soon && <p className="mt-1 text-sm font-medium text-red-700 dark:text-red-300">{dot(soon)}에 시효가 끝날 수 있는 거래가 있어요. 연락만으로는 늘어나지 않으니 서명을 받거나 변호사와 상의하세요.</p>}
    </section>
    {debtors.length > 1 && <div className="space-y-1.5"><p className="text-sm font-medium">거래한 분이 여럿이에요. 연락과 종이는 거래한 본인에게만 해요.</p><div role="radiogroup" aria-label="거래한 분" className="flex flex-wrap gap-2">{debtors.map((p) => <Button key={p.id} role="radio" aria-checked={p.id === person.id} variant={p.id === person.id ? "default" : "outline"} className="h-11 rounded-full" onClick={() => setWho(p.id)}>{p.name}</Button>)}</div></div>}
    {!d.can && <p className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">보기만 할 수 있어요. 적는 것은 미수금 관리 권한이 있어야 해요.</p>}
    <ol className="space-y-2">{list.map((s, i) => (
      <Step key={s.key} n={i + 1} title={s.title} done={s.done || undefined} now={s.key === next.step} open={open === s.key} toggle={() => setOpen(open === s.key ? null : s.key)}>{s.body}</Step>
    ))}</ol>
    <div>
      <button type="button" aria-expanded={coOpen} onClick={() => setCoOpen((v) => !v)} className="flex min-h-11 w-full items-center gap-2 text-left text-sm text-muted-foreground"><span className="min-w-0 flex-1 truncate">종이와 문자에 쓰는 우리 회사: <b className="text-foreground">{co?.company_name ?? "고르는 중"}</b></span>바꾸기<ChevronDown className={cn("h-4 w-4", coOpen && "rotate-180")} /></button>
      <div className={cn(!coOpen && "hidden")}><CompanyPicker open value={coId} rememberKey={CO_KEY} onChange={(id, c) => { setCoId(id); setCo(c); }} /></div>
    </div>
    <History d={d} />
  </>;
}

function Step({ n, title, done, now, open, toggle, children }: { n: number; title: string; done?: string; now: boolean; open: boolean; toggle: () => void; children: ReactNode }) {
  const ref = useRef<HTMLLIElement>(null), first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } if (open) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [open]);
  return (
    <li ref={ref} className={cn("rounded-2xl border bg-card", now && "border-primary")}>
      <button type="button" aria-expanded={open} onClick={toggle} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left">
        <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold", done ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : now ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{done ? <Check className="h-4 w-4" aria-label="했음" /> : n}</span>
        <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span>{done && <span className="block text-[13px] text-muted-foreground">{done}</span>}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && <div className="space-y-3 border-t p-4 text-[15px] leading-relaxed [word-break:keep-all]">{children}</div>}
    </li>
  );
}

function Look({ d, mine, picked, setPicked, customerId }: { d: DebtDetail; mine: DebtClaim[]; picked: Set<string>; setPicked: (f: (o: Set<string>) => Set<string>) => void; customerId: string }) {
  const [more, setMore] = useState(false);
  const [all, setAll] = useState(false);
  const flip = (id: string) => setPicked((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const overOn = mine.some((c) => isOver(c, d.today) && picked.has(claimId(c)));
  return <>
    <p>오래된 거래부터 갚은 것으로 보고 나눴어요. 글과 종이에 넣을 거래에 체크하세요.</p>
    <ul className="divide-y rounded-xl border">{(all ? mine : mine.slice(0, 12)).map((c) => { const v = limitView(c, d.today), id = claimId(c); return (
      <li key={id}><label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2">
        <Checkbox checked={picked.has(id)} onCheckedChange={() => flip(id)} className="h-5 w-5" />
        <span className="min-w-0 flex-1"><span className="flex gap-2"><span className="min-w-0 flex-1 truncate font-medium">{c.title}</span><span className="shrink-0 font-semibold tabular-nums">{wonText(c.open_amount)}</span></span>
          <span className="block text-[13px] text-muted-foreground">{c.claim_on ? `${dot(c.claim_on)} · ` : ""}<span className={cn("font-medium", TONE[v.tone])}>{v.text}</span></span></span></label></li>); })}</ul>
    {!all && mine.length > 12 && <Button variant="outline" className="h-11 w-full rounded-xl" onClick={() => setAll(true)}>{mine.length - 12}건 더 보기</Button>}
    {overOn && <Warn>시효가 지난 것 같은 거래를 골랐어요. 달라고 하기 전에 변호사와 상의하세요.</Warn>}
    <p>금액이 다르면 먼저 <Link to={`/customers/${customerId}#customer-ledger`} className="font-medium text-primary underline underline-offset-4">거래 원장에서 고쳐요</Link>.</p>
    <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="min-h-11 text-sm font-medium text-primary">날짜를 어떻게 셌나요?</button>
    {more && <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
      <li>물건값·수리비 3년(민법 163조), 빌려준 값 1년(164조), 법원에서 확정된 것 10년(165조)으로 셌어요.</li>
      <li>그 안에 돈을 받거나 서명을 받으면 그날부터 다시 세요. 지난 뒤에 받은 돈은 되살린 것으로 치지 않아요.</li>
      <li>날짜는 통장에 찍힌 입금과 서명처럼 보여 줄 수 있는 것만으로 셌어요. 장부에만 적은 현금은 증거로 치지 않아요.</li>
      <li>전화나 문자를 했다고, 새로 거래했다고 늘어나지 않아요. 손님이 「이 건 값」이라고 정해 낸 돈은 알 수 없어요.</li>
    </ul>}
  </>;
}

type StepProps = { d: DebtDetail; person: DebtPerson; chosen: DebtClaim[]; events: DebtEvent[]; co: PrintCompany | null; print: (html: string) => void };
/** 한 일 적기: 저장 번호를 화면이 만들어 보내 두 번 눌러도 한 줄이다 */
function useSaveEvent(personId: string) {
  const save = useDebtAction("save_debt_event");
  const id = useRef(crypto.randomUUID());
  const put = (p: { kind: DebtEventKind; on_date: string } & Record<string, unknown>, done: string, after?: () => void) => save.mutate({ p: { id: id.current, customer_id: personId, ...p } }, {
    onSuccess: () => { id.current = crypto.randomUUID(); toast.success(done); after?.(); }, onError: (e) => toast.error((e as Error).message) });
  return { put, busy: save.isPending };
}
const DateField = ({ label, value, onChange, min, max }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string }) =>
  <label className="block text-sm font-medium">{label}<Input type="date" value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} className="mt-1 h-11 rounded-xl" /></label>;
const Save = ({ busy, disabled, onClick, children }: { busy: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) =>
  <Button className="h-12 w-full rounded-xl text-base font-bold" disabled={busy || disabled} onClick={onClick}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{children}</Button>;

function Contact({ d, person, chosen, co }: StepProps) {
  const missed = [...d.promises].reverse().find((p) => p.on < d.today);
  const [tone, setTone] = useState<SmsTone>(missed ? "late" : d.events.some((e) => e.kind === "연락") ? "again" : "soft");
  const amount = sumOpen(chosen), left = sumOpen(d.claims.filter((c) => c.debtor_id === person.id)) - amount;
  const draft = smsText(tone, { name: person.name, amount, today: d.today, company: co?.company_name || "광문농기", promised: missed?.on });
  const [own, setOwn] = useState<string | null>(null), [on, setOn] = useState(d.today), [until, setUntil] = useState(""), [note, setNote] = useState("");
  const { put, busy } = useSaveEvent(person.id);
  const text = own ?? draft, quiet = isQuietHour(), tel = person.phone?.replace(/[^0-9+]/g, "");
  return <>
    {quiet && <Warn>밤 9시부터 아침 8시까지는 연락하지 않아요. 글만 미리 볼 수 있어요.</Warn>}
    {!chosen.length ? <Warn>골라 둔 거래가 없어요. 「얼마인지 보기」에서 체크하거나, 지난 거래뿐이면 변호사와 상의하세요.</Warn> : <>
      <div role="radiogroup" aria-label="문자 말투" className="flex flex-wrap gap-2">{SMS_TONES.map((t) => <Button key={t.value} role="radio" aria-checked={tone === t.value} variant={tone === t.value ? "default" : "outline"} className="h-11 rounded-full px-4" onClick={() => { setTone(t.value); setOwn(null); }}>{t.label}</Button>)}</div>
      <Textarea aria-label="문자 글" value={text} onChange={(e) => setOwn(e.target.value)} rows={6} maxLength={600} className="rounded-xl text-[15px]" />
      {left > 0 && <p className="text-sm">고르지 않은 거래 {wonText(left)}은 이 글에서 뺐어요.</p>}
      <div className="grid grid-cols-3 gap-2">
        {([["전화", Phone, `tel:${tel}`], ["문자 앱", MessageSquare, `sms:${tel}?body=${encodeURIComponent(text)}`]] as const).map(([l, I, href]) => quiet || !tel ? <Button key={l} variant="outline" disabled className="h-12 gap-1.5 rounded-xl px-2"><I className="h-4 w-4" />{l}</Button>
          : <Button key={l} asChild variant="outline" className="h-12 gap-1.5 rounded-xl px-2"><a href={href}><I className="h-4 w-4" />{l}</a></Button>)}
        <Button variant="outline" disabled={quiet} className="h-12 gap-1.5 rounded-xl px-2" onClick={() => void copyText(text, "문자 글을 복사했어요")}><Copy className="h-4 w-4" />복사</Button>
      </div>
      <p className="text-[13px] text-muted-foreground">{tel ? `${person.name}님 ${person.phone}. ` : `${person.name}님 전화번호가 없어요. `}문자는 휴대폰에서 직접 보내요. 가족이나 이웃에게는 알리지 않아요.</p>
    </>}
    {d.can && <div className="space-y-2 border-t pt-3">
      <p className="font-semibold">연락했으면 적어 두기</p>
      <div className="grid grid-cols-2 gap-2"><DateField label="연락한 날" value={on} max={d.today} onChange={setOn} /><DateField label="갚기로 한 날 (있으면)" value={until} min={on} onChange={setUntil} /></div>
      <Input aria-label="무슨 말을 했는지" value={note} maxLength={500} placeholder={NOTE_HINT} onChange={(e) => setNote(e.target.value)} className="h-11 rounded-xl" />
      <Save busy={busy} disabled={!on} onClick={() => put({ kind: "연락", on_date: on, promised_on: until || null, note }, "연락한 것을 적었어요", () => { setNote(""); setUntil(""); })}>연락했어요</Save>
    </div>}
  </>;
}

function Paper({ d, person, chosen, co, print }: StepProps) {
  const [by, setBy] = useState(""), [on, setOn] = useState(d.today), [note, setNote] = useState("");
  const { put, busy } = useSaveEvent(person.id);
  // 다 골랐으면 그 사람 빚 전부, 아니면 고른 거래만 다시 센다 (이월은 거래 번호가 없어 '이월'이라고만 남긴다)
  const keys = chosen.map((c) => c.claim_key ?? "이월"), whole = chosen.length === d.claims.filter((c) => c.debtor_id === person.id).length;
  return <>
    <p><b>{person.name}</b>님 본인이 {wonText(sumOpen(chosen))}이 남았다고 확인하는 종이예요. 서명받으면 그날부터 시효를 다시 세요.</p>
    <DateField label="갚을 날 (비우면 손으로 적어요)" value={by} min={d.today} onChange={setBy} />
    <Button variant="outline" disabled={!chosen.length} className="h-12 w-full gap-2 rounded-xl font-bold" onClick={() => print(balanceHtml({ person, claims: chosen, on: d.today, payBy: by || null, company: co }))}><Printer className="h-4 w-4" />잔액 확인서 인쇄</Button>
    <p className="text-[13px] text-muted-foreground">변호사가 문구를 보기 전이라 「초안」이라고 찍혀요.</p>
    {d.can && <div className="space-y-2 border-t pt-3">
      <p className="font-semibold">본인이 서명했으면 적기</p>
      <DateField label="서명한 날" value={on} max={d.today} onChange={setOn} />
      <Input aria-label="종이를 둔 곳" value={note} maxLength={500} placeholder="종이를 둔 곳. 예: 사무실 2번 서랍" onChange={(e) => setNote(e.target.value)} className="h-11 rounded-xl" />
      <Save busy={busy} disabled={!on || !chosen.length} onClick={() => put({ kind: "잔액 확인서", on_date: on, amount: sumOpen(chosen), note, claim_keys: whole ? null : keys }, "서명받은 것을 적었어요", () => setNote(""))}>서명받았어요</Save>
    </div>}
  </>;
}

function Plan({ d, person, owed }: { d: DebtDetail; person: DebtPerson; owed: number }) {
  const [open, setOpen] = useState(false);
  const { refetch } = useDebt(d.customer.id);
  return <>
    {d.promises.length ? <ul className="divide-y rounded-xl border">{d.promises.map((p) => <li key={p.id} className="flex items-center gap-3 px-3 py-2.5"><span className="flex-1">{dot(p.on)}{p.on < d.today && <span className="ml-2 text-sm font-medium text-red-700 dark:text-red-300">지났어요</span>}</span><b className="tabular-nums">{wonText(p.amount)}</b></li>)}</ul> : <p>아직 받은 약속이 없어요. 한 번에 어려우면 달마다 나눠 적을 수 있어요.</p>}
    <p className="text-[13px] text-muted-foreground">약속만 적어서는 시효가 늘지 않아요. 잔액 확인서에 서명을 같이 받아 두세요.</p>
    {d.can && <Button className="h-12 w-full rounded-xl font-bold" onClick={() => setOpen(true)}>입금 약속 적기</Button>}
    {open && <PromiseDialog open onOpenChange={(v) => { if (!v) { setOpen(false); void refetch(); } }} customer={{ id: person.id, name: person.name }} outstanding={owed} />}
  </>;
}

function Mail({ d, person, chosen, co, print }: StepProps) {
  const [by, setBy] = useState(addDaysKst(14)), [acc, setAcc] = useState(""), [on, setOn] = useState(d.today), [no, setNo] = useState("");
  const { put, busy } = useSaveEvent(person.id);
  return <>
    <p>연락과 약속으로 안 될 때, 우체국에서 내용증명으로 보내는 글이에요. 보내기 전에 변호사에게 보여 주세요.</p>
    <Warn>보낸 것만으로는 부족해요. 6개월 안에 법원에 내지 않으면 시효를 멈춘 효력이 사라져요(민법 174조).</Warn>
    {!person.address && <Warn>{person.name}님 주소가 비어 있어요. 고객 화면에서 먼저 채워 주세요.</Warn>}
    <div className="grid gap-2 sm:grid-cols-2"><DateField label="언제까지 달라고 할지" value={by} min={d.today} onChange={setBy} /><label className="block text-sm font-medium">받을 통장 (직접 적기)<Input value={acc} maxLength={80} placeholder="은행, 번호, 예금주" onChange={(e) => setAcc(e.target.value)} className="mt-1 h-11 rounded-xl" /></label></div>
    <Button variant="outline" disabled={!chosen.length} className="h-12 w-full gap-2 rounded-xl font-bold" onClick={() => print(demandHtml({ person, claims: chosen, on: d.today, payBy: by || null, company: co, account: acc }))}><Printer className="h-4 w-4" />글 인쇄 ({wonText(sumOpen(chosen))})</Button>
    {d.can && <div className="space-y-2 border-t pt-3">
      <p className="font-semibold">우체국에서 보냈으면 적기</p>
      <div className="grid grid-cols-2 gap-2"><DateField label="보낸 날" value={on} max={d.today} onChange={setOn} /><label className="block text-sm font-medium">등기번호<Input value={no} maxLength={60} onChange={(e) => setNo(e.target.value)} className="mt-1 h-11 rounded-xl" /></label></div>
      <Save busy={busy} disabled={!on} onClick={() => put({ kind: "내용증명", on_date: on, ref_no: no, proof: "우체국", amount: sumOpen(chosen) || null }, "보낸 것을 적었어요. 6개월 날짜를 챙겨 드릴게요", () => setNo(""))}>보냈어요</Save>
    </div>}
  </>;
}

const COURT_KINDS: { value: DebtEventKind; label: string }[] = [{ value: "지급명령 신청", label: "지급명령" }, { value: "소송", label: "소송" }, { value: "가압류", label: "가압류" }, { value: "확정", label: "확정됐어요" }];
function Court({ d, person, chosen, events }: StepProps) {
  const [kind, setKind] = useState<DebtEventKind | null>(null), [on, setOn] = useState(d.today), [no, setNo] = useState(""), [making, setMaking] = useState(false);
  const { put, busy } = useSaveEvent(person.id), due = courtDue(events);
  const excel = async () => {
    setMaking(true);
    try {
      const X = await import("xlsx"), wb = X.utils.book_new();
      for (const [name, list] of Object.entries(courtSheets(d, person, chosen))) { const ws = X.utils.aoa_to_sheet(list); ws["!cols"] = [{ wch: 16 }, { wch: 34 }, { wch: 14 }, { wch: 16 }, { wch: 30 }]; X.utils.book_append_sheet(wb, ws, name); }
      X.writeFile(wb, `받을돈_${person.name}_${d.today}.xlsx`);
    } catch { toast.error("엑셀을 만들지 못했어요. 다시 눌러 주세요"); } finally { setMaking(false); }
  };
  return <>
    {due && <Warn>내용증명 효력을 살리려면 {dot(due)}까지 법원에 내야 해요.</Warn>}
    <p>변호사나 법원 전자소송에 옮길 거래표예요. 거래명세서와 서명받은 종이도 같이 챙기세요. 재산을 숨길 것 같으면 변호사에게 가압류를 상의하세요.</p>
    <Button variant="outline" disabled={!chosen.length || making} className="h-12 w-full gap-2 rounded-xl font-bold" onClick={() => void excel()}>{making ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}거래표 엑셀 받기</Button>
    {d.can && <div className="space-y-2 border-t pt-3">
      <p className="font-semibold">법원에 냈으면 적기</p>
      <div role="radiogroup" aria-label="무엇을 했는지" className="flex flex-wrap gap-2">{COURT_KINDS.map((k) => <Button key={k.value} role="radio" aria-checked={kind === k.value} variant={kind === k.value ? "default" : "outline"} className="h-11 rounded-full px-4" onClick={() => setKind(k.value)}>{k.label}</Button>)}</div>
      {kind && <><div className="grid grid-cols-2 gap-2"><DateField label={kind === "확정" ? "확정된 날" : "낸 날"} value={on} max={d.today} onChange={setOn} /><label className="block text-sm font-medium">사건번호<Input value={no} maxLength={60} onChange={(e) => setNo(e.target.value)} className="mt-1 h-11 rounded-xl" /></label></div>
        <Save busy={busy} disabled={!on} onClick={() => put({ kind, on_date: on, ref_no: no, proof: "법원", amount: sumOpen(chosen) || null }, "법원에 낸 것을 적었어요", () => { setNo(""); setKind(null); })}>적기</Save></>}
    </div>}
  </>;
}

function History({ d }: { d: DebtDetail }) {
  const del = useDebtAction("delete_debt_event");
  if (!d.events.length) return null;
  const name = (id: string) => d.people.length > 1 ? d.people.find((p) => p.id === id)?.name : null;
  return (
    <section className="space-y-2"><h3 className="font-bold">지금까지 한 일</h3>
      <ul className="divide-y rounded-2xl border">{d.events.map((e) => (
        <li key={e.id} className="flex min-h-14 items-center gap-2 px-4 py-2"><span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{dot(e.on_date)} {e.kind}{e.promised_on && ` · ${dot(e.promised_on)}에 갚기로`}</span><span className="block text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{[name(e.customer_id), e.note, e.ref_no, e.by].filter(Boolean).join(" · ")}</span></span>
          {d.can && <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 text-muted-foreground" aria-label={`${dot(e.on_date)} ${e.kind} 지우기`} disabled={del.isPending} onClick={async () => { if (await confirmAction("이 기록을 지울까요? 시효 날짜도 다시 셀게요.", "delete")) del.mutate({ p_id: e.id }, { onSuccess: () => toast.success("지웠어요"), onError: (x) => toast.error((x as Error).message) }); }}><Trash2 className="h-4 w-4" /></Button>}</li>
      ))}</ul></section>
  );
}
