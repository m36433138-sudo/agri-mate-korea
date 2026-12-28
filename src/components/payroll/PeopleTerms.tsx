/** 직원 조건: 사람마다 기본급·수당·보험·받을 계좌. 바뀌면 「언제부터」로 새 줄을 더한다 */
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ReasonDialog } from "@/components/flow/ReasonDialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { callRpc } from "@/lib/callRpc";
import { fromText, ITEM_NAME, won } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { Card, Chip, Field, Go, Note, PayDialog, selectClass, Won, WonInput } from "./PayParts";
import { useCall, usePaySetup, type PayPerson, type PaySetup, type PayTerms } from "./payrollData";

/** 오늘 쓰는 조건과 앞으로 쓸 조건 */
export const termsNow = (p: Pick<PayPerson, "terms">, today: string) => [...p.terms].sort((a, b) => b.starts_on.localeCompare(a.starts_on)).find((t) => t.starts_on <= today) ?? null;
/** 통상시급 (서버와 같은 식: 통상임금에 넣는 수당까지 더해 한 달 기준 시간으로 나눈다) */
export function hourlyOf(t: Pick<PayTerms, "base_pay" | "monthly_hours" | "items">, setup: Pick<PaySetup, "items">, flag: "ordinary" | "min_wage" = "ordinary"): number {
  const add = t.items.reduce((n, x) => n + (setup.items.find((i) => i.code === x.code)?.[flag] ? x.amount : 0), 0);
  return t.monthly_hours > 0 ? (t.base_pay + add) / t.monthly_hours : 0;
}
const minWage = (s: PaySetup, on: string) => [...s.rates].filter((r) => r.kind === "최저시급" && r.status === "확정" && r.starts_on <= on).sort((a, b) => b.starts_on.localeCompare(a.starts_on))[0]?.amount ?? null;
const lacks = (p: PayPerson, t: PayTerms | null) => [!t && !p.terms.length && "조건 없음", t && ((t.np_on && !t.np_base) || (t.hi_on && !t.hi_base)) && "보험 기준 없음", !p.bank && "계좌 없음", !p.join && "입사일 없음", !p.birth && "생년월일 없음"].filter(Boolean) as string[];

export function PeopleTerms({ hide }: { hide?: boolean }) {
  const { data: s, error } = usePaySetup();
  const [params, setParams] = useSearchParams();
  const who = params.get("who"), can = s?.level !== "view";
  const pick = (id: string | null) => { const n = new URLSearchParams(params); if (id) n.set("who", id); else n.delete("who"); setParams(n, { replace: true }); };
  if (error) return <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card>;
  if (!s) return <Skeleton className="h-96 rounded-3xl" />;
  const on = s.people.filter((p) => !p.skip && (p.active || p.terms.length > 0)), off = s.people.filter((p) => p.skip), left = on.filter((p) => p.active && lacks(p, termsNow(p, s.today)).length).length, cur = s.people.find((p) => p.id === who);
  return (
    <div className="space-y-4">
      {left > 0 && <Note tone="warn">{left}명은 아직 덜 채웠어요. 이름을 눌러 빠진 것을 넣어 주세요.</Note>}
      <Card className="px-2 pb-2 sm:px-2">
        <ul className="grid lg:grid-cols-2 lg:gap-x-2">{on.map((p) => {
          const t = termsNow(p, s.today), miss = p.active ? lacks(p, t) : [], next = p.terms.find((x) => x.starts_on > s.today);
          return (
            <li key={p.id}><button type="button" onClick={() => pick(p.id)} className="flex min-h-16 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-foreground/[0.04]">
              <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">{p.name}{!p.active && <Chip>퇴사</Chip>}{miss.map((x) => <Chip key={x} tone={x === "조건 없음" ? "red" : "amber"}>{x}</Chip>)}{next && <Chip tone="blue">{fromText(next.starts_on)} 바뀜</Chip>}</span>
                <span className="mt-0.5 block text-[13px] text-muted-foreground">{[p.branch, t?.job ?? p.position, s.companies.find((c) => c.id === (t?.company_id ?? p.company_id))?.name].filter(Boolean).join(" · ")}</span></span>
              {t && !hide && <span className="shrink-0 text-right text-[15px] font-semibold"><Won n={t.base_pay + t.items.reduce((n, x) => n + x.amount, 0) + t.fixed_ot_pay} /><span className="block text-xs font-normal text-muted-foreground">매달</span></span>}<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button></li>
          );
        })}</ul>
        {off.length > 0 && <details className="mx-1 mt-1 rounded-2xl px-2 py-1"><summary className="min-h-11 cursor-pointer text-sm font-semibold leading-[2.75rem] text-muted-foreground">급여를 안 만드는 사람 {off.length}명</summary>
          <ul>{off.map((p) => <li key={p.id}><button type="button" onClick={() => pick(p.id)} className="flex min-h-12 w-full items-center gap-2 rounded-xl px-1 text-left text-sm hover:bg-foreground/[0.04]"><span className="font-semibold">{p.name}</span><span className="min-w-0 flex-1 truncate text-muted-foreground">{p.skip}</span><ChevronRight className="h-4 w-4 text-muted-foreground" /></button></li>)}</ul></details>}
      </Card>
      {cur && <PersonDialog key={cur.id} s={s} p={cur} can={can} onClose={() => pick(null)} />}
    </div>
  );
}

