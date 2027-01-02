import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, CheckCircle2, Printer, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ReasonDialog } from "@/components/flow/ReasonDialog";
import { SignaturePad } from "@/components/forms/SignaturePad";
import { useCompanies } from "@/components/print/CompanyPicker";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import { callRpc, isHint } from "@/lib/callRpc";
import { kstYmd, RELATIONS, bodyLines, hasResident, koTime, missingFields, mustCount, prefill, signedHtml, ymd, type DocTemplate, type SignedDoc, type TplField } from "@/lib/documents";
import { todayKst } from "@/lib/kstDate";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import { cn } from "@/lib/utils";
import { Chip, DocDialog, Field, FilePick, FileView, Note, Pick, Steps, selectClass } from "./DocParts";
import { dropFiles, invalidateDocs, putFiles, useDocCall, useSignedDoc, useTemplates } from "./docsData";

export type SignStart = { template: string; customer?: string | null; employee?: string | null; machine?: string | null; from?: SignedDoc };
const NAMES = ["적기", "읽기", "서명"];

/** 서명 문서 하나: 쓰는 중이면 이어서, 서명했으면 보기 */
export function SignedDocDialog({ id, onClose, onOpen, onRewrite }: { id: string; onClose: () => void; onOpen: (id: string) => void; onRewrite: (s: SignStart) => void }) {
  const { data: d, error } = useSignedDoc(id);
  const { data: tpls } = useTemplates();
  const [editing, setEditing] = useState(false);
  if (error) return <DocDialog title="서명 문서" onClose={onClose}><p className="py-8 text-center text-sm text-destructive">{(error as Error).message}</p></DocDialog>;
  if (!d) return <DocDialog title="서명 문서" onClose={onClose}><Skeleton className="h-64 rounded-2xl" /></DocDialog>;
  if (d.status !== "작성 중") return <Done d={d} onClose={onClose} onOpen={onOpen} onRewrite={onRewrite} />;
  const t = tpls?.find((x) => x.key === d.template_key);
  if (editing && t) return <FillDialog template={t} draft={d} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />;
  return <ReadSign key={d.rev} d={d} onClose={onClose} onEdit={d.level === "manage" ? () => setEditing(true) : undefined} />;
}

type Machine = { id: string; model_name: string | null; manufacturer: string | null; serial_number: string | null; customer_id: string | null; customers: { name: string } | null };

