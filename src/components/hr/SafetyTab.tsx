import { confirmAction } from "@/components/ui/confirmAction";
import { useState } from "react";
import { toast } from "sonner";
import { Check, ChevronRight, Plus, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Segmented } from "@/components/page/PageParts";
import { MoreMenu } from "@/components/page/MoreMenu";
import { ReasonDialog } from "@/components/flow/ReasonDialog";
import { SignaturePad } from "@/components/forms/SignaturePad";
import { useCompanies } from "@/components/print/CompanyPicker";
import { Card, Chip, DocDialog, Field, Note, Pick, RowButton, Src } from "@/components/docs/DocParts";
import { useDocCall, useSafetyHome, useSafetySession } from "@/components/docs/docsData";
import { useOpenParam } from "@/hooks/useOpenParam";
import { isHint } from "@/lib/callRpc";
import { LESSON_KINDS, halfOf, hasResident, minutesText, safetyHtml, safetyLines, ymd, type SafetyHome, type SafetyPerson, type SafetySession, type SafetyTarget } from "@/lib/documents";
import { todayKst } from "@/lib/kstDate";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import { cn } from "@/lib/utils";

const TONE = { 있음: "green", 모자람: "amber", 없음: "red" } as const;

/** 인사관리 › 안전교육: 누가 얼마나 받았는지와 교육 적기 · 돌아가며 서명 */
export function SafetyTab() {
  const [year, setYear] = useState<number | null>(null), [open, setOpen] = useState<string | null>(null), [form, setForm] = useState<{ kind: string } | null>(null), [goal, setGoal] = useState<SafetyTarget | null>(null), [person, setPerson] = useState<SafetyPerson | null>(null);
  const { data, error } = useSafetyHome(year);
  const [half, setHalf] = useState<1 | 2>(halfOf(todayKst()));
  useOpenParam("new", !!data?.can, (v) => setForm({ kind: (LESSON_KINDS as readonly string[]).includes(v) ? v : "정기 안전교육" }));
  if (error) return <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card>;
  if (!data) return <Skeleton className="h-64 rounded-3xl" />;
  const thisYear = Number(data.today.slice(0, 4)), waiting = data.rows.filter((r) => !r.closed_at && r.signed < r.people);
  const people = data.people.map((p) => ({ p, lines: safetyLines(p, data.targets, half) }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {data.can && <Button className="h-11 gap-1.5 rounded-xl max-sm:w-full" onClick={() => setForm({ kind: "정기 안전교육" })}><Plus className="h-4 w-4" />교육 적기</Button>}
        <Segmented label="해" value={String(data.year)} onChange={(v) => setYear(Number(v))} options={[thisYear - 1, thisYear].map((y) => ({ value: String(y), label: `${y}년` }))} />
        <Segmented label="반년" value={String(half)} onChange={(v) => setHalf(v === "1" ? 1 : 2)} options={[{ value: "1", label: "상반기" }, { value: "2", label: "하반기" }]} />
      </div>
      {waiting.length > 0 && <Note tone="warn">서명을 덜 받은 교육이 {waiting.length}개 있어요. 아래에서 눌러 마저 받아 주세요.</Note>}
      <Card className="px-2 pb-2 sm:px-2"><h2 className="px-3 pb-1 text-[15px] font-bold">교육 기록 {data.rows.length}개</h2>
        {data.rows.length ? <ul>{data.rows.map((r) => <li key={r.id}><RowButton title={r.topic} sub={`${ymd(r.held_on)} · ${r.kind} · ${minutesText(r.minutes)}${r.branch ? ` · ${r.branch}` : ""}`} onClick={() => setOpen(r.id)} right={<><Chip tone={r.signed < r.people ? "amber" : "green"}>서명 {r.signed}/{r.people}</Chip><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></>} /></li>)}</ul> : <p className="px-3 py-6 text-center text-sm text-muted-foreground">이 해에 적은 교육이 없어요.</p>}</Card>
      <Card className="px-2 pb-2 sm:px-2"><h2 className="px-3 text-[15px] font-bold">사람마다</h2><p className="px-3 pb-1 text-[13px] text-muted-foreground [word-break:keep-all]">서명까지 받은 것만 세요. 정기 안전교육은 {half === 1 ? "상반기" : "하반기"}, 나머지는 한 해로 봐요.</p>
        <ul>{people.map(({ p, lines }) => { const bad = lines.filter((l) => l.state !== "있음"); return <li key={p.id}><RowButton title={p.name} sub={bad.length ? bad.map((l) => `${l.target.kind} ${l.state}`).join(" · ") : "기록이 다 있어요"} onClick={() => setPerson(p)} right={<Chip tone={bad.length ? "amber" : "green"}>{lines.length - bad.length}/{lines.length}</Chip>} /></li>; })}</ul></Card>
      <Card><h2 className="text-[15px] font-bold">받아야 하는 시간</h2>
        <ul className="mt-1 divide-y">{data.targets.map((t) => <li key={t.key} className={cn("flex items-center gap-3 py-2.5", !t.is_active && "opacity-60")}><span className="min-w-0 flex-1 text-sm [word-break:keep-all]"><b>{t.title}</b> {t.minutes ? `${t.per === "half" ? "반년에" : "한 해에"} ${minutesText(t.minutes)}` : "한 해에 한 번"}{!t.is_active && " · 안 씀"}<span className="block text-xs text-muted-foreground">{t.confirmed_by ? `${t.confirmed_by} · ${ymd(t.confirmed_on)} 확인` : [t.basis, t.checked].filter(Boolean).join(" · ")} <Src url={t.source_url} /></span></span>{data.admin && <Button variant="outline" className="h-10 shrink-0 rounded-xl" onClick={() => setGoal(t)}>고치기</Button>}</li>)}</ul></Card>
      {form && <LessonDialog home={data} kind={form.kind} onClose={() => setForm(null)} onSaved={(id) => { setForm(null); setOpen(id); }} />}
      {open && <Session id={open} home={data} onClose={() => setOpen(null)} />}
      {goal && <GoalDialog t={goal} onClose={() => setGoal(null)} />}
      {person && <DocDialog title={`${person.name} 교육`} onClose={() => setPerson(null)} saveLabel="닫기"><ul className="divide-y rounded-2xl border px-3.5">{safetyLines(person, data.targets, half).map((l) => <li key={l.target.key} className="flex items-center gap-3 py-3 text-sm"><span className="min-w-0 flex-1"><b>{l.target.title}</b><span className="block text-muted-foreground">받은 시간 {l.done ? minutesText(l.done) : "없음"}{l.target.minutes ? ` / ${minutesText(l.target.minutes)}` : ""}</span></span><Chip tone={TONE[l.state]}>{l.state}</Chip></li>)}</ul>
        {person.done.length > 0 && <ul className="space-y-1 text-sm">{person.done.map((x, i) => <li key={i}>{ymd(x.held_on)} · {x.kind} · {minutesText(x.minutes)}</li>)}</ul>}<p className="text-xs text-muted-foreground">「있음」은 우리 기록이 있다는 뜻이에요.</p></DocDialog>}
    </div>
  );
}

function LessonDialog({ home, kind: first, edit, onClose, onSaved }: { home: SafetyHome; kind: string; edit?: SafetySession; onClose: () => void; onSaved: (id: string) => void }) {
  const [id] = useState(() => edit?.id ?? crypto.randomUUID()), save = useDocCall("save_safety_session", { quiet: true });
  const [f, setF] = useState({ kind: edit?.kind ?? first, held_on: edit?.held_on ?? home.today, minutes: edit?.minutes ?? 60, branch: edit?.branch ?? "", topic: edit?.topic ?? "", points: edit?.points ?? "", teacher: edit?.teacher ?? "" });
  const [people, setPeople] = useState<string[]>(edit?.people.map((p) => p.id) ?? []);
  const set = (p: Partial<typeof f>) => setF((o) => ({ ...o, ...p })), shown = home.people.filter((p) => !f.branch || p.branch === f.branch || people.includes(p.id));
  const problems = [...(f.held_on && f.held_on <= home.today ? [] : ["교육한 날을 오늘까지로 골라 주세요"]), ...(f.topic.trim().length < 2 ? ["무엇을 가르쳤는지 적어 주세요"] : []), ...(f.minutes >= 5 && f.minutes <= 960 ? [] : ["몇 분 했는지 적어 주세요"]), ...(people.length ? [] : ["교육받은 사람을 골라 주세요"]), ...(hasResident(f.topic, f.points, f.teacher) ? ["주민등록번호는 적지 마세요"] : [])];
  const submit = (clear = false) => save.mutate({ p: { ...f, id, rev: edit?.rev ?? null, people, clear_signs: clear } }, {
    onSuccess: () => { toast.success(edit ? "고쳤어요" : "적었어요. 이제 서명을 받아 주세요"); onSaved(id); },
    onError: async (e) => { if (isHint(e, "safety_signed")) { if (await confirmAction("이미 서명한 사람이 있어요. 고치면 서명이 지워져 다시 받아야 해요. 고칠까요?", "discard")) submit(true); } else toast.error("저장하지 못했어요", { description: (e as Error).message }); },
  });
  return (
    <DocDialog title={edit ? "교육 고치기" : "교육 적기"} onClose={onClose} saving={save.isPending} blocked={problems} onSave={() => submit()}>
      <div><p className="mb-1 text-sm font-medium">어떤 교육이에요?</p><div className="flex flex-wrap gap-1.5">{LESSON_KINDS.map((k) => <Pick key={k} on={f.kind === k} onClick={() => set({ kind: k })}>{k}</Pick>)}</div></div>
      <Field label="무엇을 가르쳤어요?"><Input className="h-11 rounded-xl" maxLength={100} value={f.topic} placeholder="예: 리프트 아래에서 일할 때 조심할 점" onChange={(e) => set({ topic: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="교육한 날"><Input type="date" className="h-11 rounded-xl" max={home.today} value={f.held_on} onChange={(e) => set({ held_on: e.target.value })} /></Field><Field label="몇 분 했어요?" hint={f.minutes ? minutesText(f.minutes) : undefined}><Input inputMode="numeric" className="h-11 rounded-xl text-right" value={f.minutes || ""} onChange={(e) => set({ minutes: Number(e.target.value.replace(/\D/g, "").slice(0, 3)) })} /></Field></div>
      <div className="flex flex-wrap gap-1.5">{[10, 30, 60, 120, 180].map((m) => <Pick key={m} on={f.minutes === m} onClick={() => set({ minutes: m })}>{minutesText(m)}</Pick>)}</div>
      <Field label="가르친 사람"><Input className="h-11 rounded-xl" maxLength={60} value={f.teacher} onChange={(e) => set({ teacher: e.target.value })} /></Field>
      <Field label="기억할 내용 (직원이 서명할 때 보여요)"><Textarea rows={3} maxLength={1000} value={f.points} onChange={(e) => set({ points: e.target.value })} /></Field>
      <div className="space-y-2"><p className="text-sm font-medium">누가 받았어요? <span className="text-muted-foreground">{people.length}명</span></p>
        <div className="flex flex-wrap gap-1.5">{["", "장흥", "강진"].map((b) => <Pick key={b} on={f.branch === b} onClick={() => set({ branch: b })}>{b || "두 지점"}</Pick>)}<Button variant="ghost" className="h-11" onClick={() => setPeople(shown.every((p) => people.includes(p.id)) ? [] : shown.map((p) => p.id))}>{shown.every((p) => people.includes(p.id)) ? "모두 빼기" : "모두 고르기"}</Button></div>
        <div className="flex flex-wrap gap-1.5">{shown.map((p) => <Pick key={p.id} on={people.includes(p.id)} onClick={() => setPeople(people.includes(p.id) ? people.filter((x) => x !== p.id) : [...people, p.id])}>{p.name}</Pick>)}</div></div>
    </DocDialog>
  );
}

function Session({ id, home, onClose }: { id: string; home: SafetyHome; onClose: () => void }) {
  const { data: s, error } = useSafetySession(id), { data: companies = [] } = useCompanies(true);
  const sign = useDocCall("sign_safety"), close = useDocCall("close_safety_session"), del = useDocCall("delete_safety_session", { ok: "지웠어요" });
  const [who, setWho] = useState<string | null>(null), [ink, setInk] = useState<string | null>(null), [edit, setEdit] = useState(false), [asking, setAsking] = useState(false);
  if (error) return <DocDialog title="교육" onClose={onClose}><p className="text-sm text-destructive">{(error as Error).message}</p></DocDialog>;
  if (!s) return <DocDialog title="교육" onClose={onClose}><Skeleton className="h-56 rounded-2xl" /></DocDialog>;
  if (edit) return <LessonDialog home={home} kind={s.kind} edit={s} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />;
  const p = s.people.find((x) => x.id === who), left = s.people.filter((x) => !x.signed_at);
  if (p) return (
    <DocDialog title={`${p.name} 님 서명`} onClose={() => { setWho(null); setInk(null); }} saving={sign.isPending} blocked={ink ? [] : ["서명해 주세요"]} saveLabel="서명 끝내기"
      onSave={() => sign.mutate({ p_session: id, p_employee: p.id, p_signature: ink }, { onSuccess: () => { setInk(null); const next = left.find((x) => x.id !== p.id); setWho(next?.id ?? null); toast.success(next ? `다음은 ${next.name} 님이에요` : "모두 서명했어요"); } })}>
      <Lesson s={s} /><p className="text-[17px] font-bold [word-break:keep-all]">{p.name} 님이 이 교육을 받았으면 서명해 주세요</p><SignaturePad key={p.id} onChange={setInk} disabled={sign.isPending} />
      <Button variant="ghost" className="h-11" onClick={() => { const i = left.findIndex((x) => x.id === p.id), n = left[(i + 1) % left.length]; setInk(null); setWho(n && n.id !== p.id ? n.id : null); }}>이 사람은 나중에</Button>
    </DocDialog>
  );
  return (
    <DocDialog title="교육 기록" onClose={onClose} saveLabel="닫기">
      <Lesson s={s} />
      {home.can && !s.closed_at && left.length > 0 && <Button className="h-[52px] w-full rounded-2xl text-base font-bold" onClick={() => setWho(left[0].id)}>휴대폰 돌려 가며 서명받기 ({left.length}명)</Button>}
      {home.can && !s.closed_at && left.length === 0 && <Button className="h-[52px] w-full rounded-2xl text-base font-bold" disabled={close.isPending} onClick={() => close.mutate({ p_id: id, p_reopen: false }, { onSuccess: () => toast.success("교육을 마쳤어요") })}>교육 마치기</Button>}
      {s.closed_at && <Note tone="good">마친 교육이에요. 내용이 잠겨 있어요.</Note>}
      <ul className="divide-y rounded-2xl border px-3.5">{s.people.map((x) => <li key={x.id} className="flex min-h-14 items-center gap-3 py-1.5 text-sm"><b className="min-w-0 flex-1">{x.name}</b>{x.signed_at ? <>{x.signature && <img src={x.signature} alt={`${x.name} 서명`} className="h-10 max-w-[6rem] rounded bg-white object-contain" />}<Check className="h-4 w-4 text-emerald-600" aria-label="서명함" /></> : home.can && !s.closed_at ? <Button variant="outline" className="h-10 rounded-xl" onClick={() => setWho(x.id)}>서명</Button> : <Chip tone="amber">서명 전</Chip>}</li>)}</ul>
      {!s.closed_at && left.length > 0 && <p className="text-xs text-muted-foreground [word-break:keep-all]">본인 휴대폰의 「내 서류」에서도 서명할 수 있어요.</p>}
      <div className="flex gap-2"><Button variant="outline" className="h-11 flex-1 gap-1.5 rounded-xl" onClick={() => printHtmlDocument(safetyHtml(s, (companies.find((c) => c.is_default) ?? companies[0])?.company_name ?? ""))}><Printer className="h-4 w-4" />인쇄</Button>
        {home.can && <MoreMenu className="w-11" actions={[!s.closed_at && { label: "고치기 · 사람 더하기", onSelect: () => setEdit(true) }, !!s.closed_at && { label: "다시 열기", onSelect: () => close.mutate({ p_id: id, p_reopen: true }) }, { label: "지우기", onSelect: () => setAsking(true) }]} />}</div>
      {asking && <ReasonDialog title="이 교육 기록을 지울까요?" hint="서명도 같이 지워지고 되살릴 수 없어요." label="까닭" button="지우기" busy={del.isPending} onClose={() => setAsking(false)} onSubmit={(r) => del.mutate({ p_id: id, p_reason: r }, { onSuccess: onClose })} />}
    </DocDialog>
  );
}
export const Lesson = ({ s }: { s: Pick<SafetySession, "kind" | "topic" | "held_on" | "minutes" | "teacher" | "points"> }) => (
  <div className="rounded-2xl bg-foreground/[0.04] px-4 py-3 text-sm [word-break:keep-all]"><p className="text-base font-bold">{s.topic}</p><p className="text-muted-foreground">{ymd(s.held_on)} · {s.kind} · {minutesText(s.minutes)}{s.teacher && ` · ${s.teacher}`}</p>{s.points && <p className="mt-2 whitespace-pre-wrap">{s.points}</p>}</div>
);

function GoalDialog({ t, onClose }: { t: SafetyTarget; onClose: () => void }) {
  const save = useDocCall("set_safety_target", { ok: "고쳤어요" });
  const [min, setMin] = useState(t.minutes ? String(t.minutes / 60) : ""), [on, setOn] = useState(t.is_active), [by, setBy] = useState(t.confirmed_by ?? ""), [day, setDay] = useState(t.confirmed_on ?? todayKst());
  const m = min ? Math.round(Number(min) * 60) : null, problems = m !== null && !(m >= 5 && m <= 6000) ? ["시간을 다시 적어 주세요"] : [];
  return (
    <DocDialog title={t.title} onClose={onClose} saving={save.isPending} blocked={problems} onSave={() => save.mutate({ p_key: t.key, p_minutes: m, p_active: on, p_by: by.trim() || null, p_on: by.trim() ? day : null }, { onSuccess: onClose })}>
      <label className="flex min-h-12 items-center justify-between rounded-2xl border px-3.5 text-sm font-medium">우리 회사에 해당해요<Switch checked={on} onCheckedChange={setOn} /></label>
      <Field label={t.per === "half" ? "반년에 몇 시간" : "한 해에 몇 시간"} hint="비워 두면 한 번만 받으면 돼요"><Input inputMode="decimal" className="h-11 rounded-xl text-right" value={min} onChange={(e) => setMin(e.target.value.replace(/[^\d.]/g, "").slice(0, 5))} /></Field>
      <Field label="누가 확인해 줬어요?" hint="노무사나 안전보건공단에 물어본 뒤 적어 주세요. 비워 두면 「확인 전」으로 남아요"><Input className="h-11 rounded-xl" maxLength={60} value={by} onChange={(e) => setBy(e.target.value)} /></Field>
      {by.trim() && <Field label="확인한 날"><Input type="date" className="h-11 rounded-xl" max={todayKst()} value={day} onChange={(e) => setDay(e.target.value)} /></Field>}
    </DocDialog>
  );
}
