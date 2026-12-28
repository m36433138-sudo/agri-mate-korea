/** 요율·설정: 회사마다 월급날, 요율(출처와 확인한 날), 항목. 처음 값은 출처가 확인된 것만 들어 있다 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight, ExternalLink, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { todayKst } from "@/lib/kstDate";
import { fromText, monthLabel, shiftMonth, won, type OtBasis, type PaySettings } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { Card, Chip, Field, Go, Note, PayDialog, selectClass, WonInput } from "./PayParts";
import { useCall, usePaySetup, type PayItem, type PayRate, type PaySetup } from "./payrollData";

/** 0.03595 → "3.595%" (소수 오차 없이) */
export const pct = (n: number | null) => (n == null ? "" : `${Number((n * 100).toFixed(5))}%`);
const KIND: { kind: string; name: string; how: "rate" | "co" | "amount"; hint: string }[] = [
  { kind: "최저시급", name: "최저임금 (1시간)", how: "amount", hint: "해마다 1월 1일에 바뀌어요. 8월 초에 다음 해 금액이 정해져요." },
  { kind: "국민연금", name: "국민연금", how: "rate", hint: "기준소득월액의 하한·상한은 해마다 7월에 바뀌어요." },
  { kind: "건강보험", name: "건강보험", how: "rate", hint: "해마다 1월에 바뀌어요. 하한·상한은 회사 몫까지 더한 한 달 보험료예요." },
  { kind: "장기요양", name: "장기요양보험", how: "rate", hint: "건강보험료에 곱하는 비율이에요. 해마다 1월에 바뀌어요." },
  { kind: "고용_실업", name: "고용보험 (실업급여)", how: "rate", hint: "직원과 회사가 같은 비율로 내요." },
  { kind: "고용_안정", name: "고용보험 (회사만 내는 몫)", how: "co", hint: "직원 150명 미만 회사의 비율이에요." },
  { kind: "산재", name: "산재보험", how: "co", hint: "사업장마다 달라요. 근로복지공단이 보낸 「보험료율 결정통지서」를 보고 넣어 주세요. 직원 월급에서는 떼지 않아요." },
  { kind: "비과세_식대", name: "식대 비과세 한도", how: "amount", hint: "한 달 한도예요." }, { kind: "비과세_자가운전", name: "자가운전보조금 비과세 한도", how: "amount", hint: "한 달 한도예요." }, { kind: "비과세_보육", name: "보육수당 비과세 한도", how: "amount", hint: "6세 이하 자녀 한 명마다 한 달 한도예요." },
];
const valueText = (r: PayRate, how: string) => (how === "amount" ? won(r.amount) : how === "co" ? `회사 ${pct(r.co_rate)}` : r.emp_rate === r.co_rate ? `직원·회사 각각 ${pct(r.emp_rate)}` : `직원 ${pct(r.emp_rate)} · 회사 ${pct(r.co_rate)}`);
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "출처"; } };