/** 첫 걸음: 누구와 · 어떤 내용. 저장하면 아직 서명 전 문서가 된다 */
export function FillDialog({ template: t, start, draft, onClose, onSaved }: { template: DocTemplate; start?: SignStart; draft?: SignedDoc; onClose: () => void; onSaved: (id: string) => void }) {
  const qc = useQueryClient(), from = draft ?? start?.from, today = todayKst();
  const [id] = useState(() => draft?.id ?? crypto.randomUUID());
  const [who, setWho] = useState<{ id: string | null; name: string }>({ id: from?.customer_id ?? null, name: t.who === "staff" ? "" : from?.party_name ?? "" });
  const [emp, setEmp] = useState(from?.employee_id ?? start?.employee ?? "");
  const [company, setCompany] = useState(from?.company_id ?? "");
  const [data, setData] = useState<Record<string, string>>(() => ({ ...prefill(t.fields, { today }), ...from?.data }));
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const { data: companies = [] } = useCompanies(true);
  useEffect(() => { if (!company && companies.length) setCompany((companies.find((c) => c.is_default) ?? companies[0]).id); }, [companies, company]);
  const { data: staff = [] } = useQuery({ queryKey: ["docs", "staff-pick"], enabled: t.who === "staff", queryFn: async () => { const { data: r, error } = await supabase.from("employees").select("id, name, is_active").order("name"); if (error) throw error; return (r ?? []) as { id: string; name: string; is_active: boolean }[]; } });
  const machineId = !draft && !from ? start?.machine : null;
  const { data: machine } = useQuery({ queryKey: ["docs", "machine", machineId], enabled: !!machineId, queryFn: async () => { const { data: r, error } = await supabase.from("machines").select("id, model_name, manufacturer, serial_number, customer_id, customers(name)").eq("id", machineId!).maybeSingle(); if (error) throw error; return r as unknown as Machine | null; } });
  const customerId = !from ? start?.customer : null;
  const { data: customer } = useQuery({ queryKey: ["docs", "customer", customerId], enabled: !!customerId, queryFn: async () => { const { data: r, error } = await supabase.from("customers").select("id, name").eq("id", customerId!).maybeSingle(); if (error) throw error; return r; } });
  useEffect(() => { if (customer) setWho((w) => (w.name ? w : { id: customer.id, name: customer.name })); }, [customer]);
  useEffect(() => {
    if (!machine) return;
    setData((o) => ({ ...prefill(t.fields, { machine: [machine.manufacturer, machine.model_name].filter(Boolean).join(" "), serial: machine.serial_number ?? undefined, today }), ...Object.fromEntries(Object.entries(o).filter(([, v]) => v)) }));
    if (machine.customer_id && machine.customers) setWho((w) => (w.name ? w : { id: machine.customer_id, name: machine.customers!.name }));
  }, [machine, t.fields, today]);

  const missing = missingFields(t.fields, data);
  const problems = [...(t.who === "staff" ? (emp ? [] : ["직원을 골라 주세요"]) : who.name.trim().length < 2 ? ["손님을 고르거나 이름을 적어 주세요"] : []), ...(company ? [] : ["우리 회사를 골라 주세요"]), ...missing.map((m) => `「${m}」 칸을 적어 주세요`), ...(hasResident(...Object.values(data), who.name) ? ["주민등록번호는 적지 마세요"] : [])];
  const save = async () => {
    setBusy(true);
    try {
      await callRpc("save_signed_doc", { p: { id, template: t.key, company_id: company, customer_id: t.who === "staff" ? null : who.id, employee_id: t.who === "staff" ? emp : null, party_name: t.who === "staff" ? null : who.name.trim(), data,
        subject_type: from ? from.subject_type : machineId ? "machine" : null, subject_id: from ? from.subject_id : machineId ?? null, replaces: draft ? null : start?.from?.id ?? null } });
      invalidateDocs(qc); onSaved(id);
    } catch (e) { toast.error("저장하지 못했어요", { description: (e as Error).message }); setBusy(false); }
  };
  const set = (k: string, v: string) => { setTouched(true); setData((o) => ({ ...o, [k]: v })); };
  return (
    <DocDialog title={t.title} saving={busy} blocked={problems} saveLabel="다음" onSave={() => void save()} onClose={async () => { if (touched && !(await confirmAction("적던 내용이 사라져요. 닫을까요?", "discard"))) return; onClose(); }}>
      <Steps names={NAMES} at={0} />
      {start?.from && <Note>「{start.from.doc_no}」을 고쳐 새로 써요. 새 문서에 서명하면 앞 문서는 무효가 돼요.</Note>}
      {t.who === "staff" ? (
        <Field label="누구와 쓰나요"><select className={selectClass} value={emp} disabled={!!from} onChange={(e) => setEmp(e.target.value)}><option value="">직원 고르기</option>{staff.filter((e) => e.is_active || e.id === emp).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
      ) : (
        <div className="space-y-1.5"><p className="text-sm font-medium">손님</p>
          <div className="flex gap-2"><Input aria-label="손님 이름" className="h-11 min-w-0 flex-1 rounded-xl" maxLength={60} value={who.name} placeholder="이름" onChange={(e) => { setTouched(true); setWho({ id: null, name: e.target.value }); }} /><Button variant="outline" className="h-11 shrink-0 rounded-xl" onClick={() => setPick(true)}>고객 찾기</Button></div>
          <p className="text-xs text-muted-foreground">{who.id ? "등록된 고객이에요. 고객 화면에서도 이 문서가 보여요." : "등록 안 된 손님이면 이름만 적어도 돼요."}</p></div>
      )}
      {companies.length > 1 && <Field label="우리 회사"><select className={selectClass} value={company} onChange={(e) => setCompany(e.target.value)}>{companies.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}</select></Field>}
      {t.fields.map((f) => <FieldBox key={f.key} f={f} value={data[f.key] ?? ""} onChange={(v) => set(f.key, v)} />)}
      <CustomerPickerDialog open={pick} onOpenChange={setPick} onPick={(c) => { setTouched(true); setWho({ id: c.id, name: c.name }); setPick(false); }} />
    </DocDialog>
  );
}
function FieldBox({ f, value, onChange }: { f: TplField; value: string; onChange: (v: string) => void }) {
  const label = <>{f.label}{!f.required && <span className="ml-1 text-xs font-normal text-muted-foreground">(없으면 비워 두세요)</span>}</>;
  if (f.type === "choice") return <div><p className="mb-1 text-sm font-medium">{label}</p><div className="flex flex-wrap gap-1.5">{f.options?.map((o) => <Pick key={o} on={value === o} onClick={() => onChange(value === o ? "" : o)}>{o}</Pick>)}</div></div>;
  if (f.type === "money") return <Field label={label} hint={f.hint}><Input inputMode="numeric" className="h-11 rounded-xl text-right tabular-nums" value={value ? Number(value).toLocaleString("ko-KR") : ""} placeholder="원" onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 12))} /></Field>;
  if (f.type === "long") return <Field label={label} hint={f.hint}><Textarea rows={2} maxLength={500} value={value} onChange={(e) => onChange(e.target.value)} /></Field>;
  return <Field label={label} hint={f.hint}><Input type={f.type === "date" ? "date" : "text"} maxLength={200} className="h-11 rounded-xl" value={value} onChange={(e) => onChange(e.target.value)} /></Field>;
}