function PersonDialog({ s, p, can, onClose }: { s: PaySetup; p: PayPerson; can: boolean; onClose: () => void }) {
  const [form, setForm] = useState<{ base: PayTerms | null; edit: boolean } | null>(null), [acc, setAcc] = useState(false), [skip, setSkip] = useState(false), [del, setDel] = useState<PayTerms | null>(null), [seen, setSeen] = useState<string | null>(null);
  const setSkipCall = useCall("set_payroll_skip"), drop = useCall("delete_pay_terms");
  useEffect(() => { if (!seen) return; const t = setTimeout(() => setSeen(null), 20_000); return () => clearTimeout(t); }, [seen]);
  const list = [...p.terms].sort((a, b) => b.starts_on.localeCompare(a.starts_on)), now = termsNow(p, s.today);
  const reveal = async () => { try { setSeen(await callRpc<string>("reveal_pay_account", { p_employee: p.id })); } catch (e) { toast.error((e as Error).message); } };
  return (
    <PayDialog title={`${p.name} 급여 조건`} onClose={onClose}>
      {p.skip ? <Note><b>급여를 안 만드는 사람</b>이에요. {p.skip}{can && <> <button type="button" className="font-semibold underline underline-offset-4" onClick={() => setSkipCall.mutate({ p_employee: p.id, p_reason: "" }, { onSuccess: () => toast.success("다시 급여를 만들어요") })}>다시 만들기</button></>}</Note> : <>
        {(!p.join || !p.birth) && <Note tone="warn">{[!p.join && "입사일", !p.birth && "생년월일"].filter(Boolean).join("과 ")}이 비어 있어요. 명세서와 연차에 필요해요. <Go to="/hr">인사관리에서 넣기</Go></Note>}
        {list.length === 0 ? <div className="rounded-2xl border border-dashed px-4 py-6 text-center"><p className="text-[15px] font-semibold">아직 급여 조건이 없어요</p><p className="mt-1 text-sm text-muted-foreground">근로계약서를 보고 한 번만 넣으면 달마다 저절로 셈해요.</p>{can && <Button className="mt-4 h-12 rounded-2xl px-6 text-base font-bold" onClick={() => setForm({ base: null, edit: false })}>급여 조건 넣기</Button>}</div>
          : <><ul className="space-y-2.5">{list.map((t) => <Terms key={t.id} t={t} s={s} state={t.id === now?.id ? "지금" : t.starts_on > s.today ? "앞으로" : "예전"} can={can} onEdit={() => setForm({ base: t, edit: true })} onDelete={() => setDel(t)} />)}</ul>
            {can && <Button variant="outline" className="h-12 w-full gap-2 rounded-xl text-[15px] font-bold" onClick={() => setForm({ base: list[0], edit: false })}><Plus className="h-4 w-4" />월급이 바뀌어요 (새 조건)</Button>}</>}
        <div className="flex items-center gap-3 rounded-2xl border px-4 py-3"><div className="min-w-0 flex-1"><p className="text-sm text-muted-foreground">월급 받을 계좌</p><p className="truncate text-[15px] font-semibold tabular-nums">{p.bank ? `${p.bank.bank} ${seen ?? p.bank.masked}` : "아직 없어요"}</p>{p.bank && <p className="text-[13px] text-muted-foreground">예금주 {p.bank.holder}</p>}</div>
          {p.bank && can && !seen && <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="계좌번호 보기" onClick={() => void reveal()}><Eye className="h-4 w-4" /></Button>}
          {can && <Button variant="outline" className="h-11 rounded-xl" onClick={() => setAcc(true)}>{p.bank ? "바꾸기" : "넣기"}</Button>}</div>
        {!p.has_account && <Note>전산 계정이 없는 사람이에요. 명세서는 인쇄해서 드리고 「종이로 드림」을 눌러 주세요.</Note>}
        {can && !list.some((t) => t.used) && <button type="button" onClick={() => setSkip(true)} className="min-h-11 text-sm text-muted-foreground underline underline-offset-4">이 사람은 여기서 급여를 안 만들어요</button>}
      </>}
      {form && <TermsForm s={s} p={p} base={form.base} edit={form.edit} onClose={() => setForm(null)} />}
      {acc && <AccountForm p={p} onClose={() => setAcc(false)} />}
      {skip && <ReasonDialog title={`${p.name}님 급여를 안 만들까요?`} hint="다른 회사에서 월급을 받거나 무보수인 사람이에요. 언제든 되돌릴 수 있어요." label="이유" button="안 만들기" busy={setSkipCall.isPending} onClose={() => setSkip(false)} onSubmit={(r) => setSkipCall.mutate({ p_employee: p.id, p_reason: r }, { onSuccess: () => setSkip(false) })} />}
      <AlertDialog open={!!del} onOpenChange={(v) => !v && setDel(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{del && fromText(del.starts_on)} 쓰는 조건을 지울까요?</AlertDialogTitle><AlertDialogDescription>급여 표는 휴지통에 남지 않아서 되돌릴 수 없어요. 아직 확정한 급여에 쓰지 않은 조건만 지울 수 있어요.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>그만두기</AlertDialogCancel><AlertDialogAction disabled={drop.isPending} onClick={() => del && drop.mutate({ p_id: del.id }, { onSuccess: () => { toast.success("지웠어요"); setDel(null); } })}>지우기</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </PayDialog>
  );
}

function Terms({ t, s, state, can, onEdit, onDelete }: { t: PayTerms; s: PaySetup; state: "지금" | "앞으로" | "예전"; can: boolean; onEdit: () => void; onDelete: () => void }) {
  const [more, setMore] = useState(state !== "예전");
  const rows: [string, React.ReactNode][] = [["기본급", <Won key="b" n={t.base_pay} />], ...t.items.map((x): [string, React.ReactNode] => [s.items.find((i) => i.code === x.code)?.name ?? ITEM_NAME[x.code] ?? x.code, <Won key={x.code} n={x.amount} />]),
    ...(t.fixed_ot_pay ? [[`고정연장수당 (${t.fixed_ot_hours}시간)`, <Won key="f" n={t.fixed_ot_pay} />] as [string, React.ReactNode]] : []), ["통상시급", won(Math.round(hourlyOf(t, s)))], ["연장·야간·휴일 수당", t.overtime ? "일한 만큼 셈해요" : "셈하지 않아요"], ...(t.old_hourly ? [["지금 방식 연장 시급", <Won key="o" n={t.old_hourly} />] as [string, React.ReactNode]] : []),
    ["국민연금 기준", t.np_on ? t.np_base ? <Won key="n" n={t.np_base} /> : "비어 있음" : "안 냄"], ["건강보험 기준", t.hi_on ? t.hi_base ? <Won key="h" n={t.hi_base} /> : "비어 있음" : "안 냄"], ["고용·산재보험", `${t.ei_on ? "고용 냄" : "고용 안 냄"} · ${t.wc_on ? "산재 냄" : "산재 안 냄"}`], ["부양가족", `${t.dependents}명 (본인 포함)${t.children_8_20 ? ` · 8~20세 자녀 ${t.children_8_20}명` : ""}${t.children_u6 ? ` · 6세 이하 ${t.children_u6}명` : ""}`]];
  return (
    <li className={cn("rounded-2xl border", state === "예전" && "opacity-80")}>
      <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-14 w-full items-center gap-2 px-4 py-2.5 text-left"><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 text-[15px] font-bold">{fromText(t.starts_on)} <Chip tone={state === "지금" ? "green" : state === "앞으로" ? "blue" : "gray"}>{state}</Chip></span><span className="block text-[13px] text-muted-foreground">{t.kind} · {t.job} · {s.companies.find((c) => c.id === t.company_id)?.name}</span></span><ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", more && "rotate-180")} /></button>
      {more && <div className="border-t px-4 pb-3 pt-1"><dl className="divide-y">{rows.map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-3 py-2 text-sm"><dt className="shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 text-right font-medium [word-break:keep-all]">{v}</dd></div>)}</dl>
        {t.min_wage_note && <p className="pb-2 text-[13px] text-muted-foreground">최저임금 까닭: {t.min_wage_note}</p>}{t.note && <p className="pb-2 text-[13px] text-muted-foreground">{t.note}</p>}
        {can && (t.used ? <p className="text-[13px] text-muted-foreground">이미 확정한 급여에 쓴 조건이라 고칠 수 없어요. 바뀌면 새 조건을 더해 주세요.</p> : <div className="flex gap-2"><Button variant="outline" className="h-10 gap-1.5 rounded-xl" onClick={onEdit}><Pencil className="h-4 w-4" />고치기</Button><Button variant="ghost" className="h-10 gap-1.5 rounded-xl text-muted-foreground" onClick={onDelete}><Trash2 className="h-4 w-4" />지우기</Button></div>)}</div>}
    </li>
  );
}

const KINDS = ["정규", "기간제", "단시간", "일용", "임원"];
type Draft = Omit<PayTerms, "id" | "used" | "base_pay" | "monthly_hours" | "fixed_ot_hours"> & { base_pay: number | null; monthly_hours: string; fixed_ot_hours: string };
function TermsForm({ s, p, base, edit, onClose }: { s: PaySetup; p: PayPerson; base: PayTerms | null; edit: boolean; onClose: () => void }) {
  const call = useCall<string>("save_pay_terms");
  const [t, setT] = useState<Draft>(() => base ? { ...base, starts_on: edit ? base.starts_on : "", monthly_hours: String(base.monthly_hours), fixed_ot_hours: base.fixed_ot_hours ? String(base.fixed_ot_hours) : "" } : {
    company_id: p.company_id ?? (s.companies.filter((c) => c.settings).length === 1 ? s.companies.find((c) => c.settings)!.id : ""), starts_on: p.join ?? "", kind: "정규", job: p.position ?? "", base_pay: null, monthly_hours: "209", overtime: true, fixed_ot_hours: "", fixed_ot_pay: 0, old_hourly: p.old_hourly ?? 0, items: [], dependents: 1, children_8_20: 0, children_u6: 0, np_on: true, np_base: null, hi_on: true, hi_base: null, ei_on: true, wc_on: true, min_wage_note: null, note: null });
  const set = (x: Partial<Draft>) => setT((v) => ({ ...v, ...x }));
  const items = s.items.filter((i) => i.how === "매달" && i.active), got = (code: string) => t.items.find((x) => x.code === code)?.amount ?? null;
  const setItem = (code: string, n: number | null) => set({ items: [...t.items.filter((x) => x.code !== code), ...(n ? [{ code, amount: n }] : [])] });
  const full = { base_pay: t.base_pay ?? 0, monthly_hours: Number(t.monthly_hours) || 0, items: t.items }, hourly = hourlyOf(full, s), low = hourlyOf(full, s, "min_wage"), min = minWage(s, t.starts_on || s.today), under = t.kind !== "임원" && !!t.base_pay && min != null && low < min;
  const same = base && !edit && t.base_pay === base.base_pay && JSON.stringify(t.items) === JSON.stringify(base.items) && t.fixed_ot_pay === base.fixed_ot_pay;
  const bad = [!t.company_id && "어느 사업자 소속인지 골라 주세요", !t.starts_on && "언제부터인지 날짜를 넣어 주세요", !t.job.trim() && "하는 일을 적어 주세요", t.base_pay == null && "기본급을 넣어 주세요", !(Number(t.monthly_hours) > 0) && "한 달 기준 시간을 넣어 주세요", !!Number(t.fixed_ot_hours) !== !!t.fixed_ot_pay && "고정연장은 시간과 금액을 둘 다 넣어 주세요"].filter(Boolean) as string[];
  const save = () => call.mutate({ p: { ...t, id: edit ? base!.id : null, employee_id: p.id, monthly_hours: Number(t.monthly_hours), fixed_ot_hours: Number(t.fixed_ot_hours) || 0 } }, { onSuccess: () => { toast.success("급여 조건을 저장했어요"); onClose(); } });
  const sum = (t.base_pay ?? 0) + t.items.reduce((n, x) => n + x.amount, 0) + t.fixed_ot_pay;
  const head = (n: number, text: string) => <h3 className="flex items-center gap-2 pt-2 text-[17px] font-bold"><span className="grid h-6 w-6 place-items-center rounded-full bg-foreground text-xs text-background">{n}</span>{text}</h3>;
  const num = (label: string, k: "dependents" | "children_8_20" | "children_u6", min0 = 0) => <Field label={label}><Input type="number" inputMode="numeric" min={min0} max={20} value={t[k]} onChange={(e) => set({ [k]: Math.max(min0, Math.min(20, Number(e.target.value) || min0)) })} className="h-11 rounded-xl" /></Field>;
  const ins = (label: string, on: "np_on" | "hi_on", b: "np_base" | "hi_base", hint: string) => <div className="rounded-2xl border px-4 py-3"><label className="flex min-h-10 items-center justify-between gap-3 text-[15px] font-semibold">{label}<Switch checked={t[on]} onCheckedChange={(v) => set({ [on]: v })} /></label>{t[on] && <Field label={hint} hint="공단 결정통지서에 적힌 금액이에요. 모르면 비우고 나중에 넣어도 돼요."><WonInput value={t[b]} onChange={(n) => set({ [b]: n })} label={hint} /></Field>}</div>;
  return (
    <PayDialog title={edit ? "급여 조건 고치기" : base ? "새 급여 조건" : "급여 조건 넣기"} hint={edit ? undefined : base ? "바뀌는 날부터 새 조건을 써요. 앞 달 급여는 그대로예요." : "근로계약서를 옆에 두고 적어 주세요."} onClose={onClose} onSave={save} saving={call.isPending} blocked={bad}>
      {head(1, "언제부터, 무슨 일을")}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="언제부터" hint={!base && p.join ? "처음 넣는 조건은 입사한 날부터 적어 두면 돼요." : undefined}><Input type="date" value={t.starts_on} onChange={(e) => set({ starts_on: e.target.value })} className="h-11 rounded-xl" /></Field>
        <Field label="소속 사업자"><select value={t.company_id} onChange={(e) => set({ company_id: e.target.value })} className={selectClass}><option value="">골라 주세요</option>{s.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="하는 일" hint="임금대장에 들어가요. 예: 농기계 수리"><Input value={t.job} maxLength={60} onChange={(e) => set({ job: e.target.value })} className="h-11 rounded-xl" /></Field>
        <Field label="고용 형태"><select value={t.kind} onChange={(e) => set({ kind: e.target.value, ...(e.target.value === "임원" ? { overtime: false, ei_on: false, wc_on: false } : {}) })} className={selectClass}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></Field>
      </div>
      {head(2, "달마다 주는 돈")}
      <Field label="기본급 (한 달)" hint={p.old_salary && t.base_pay == null ? <button type="button" className="font-semibold text-primary underline underline-offset-4" onClick={() => set({ base_pay: p.old_salary })}>인사카드에 적힌 {won(p.old_salary)} 쓰기</button> : undefined}><WonInput value={t.base_pay} onChange={(n) => set({ base_pay: n })} label="기본급" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">{items.map((i) => <Field key={i.code} label={i.name} hint={i.hint}><WonInput value={got(i.code)} onChange={(n) => setItem(i.code, n)} label={i.name} placeholder="없음" /></Field>)}</div>
      {!!t.base_pay && <div className="rounded-2xl bg-foreground/[0.04] px-4 py-3 text-sm"><p className="flex justify-between gap-3 text-[15px] font-bold"><span>매달 나가는 돈</span><Won n={sum} /></p><p className="mt-1 flex justify-between gap-3 text-muted-foreground"><span>통상시급</span><span className="tabular-nums">{won(Math.round(hourly))}</span></p>{min != null && <p className="flex justify-between gap-3 text-muted-foreground"><span>최저시급과 견주면</span><span className="tabular-nums">{won(Math.floor(low))} / {won(min)}</span></p>}</div>}
      {under && <><Note tone="bad">시간당 {won(Math.floor(low))}이라 최저임금 {won(min)}보다 적어요. 이대로는 급여를 확정할 수 없어요.</Note><Field label="그래도 되는 까닭이 있으면" hint="1년 이상 계약한 수습 석 달처럼 법에 정한 경우만이에요. 노무사에게 확인하고 적어 주세요."><Input value={t.min_wage_note ?? ""} maxLength={200} onChange={(e) => set({ min_wage_note: e.target.value || null })} className="h-11 rounded-xl" /></Field></>}
      {same && <Note>앞 조건과 금액이 같아요. 다른 것만 바뀌는 거라면 그대로 저장해도 돼요.</Note>}
      {head(3, "연장·휴일 수당")}
      <label className="flex min-h-12 items-center justify-between gap-3 rounded-2xl border px-4 text-[15px] font-semibold">일한 시간대로 수당을 셈해요<Switch checked={t.overtime} onCheckedChange={(v) => set({ overtime: v })} /></label>
      {t.overtime && <div className="grid gap-3 sm:grid-cols-2">
        <Field label="한 달 기준 시간" hint="주 40시간이면 209시간이에요."><Input inputMode="decimal" value={t.monthly_hours} onChange={(e) => set({ monthly_hours: e.target.value.replace(/[^\d.]/g, "") })} className="h-11 rounded-xl text-right tabular-nums" /></Field>
        <Field label="지금 방식의 연장 시급" hint="지금까지 시트에서 시간에 곱하던 금액이에요. 나란히 볼 때 써요."><WonInput value={t.old_hourly || null} onChange={(n) => set({ old_hourly: n ?? 0 })} label="지금 방식의 연장 시급" placeholder="없음" /></Field>
        <Field label="고정연장 시간 (한 달)" hint="계약서에 연장 몇 시간 몫이 미리 들어 있을 때만 적어요."><Input inputMode="decimal" value={t.fixed_ot_hours} placeholder="없음" onChange={(e) => set({ fixed_ot_hours: e.target.value.replace(/[^\d.]/g, "") })} className="h-11 rounded-xl text-right tabular-nums" /></Field>
        <Field label="고정연장수당"><WonInput value={t.fixed_ot_pay || null} onChange={(n) => set({ fixed_ot_pay: n ?? 0 })} label="고정연장수당" placeholder="없음" /></Field>
      </div>}
      {head(4, "보험과 가족")}
      {ins("국민연금", "np_on", "np_base", "기준소득월액")}{ins("건강보험·장기요양", "hi_on", "hi_base", "보수월액")}
      <div className="grid grid-cols-2 gap-3"><label className="flex min-h-12 items-center justify-between gap-2 rounded-2xl border px-3.5 text-[15px] font-semibold">고용보험<Switch checked={t.ei_on} onCheckedChange={(v) => set({ ei_on: v })} /></label><label className="flex min-h-12 items-center justify-between gap-2 rounded-2xl border px-3.5 text-[15px] font-semibold">산재보험<Switch checked={t.wc_on} onCheckedChange={(v) => set({ wc_on: v })} /></label></div>
      <div className="grid grid-cols-3 gap-3">{num("부양가족(본인 포함)", "dependents", 1)}{num("8~20세 자녀", "children_8_20")}{num("6세 이하 자녀", "children_u6")}</div>
      <Field label="메모 (안 적어도 돼요)"><Input value={t.note ?? ""} maxLength={300} onChange={(e) => set({ note: e.target.value || null })} className="h-11 rounded-xl" /></Field>
    </PayDialog>
  );
}

function AccountForm({ p, onClose }: { p: PayPerson; onClose: () => void }) {
  const call = useCall<string>("save_pay_account"), [bank, setBank] = useState(p.bank?.bank ?? ""), [holder, setHolder] = useState(p.bank?.holder ?? p.name), [no, setNo] = useState("");
  const digits = no.replace(/\D/g, ""), bad = [!bank.trim() && "은행을 적어 주세요", !holder.trim() && "예금주를 적어 주세요", (digits.length < 8 || digits.length > 20) && "계좌번호를 다시 봐 주세요"].filter(Boolean) as string[];
  return (
    <PayDialog title={`${p.name} 받을 계좌`} hint="계좌번호는 암호로 저장하고, 볼 때마다 기록이 남아요." onClose={onClose} saving={call.isPending} blocked={bad} onSave={() => call.mutate({ p_employee: p.id, p_bank: bank, p_holder: holder, p_number: no }, { onSuccess: () => { toast.success("계좌를 저장했어요"); onClose(); } })}>
      <Field label="은행"><Input value={bank} maxLength={30} onChange={(e) => setBank(e.target.value)} placeholder="예: 농협" className="h-11 rounded-xl" /></Field>
      <Field label="예금주" hint={holder.trim() && holder.trim() !== p.name ? "직원 이름과 달라요. 월급은 본인 계좌로 줘야 해요." : undefined}><Input value={holder} maxLength={40} onChange={(e) => setHolder(e.target.value)} className="h-11 rounded-xl" /></Field>
      <Field label="계좌번호" hint={p.bank ? `지금은 ${p.bank.masked}` : undefined}><Input inputMode="numeric" autoComplete="off" value={no} onChange={(e) => setNo(e.target.value)} className="h-11 rounded-xl tabular-nums" /></Field>
    </PayDialog>
  );
}