export function RatesSettings({ company }: { company: string }) {
  const { data: s, error } = usePaySetup(), [params] = useSearchParams();
  const [co, setCo] = useState<string | null>(null), [rate, setRate] = useState<{ kind: string; r: PayRate | null; company: string | null } | null>(null), [item, setItem] = useState<PayItem | null>(null), save = useCall("save_payroll_rate");
  if (error) return <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card>;
  if (!s) return <Skeleton className="h-96 rounded-3xl" />;
  const can = s.level !== "view", cur = s.companies.find((c) => c.id === co), first = params.get("company") ?? company;
  const firms = [...s.companies].sort((a, b) => Number(!!b.settings) - Number(!!a.settings) || Number(b.id === first) - Number(a.id === first));
  const settle = (r: PayRate, status: "확정" | "안 바뀜") => save.mutate({ p: { ...r, status, checked_on: s.today } }, { onSuccess: () => toast.success(status === "확정" ? "새 요율을 확정했어요" : "앞 요율을 그대로 써요") });
  const group = (kind: string, companyId: string | null) => s.rates.filter((r) => r.kind === kind && (companyId == null || r.company_id === companyId)).sort((a, b) => b.starts_on.localeCompare(a.starts_on));
  const nowOf = (list: PayRate[]) => list.find((r) => r.status === "확정" && r.starts_on <= s.today) ?? null;
  const rows = KIND.flatMap((k) => (k.kind === "산재" ? firms.filter((c) => c.settings).map((c) => ({ ...k, name: `${k.name} · ${c.name}`, co: c.id as string | null })) : [{ ...k, co: null as string | null }]));
  return (
    <div className="space-y-4">
      <Card className="px-2 pb-2 sm:px-2"><h2 className="px-3 text-[17px] font-bold">회사마다 월급날</h2>
        <ul className="mt-1">{firms.map((c) => (
          <li key={c.id}><button type="button" onClick={() => setCo(c.id)} className="flex min-h-16 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-foreground/[0.04]">
            <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">{c.name}{!c.settings && <Chip>급여 안 씀</Chip>}</span>
              {c.settings && <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground [word-break:keep-all]">{c.settings.pay_month_offset ? "다음 달" : "그 달"} {c.settings.pay_day === 31 ? "말일" : `${c.settings.pay_day}일`}에 줘요 · {monthLabel(c.settings.first_month)}부터 · 수당은 {c.settings.ot_basis === "법" ? "법 기준" : c.settings.ot_basis === "큰 쪽" ? "사람마다 큰 쪽" : "지금 방식"}</span>}</span>
            <span className="shrink-0 text-sm font-semibold text-primary">{!can ? "보기" : c.settings ? "바꾸기" : "시작하기"}</span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></button></li>))}</ul>
      </Card>

      <Card><h2 className="text-[17px] font-bold">요율과 한도</h2><p className="mt-1 text-sm leading-relaxed text-muted-foreground [word-break:keep-all]">날짜마다 따로 두어서, 새 값을 넣어도 앞 달 급여는 바뀌지 않아요. 넣기 전에 세무사에게 한 번 확인해 주세요.</p>
        <ul className="mt-3 divide-y rounded-2xl border">{rows.map((k) => {
          const list = group(k.kind, k.co), now = nowOf(list), wait = list.filter((r) => r.status === "예정" && !list.some((x) => x.status !== "예정" && x.starts_on >= r.starts_on)), next = list.filter((r) => r.status === "확정" && r.starts_on > s.today), stale = now?.valid_to && now.valid_to < s.today;
          return (
            <li key={k.name} className="px-3.5 py-3">
              <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><p className="text-[15px] font-semibold [word-break:keep-all]">{k.name}</p>
                {now ? <p className="mt-0.5 text-[15px] tabular-nums">{valueText(now, k.how)} <span className="whitespace-nowrap text-[13px] text-muted-foreground">{fromText(now.starts_on)}</span>{stale && <> <Chip tone="red">새 값 필요</Chip></>}</p> : <p className="mt-0.5 text-sm font-semibold text-amber-700 dark:text-amber-300">비어 있어요</p>}
                {now && (now.base_min != null || now.fee_max != null) && <p className="text-[13px] text-muted-foreground">{now.base_min != null ? `기준소득월액 ${won(now.base_min)} ~ ${won(now.base_max)}` : `한 달 보험료 ${won(now.fee_min)} ~ ${won(now.fee_max)} (회사 몫까지)`}</p>}</div>
                {can && <Button variant="outline" className="h-10 shrink-0 rounded-xl" onClick={() => setRate({ kind: k.kind, r: null, company: k.co })}>{now ? "새 값" : "넣기"}</Button>}</div>
              {next.map((r) => <p key={r.id} className="mt-1.5 text-[13px]"><Chip tone="blue">{fromText(r.starts_on)}</Chip> <span className="tabular-nums">{valueText(r, k.how)}</span>{r.note && <span className="block text-muted-foreground">{r.note}</span>}</p>)}
              {wait.map((r) => <div key={r.id} className="mt-2 rounded-xl bg-amber-500/10 px-3 py-2.5 text-sm"><p className="font-semibold">{fromText(r.starts_on)} {valueText(r, k.how)}로 바뀔 예정</p>{r.note && <p className="mt-0.5 text-[13px] text-muted-foreground [word-break:keep-all]">{r.note}</p>}
                {can && <div className="mt-2 flex flex-wrap gap-2"><Button className="h-10 rounded-xl" disabled={save.isPending} onClick={() => settle(r, "확정")}>확정됐어요</Button><Button variant="outline" className="h-10 rounded-xl" disabled={save.isPending} onClick={() => settle(r, "안 바뀜")}>안 바뀌었어요</Button><Button variant="ghost" className="h-10 rounded-xl" onClick={() => setRate({ kind: k.kind, r, company: k.co })}>다른 값으로 바뀌었어요</Button></div>}</div>)}
              <details className="mt-1"><summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 text-[13px] text-muted-foreground">출처와 지난 값 <ChevronDown className="h-3.5 w-3.5" /></summary><p className="text-[13px] leading-relaxed text-muted-foreground [word-break:keep-all]">{k.hint}</p>
                <ul className="mt-1.5 space-y-1.5">{list.map((r) => <li key={r.id} className="flex items-start gap-2 text-[13px]"><span className="min-w-0 flex-1"><span className="tabular-nums">{fromText(r.starts_on)} {valueText(r, k.how)}</span>{r.status !== "확정" && ` (${r.status})`}<span className="block text-muted-foreground">{r.checked_on && `${r.checked_on} 확인`}{r.source_url && <> · <a href={r.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2">{host(r.source_url)}<ExternalLink className="h-3 w-3" /></a></>}{r.note && ` · ${r.note}`}</span></span>
                  {can && <button type="button" aria-label={`${r.starts_on} 값 고치기`} onClick={() => setRate({ kind: k.kind, r, company: r.company_id })} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06]"><Pencil className="h-3.5 w-3.5" /></button>}</li>)}</ul></details>
            </li>
          );
        })}</ul>
        <Note className="mt-3">소득세는 전산이 셈하지 않아요. 세무사가 준 금액을 급여대장에서 넣고, 지방소득세는 그 10%로 저절로 들어가요.</Note>
      </Card>

      <Card><h2 className="text-[17px] font-bold">주는 돈의 종류</h2><p className="mt-1 text-sm leading-relaxed text-muted-foreground [word-break:keep-all]">통상임금에 넣는 돈은 연장수당 계산의 바탕이 돼요. 노란 표시는 노무사에게 물어볼 것이에요.</p>
        <ul className="mt-3 divide-y rounded-2xl border">{s.items.filter((i) => i.how !== "자동").map((i) => (
          <li key={i.code}><button type="button" onClick={() => setItem(i)} className="flex min-h-14 w-full items-center gap-2 px-3.5 py-2.5 text-left hover:bg-foreground/[0.04]"><span className="min-w-0 flex-1"><span className={cn("flex flex-wrap items-center gap-1.5 text-[15px] font-semibold", !i.active && "text-muted-foreground line-through")}>{i.name}{i.unchecked && i.active && <Chip tone="amber">노무사 확인 전</Chip>}</span>
            <span className="mt-0.5 block text-[13px] text-muted-foreground">{i.how === "매달" ? "매달" : "있을 때만"}{i.side === "지급" && ` · 통상임금에 ${i.ordinary ? "넣음" : "안 넣음"}`}{i.tax_free && " · 비과세"}</span></span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></button></li>))}</ul></Card>
      <Note>출퇴근 시각, 토요일, 17:30~18:00 같은 근무 규칙은 <Go to="/payroll?tab=work">근태 확정</Go> 화면의 ⋯ 「근무 규칙」에 있어요.</Note>
      {cur && <CompanyForm s={s} c={cur} can={can} onClose={() => setCo(null)} />}
      {rate && <RateForm k={KIND.find((k) => k.kind === rate.kind)!} r={rate.r} company={rate.company} last={nowOf(group(rate.kind, rate.company))} onClose={() => setRate(null)} />}
      {item && <ItemForm i={item} can={can} onClose={() => setItem(null)} />}
    </div>
  );
}

function CompanyForm({ s, c, can, onClose }: { s: PaySetup; c: PaySetup["companies"][number]; can: boolean; onClose: () => void }) {
  const call = useCall("save_payroll_settings"), months = Array.from({ length: 8 }, (_, i) => shiftMonth(todayKst().slice(0, 7), i - 3));
  const [f, setF] = useState<PaySettings>(c.settings ? { ...c.settings } : { first_month: "", pay_day: 0, pay_month_offset: 1, holiday_shift: "앞", withholding_cycle: "매월", filer: "세무사", ot_basis: "큰 쪽", account_note: null });
  const set = (x: Partial<PaySettings>) => setF({ ...f, ...x }), bad = [!f.first_month && "시작하는 달을 골라 주세요", !f.pay_day && "월급날을 골라 주세요"].filter(Boolean) as string[];
  const pick = <K extends keyof PaySettings>(k: K, opts: [PaySettings[K], string][]) => <div className="grid gap-1 rounded-xl bg-foreground/[0.06] p-1" style={{ gridTemplateColumns: `repeat(${opts.length}, minmax(0, 1fr))` }}>{opts.map(([v, t]) => <button key={t} type="button" disabled={!can} aria-pressed={f[k] === v} onClick={() => set({ [k]: v } as Partial<PaySettings>)} className={cn("min-h-11 rounded-lg px-1.5 text-sm [word-break:keep-all]", f[k] === v ? "bg-card font-semibold shadow-sm" : "text-muted-foreground")}>{t}</button>)}</div>;
  const box = (label: string, body: React.ReactNode, hint?: string) => <div className="text-sm font-medium"><p className="mb-1">{label}</p>{body}{hint && <p className="mt-1 text-xs font-normal leading-relaxed text-muted-foreground [word-break:keep-all]">{hint}</p>}</div>;
  const people = s.people.filter((p) => p.active && !p.skip && p.company_id === c.id).length;
  return (
    <PayDialog title={`${c.name} 급여 설정`} onClose={onClose} saving={call.isPending} blocked={can ? bad : []} onSave={can ? () => call.mutate({ p: { ...f, company_id: c.id } }, { onSuccess: () => { toast.success("저장했어요"); onClose(); } }) : undefined} hint={people ? `지금 이 사업자 소속은 ${people}명이에요.` : "직원 조건에서 소속 사업자를 고르면 여기 급여대장에 들어와요."}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="전산으로 시작하는 달"><select value={f.first_month} disabled={!can} onChange={(e) => set({ first_month: e.target.value })} className={selectClass}><option value="">골라 주세요</option>{[...new Set([...(f.first_month ? [f.first_month] : []), ...months])].sort().map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></Field>
        <Field label="월급날"><select value={f.pay_day} disabled={!can} onChange={(e) => set({ pay_day: Number(e.target.value) })} className={selectClass}><option value={0}>골라 주세요</option>{Array.from({ length: 30 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}일</option>)}<option value={31}>말일</option></select></Field>
      </div>
      {box("언제 일한 것을 주나요", pick("pay_month_offset", [[1, "일한 다음 달에"], [0, "일한 그 달에"]]))}
      {box("월급날이 쉬는 날이면", pick("holiday_shift", [["앞", "앞 영업일에"], ["뒤", "다음 영업일에"]]))}
      {box("연장·휴일 수당", pick("ot_basis", [["큰 쪽", "큰 쪽"], ["법", "법 기준"], ["지금 방식", "지금 방식"]] as [OtBasis, string][]), "두 가지를 늘 나란히 보여 줘요. 「큰 쪽」은 사람마다 많은 금액으로 줘서 아무도 덜 받지 않고, 법보다 적어지지도 않아요. 달마다 바꿀 수도 있어요.")}
      {f.ot_basis === "지금 방식" && <Note tone="warn">지금 방식이 법 기준보다 적은 사람에게는 차액을 더 줘야 할 수 있어요. 노무사에게 꼭 확인해 주세요.</Note>}
      {box("원천세(소득세) 신고", pick("withholding_cycle", [["매월", "달마다"], ["반기", "반년에 한 번"]]), "직원 20명 이하이고 세무서에 신청해서 승인받은 회사만 반년에 한 번이에요. 세무사에게 물어봐 주세요.")}
      {box("신고는 누가 하나요", pick("filer", [["세무사", "세무사"], ["직접", "우리가 직접"]]))}
      <Field label="월급을 보내는 통장 메모" hint="이체할 때 보여 줘요. 계좌번호는 적지 마세요."><Input value={f.account_note ?? ""} maxLength={200} disabled={!can} onChange={(e) => set({ account_note: e.target.value || null })} className="h-11 rounded-xl" /></Field>
      <Note>시작한 달부터는 연장수당 확인·서명이 임금명세서로 바뀌어요. 그 앞 달까지는 초과근무 화면의 서명을 그대로 쓰면 돼요.</Note>
    </PayDialog>
  );
}

function RateForm({ k, r, company, last, onClose }: { k: (typeof KIND)[number]; r: PayRate | null; company: string | null; last: PayRate | null; onClose: () => void }) {
  const call = useCall("save_payroll_rate"), str = (n: number | null | undefined) => (n == null ? "" : String(Number((n * 100).toFixed(5))));
  const [from, setFrom] = useState(r?.starts_on ?? ""), [emp, setEmp] = useState(str(r?.emp_rate)), [co, setCo] = useState(str(r?.co_rate)), [amt, setAmt] = useState<number | null>(r?.amount ?? null), [src, setSrc] = useState(r?.source_url ?? ""), [note, setNote] = useState(r?.note ?? ""), [until, setUntil] = useState(r?.valid_to ?? "");
  const [lo, setLo] = useState<number | null>(r ? r.base_min ?? r.fee_min : null), [hi, setHi] = useState<number | null>(r ? r.base_max ?? r.fee_max : null), limits = k.kind === "국민연금" || k.kind === "건강보험";
  const dec = (v: string) => { const n = Number(v); return v.trim() && Number.isFinite(n) ? Number((n / 100).toFixed(7)) : null; }, e = dec(emp), c = dec(co);
  const odd = k.how !== "amount" && k.kind !== "장기요양" && [e, c].some((x) => x != null && x > 0.1);
  const bad = [!from && "언제부터인지 날짜를 넣어 주세요", k.how === "amount" ? !amt && "금액을 넣어 주세요" : (k.how === "rate" && e == null) || c == null ? "요율을 넣어 주세요" : false, odd && "요율이 10%를 넘어요. 숫자를 다시 봐 주세요"].filter(Boolean) as string[];
  const num = (v: string, on: (s: string) => void, label: string) => <div className="relative"><Input inputMode="decimal" aria-label={label} value={v} onChange={(x) => on(x.target.value.replace(/[^\d.]/g, ""))} className="h-11 rounded-xl pr-8 text-right tabular-nums" /><span className="absolute right-3 top-3 text-sm text-muted-foreground">%</span></div>;
  return (
    <PayDialog title={r ? `${k.name} 고치기` : `${k.name} 새 값`} hint={k.hint} onClose={onClose} saving={call.isPending} blocked={bad}
      onSave={() => call.mutate({ p: { id: r?.id ?? null, kind: k.kind, company_id: company, starts_on: from, emp_rate: k.how === "rate" ? e : null, co_rate: k.how === "amount" ? null : c, amount: k.how === "amount" ? amt : null, base_min: k.kind === "국민연금" ? lo : null, base_max: k.kind === "국민연금" ? hi : null, fee_min: k.kind === "건강보험" ? lo : null, fee_max: k.kind === "건강보험" ? hi : null, valid_to: until || null, status: "확정", source_url: src.trim() || null, checked_on: todayKst(), note: note.trim() || null } }, { onSuccess: () => { toast.success("저장했어요"); onClose(); } })}>
      {last && !r && <Note>지금 쓰는 값: {valueText(last, k.how)} ({fromText(last.starts_on)})</Note>}
      <Field label="언제부터" hint={r ? undefined : "이 날부터의 급여에만 써요. 앞 달은 그대로예요."}><Input type="date" value={from} onChange={(x) => setFrom(x.target.value)} className="h-11 rounded-xl" /></Field>
      {k.how === "amount" ? <Field label="금액"><WonInput value={amt} onChange={setAmt} label="금액" /></Field> : <div className="grid grid-cols-2 gap-3">{k.how === "rate" && <Field label="직원 몫">{num(emp, (v) => { setEmp(v); if (!co || co === emp) setCo(v); }, "직원 몫")}</Field>}<Field label="회사 몫">{num(co, setCo, "회사 몫")}</Field></div>}
      {limits && <div className="grid grid-cols-2 gap-3"><Field label={k.kind === "국민연금" ? "기준소득월액 하한" : "한 달 보험료 하한"}><WonInput value={lo} onChange={setLo} label="하한" placeholder="모름" /></Field><Field label={k.kind === "국민연금" ? "기준소득월액 상한" : "한 달 보험료 상한"}><WonInput value={hi} onChange={setHi} label="상한" placeholder="모름" /></Field></div>}
      {k.kind === "국민연금" && <Field label="언제까지 쓰는 값인지" hint="상한·하한은 다음 해 6월 30일까지예요. 지나면 새 값을 넣으라고 알려 줘요."><Input type="date" value={until} onChange={(x) => setUntil(x.target.value)} className="h-11 rounded-xl" /></Field>}
      <Field label="어디서 확인했나요" hint="공단·고용노동부 주소나 통지서 이름을 적어 두면 나중에 다시 볼 수 있어요."><Input value={src} maxLength={400} onChange={(x) => setSrc(x.target.value)} className="h-11 rounded-xl" /></Field>
      <Field label="메모"><Input value={note} maxLength={300} onChange={(x) => setNote(x.target.value)} className="h-11 rounded-xl" /></Field>
    </PayDialog>
  );
}

function ItemForm({ i, can, onClose }: { i: PayItem; can: boolean; onClose: () => void }) {
  const call = useCall("save_pay_item"), [f, setF] = useState(i), pay = i.side === "지급";
  const sw = (label: string, k: "ordinary" | "min_wage" | "unchecked" | "active", flip = false) => <label className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-1.5 text-[15px] font-medium [word-break:keep-all]">{label}<Switch checked={flip ? !f[k] : f[k]} disabled={!can} onCheckedChange={(v) => setF({ ...f, [k]: flip ? !v : v })} /></label>;
  return (
    <PayDialog title={i.name} hint={i.hint ?? undefined} onClose={onClose} saving={call.isPending} blocked={f.name.trim() ? [] : ["이름을 적어 주세요"]} onSave={can ? () => call.mutate({ p: { code: f.code, name: f.name, ordinary: f.ordinary, min_wage: f.min_wage, unchecked: f.unchecked, active: f.active } }, { onSuccess: () => { toast.success("저장했어요"); onClose(); } }) : undefined}>
      <Field label="명세서에 보일 이름"><Input value={f.name} maxLength={30} disabled={!can} onChange={(e) => setF({ ...f, name: e.target.value })} className="h-11 rounded-xl" /></Field>
      <div className="divide-y rounded-2xl border">{pay && sw("통상임금에 넣기 (연장수당 바탕)", "ordinary")}{pay && sw("최저임금 계산에 넣기", "min_wage")}{sw("노무사에게 확인했어요", "unchecked", true)}{sw("이 항목 쓰기", "active")}</div>
      <Note>바꾸면 아직 확정하지 않은 급여는 「다시 계산」을 눌러야 해요. 이미 확정한 급여는 그대로예요.</Note>
    </PayDialog>
  );
}