/** 글 보기. onTap 이 있으면 꼭 읽을 줄을 하나씩 눌러 확인한다 */
function Body({ body, read, onTap }: { body: string; read?: Set<number>; onTap?: (i: number) => void }) {
  return (
    <div className="space-y-1.5 text-[15px] leading-relaxed [word-break:keep-all] [overflow-wrap:anywhere]">{bodyLines(body).map((l, i) =>
      l.kind === "head" ? <h3 key={i} className="pt-3 text-base font-bold first:pt-0">{l.text}</h3>
        : l.kind === "item" ? <p key={i} className="pl-3 -indent-3">· {l.text}</p>
        : l.kind === "text" ? <p key={i}>{l.text}</p>
        : onTap ? <button key={i} type="button" aria-pressed={read?.has(i)} onClick={() => onTap(i)} className={cn("flex min-h-14 w-full items-center gap-3 rounded-2xl border-2 px-3.5 py-2.5 text-left font-semibold", read?.has(i) ? "border-emerald-500/60 bg-emerald-500/10" : "border-primary/50 bg-primary/5")}><span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full border-2", read?.has(i) ? "border-emerald-600 bg-emerald-600 text-white" : "border-primary/50")}>{read?.has(i) && <Check className="h-4 w-4" />}</span>{l.text}</button>
        : <p key={i} className="flex gap-2 rounded-xl bg-foreground/[0.04] px-3 py-2 font-medium"><Check className="mt-1 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />{l.text}</p>)}</div>
  );
}
const Practice = ({ d }: { d: Pick<SignedDoc, "practice" | "reviewer"> }) => (d.practice ? <Note tone="warn">{d.reviewer}가 아직 안 본 글이에요. 인쇄하면 「연습용」이 찍혀요. 진짜 약속은 확인받은 뒤에 써 주세요.</Note> : null);
const usePrint = (d: SignedDoc) => { const { data: companies = [] } = useCompanies(true); return () => printHtmlDocument(signedHtml(d, companies.find((c) => c.id === d.company_id)?.stamp_url)); };

/** 둘째·셋째 걸음: 손님이 읽고 서명한다 */
function ReadSign({ d, onClose, onEdit }: { d: SignedDoc; onClose: () => void; onEdit?: () => void }) {
  const qc = useQueryClient(), print = usePrint(d), must = mustCount(d.body), mine = d.level === "self";
  const [step, setStep] = useState(1);
  const [read, setRead] = useState<Set<number>>(new Set());
  const [paper, setPaper] = useState(d.paper_only);
  const [name, setName] = useState(d.party_name);
  const [rel, setRel] = useState<string>("본인");
  const [ink, setInk] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [safe, setSafe] = useState(false);
  const [busy, setBusy] = useState(false);
  const staff = !!d.employee_id;
  const drop = useDocCall("void_signed_doc");
  const problems = step === 1 ? (paper ? [] : read.size < must ? [`파란 줄 ${must - read.size}개를 읽고 눌러 주세요`] : [])
    : [...(name.trim().length < 2 ? ["서명하는 사람 이름을 적어 주세요"] : []), ...(paper ? [...(files.length ? [] : ["서명한 종이 사진을 넣어 주세요"]), ...(files.length && !safe ? ["주민등록번호 뒷자리가 안 보이는지 확인해 주세요"] : [])] : ink ? [] : ["서명해 주세요"])];
  const sign = async () => {
    setBusy(true);
    let up: string[] = [];
    try {
      const put = paper ? await putFiles("s", d.id, files) : [];
      up = put.map((x) => x.path);
      await callRpc("sign_doc", { p: { id: d.id, rev: d.rev, how: paper ? "종이" : "화면", read: read.size, signer_name: name.trim(), relation: rel, signature: paper ? null : ink, device: navigator.userAgent.slice(0, 200), files: put } });
      up = [];
      invalidateDocs(qc); toast.success("서명했어요");
    } catch (e) {
      await dropFiles(up); setBusy(false);
      toast.error(isHint(e, "doc_changed") ? "읽는 사이에 내용이 바뀌었어요" : "저장하지 못했어요", { description: (e as Error).message });
      if (isHint(e, "doc_changed")) invalidateDocs(qc);
    }
  };
  if (d.paper_only && mine) return <DocDialog title={d.title} onClose={onClose}><Note>이 문서는 종이에 직접 서명해요. 사무실에서 받아 주세요.</Note><Body body={d.body} /></DocDialog>;
  return (
    <DocDialog title={d.title} saving={busy} blocked={problems} saveLabel={step === 1 ? (paper ? "종이 사진 넣기" : "다 읽었어요") : paper ? "저장" : "서명 끝내기"} onSave={() => (step === 1 ? setStep(2) : void sign())}
      onClose={async () => { if ((ink || files.length) && !(await confirmAction("아직 저장 안 했어요. 닫을까요?", "discard"))) return; onClose(); }}>
      <Steps names={NAMES} at={step} onPick={(i) => (i === 0 ? onEdit?.() : setStep(i))} />
      <Practice d={d} />
      {step === 1 ? <>
        {!mine && !paper && <p className="text-[17px] font-bold [word-break:keep-all]">휴대폰을 {d.party_name} 님께 드리고, 읽은 뒤 파란 줄을 눌러 달라고 해 주세요</p>}
        {d.paper_only && <Note tone="warn">이 문서는 전산 서명을 받을 수 없어요. 인쇄해서 종이에 직접 서명받아 주세요.</Note>}
        <Body body={d.body} read={read} onTap={paper ? undefined : (i) => setRead((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
        {!mine && (
          <div className="space-y-2 border-t pt-4">
            <div className="flex flex-wrap gap-2">
              {onEdit && <Button variant="outline" className="h-11 rounded-xl" onClick={onEdit}>내용 고치기</Button>}
              <Button variant="outline" className="h-11 gap-1.5 rounded-xl" onClick={print}><Printer className="h-4 w-4" />인쇄</Button>
              {!d.paper_only && <Button variant="outline" className="h-11 rounded-xl" onClick={() => setPaper(!paper)}>{paper ? "화면에 서명받기" : "종이에 서명받기"}</Button>}
              <Button variant="ghost" className="h-11 rounded-xl text-destructive" disabled={drop.isPending} onClick={async () => { if (await confirmAction("쓰다 만 이 문서를 버릴까요?", "discard")) drop.mutate({ p_id: d.id, p_reason: null }, { onSuccess: () => { toast.success("버렸어요"); onClose(); } }); }}>버리기</Button>
            </div>
            {paper && !d.paper_only && <p className="text-xs text-muted-foreground">인쇄해서 서명받은 뒤, 그 종이를 찍어 넣어요.</p>}
            {staff && !paper && <p className="text-xs text-muted-foreground [word-break:keep-all]">지금 안 해도 돼요. 닫으면 {d.party_name} 님의 「내 서류」에 남아 본인 휴대폰으로 서명할 수 있어요.</p>}
          </div>
        )}
      </> : <>
        <Field label="서명하는 사람 이름"><Input className="h-12 rounded-xl text-base" maxLength={40} value={name} disabled={staff} onChange={(e) => setName(e.target.value)} /></Field>
        {!staff && <div><p className="mb-1 text-sm font-medium">{d.party_name} 님과 어떤 사이예요?</p><div className="flex flex-wrap gap-1.5">{RELATIONS.map((r) => <Pick key={r} on={rel === r} onClick={() => { setRel(r); if (r !== "본인" && name === d.party_name) setName(""); if (r === "본인") setName(d.party_name); }}>{r}</Pick>)}</div></div>}
        {paper ? <FilePick files={files} onFiles={setFiles} safe={safe} onSafe={setSafe} note="서명한 종이 모든 쪽을 찍어 주세요. 종이 원본도 버리지 말고 보관해 주세요." /> : <SignaturePad onChange={setInk} disabled={busy} />}
        <p className="text-xs text-muted-foreground [word-break:keep-all]">서명하면 내용이 잠겨서 고칠 수 없어요. 서명한 시각과 기기도 함께 남아요.</p>
      </>}
    </DocDialog>
  );
}

/** 서명이 끝난 문서 */
function Done({ d, onClose, onOpen, onRewrite }: { d: SignedDoc; onClose: () => void; onOpen: (id: string) => void; onRewrite: (s: SignStart) => void }) {
  const print = usePrint(d), voiding = useDocCall("void_signed_doc"), [asking, setAsking] = useState(false), ok = d.status === "서명함";
  return (
    <DocDialog title={d.title} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-1.5"><Chip tone={ok ? "green" : "red"}>{d.status}</Chip><Chip>{d.doc_no}</Chip>{d.practice && <Chip tone="amber">연습용</Chip>}</div>
      {ok ? <div className="flex items-center gap-3 rounded-2xl bg-emerald-500/10 px-3.5 py-3"><CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" /><p className="min-w-0 text-sm [word-break:keep-all]"><b>{d.signer_name}</b>{d.signer_relation !== "본인" && ` (${d.party_name} 님의 ${d.signer_relation})`} 님이 {koTime(d.signed_at!)}에 {d.signed_how}에 서명했어요</p></div>
        : <Note tone="bad">{kstYmd(d.voided_at)} 무효 · {d.void_reason}{d.next_id && <> <button type="button" className="font-semibold underline underline-offset-4" onClick={() => onOpen(d.next_id!)}>새 문서 보기</button></>}</Note>}
      {d.hash_ok === false && <Note tone="bad">서명한 뒤 내용이 달라진 흔적이 있어요. 관리자에게 알려 주세요.</Note>}
      <Practice d={d} />
      <Button className="h-[52px] w-full gap-2 rounded-2xl text-base font-bold" onClick={print}><Printer className="h-5 w-5" />인쇄해서 한 부 주기</Button>
      <div className="rounded-2xl border p-4"><Body body={d.body} />{d.signature && <div className="mt-4 flex items-center justify-end gap-3"><span className="text-sm">{d.signer_name}</span><img src={d.signature} alt={`${d.signer_name} 서명`} className="h-16 rounded-lg bg-white" /></div>}</div>
      {d.files.length > 0 && <FileView files={d.files} />}
      <p className="text-xs leading-relaxed text-muted-foreground [word-break:keep-all]">서명받은 사람 {d.signed_by_name}{d.keep_until ? ` · ${ymd(d.keep_until)}까지 보관` : d.keep_basis ? ` · ${d.keep_basis}` : ""}{d.content_hash && ` · 확인값 ${d.content_hash.slice(0, 16)}`}</p>
      {ok && d.level === "manage" && <div className="grid grid-cols-2 gap-2"><Button variant="outline" className="h-11 gap-1.5 rounded-xl" onClick={() => onRewrite({ template: d.template_key, from: d })}><RefreshCw className="h-4 w-4" />고쳐서 새로 쓰기</Button><Button variant="outline" className="h-11 rounded-xl text-destructive" onClick={() => setAsking(true)}>무효로 하기</Button></div>}
      {asking && <ReasonDialog title="이 문서를 무효로 할까요?" hint="지워지지 않고 「무효」로 남아요. 되돌릴 수 없으니 필요하면 새로 써 주세요." label="까닭" button="무효로 하기" busy={voiding.isPending} onClose={() => setAsking(false)} onSubmit={(r) => voiding.mutate({ p_id: d.id, p_reason: r }, { onSuccess: () => { setAsking(false); toast.success("무효로 했어요"); } })} />}
    </DocDialog>
  );
}
