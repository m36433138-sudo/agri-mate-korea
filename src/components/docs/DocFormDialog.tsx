import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useVehicles } from "@/components/assets/vehicleData";
import { useCompanies } from "@/components/print/CompanyPicker";
import { callRpc } from "@/lib/callRpc";
import { NOTIFY_DAYS, docStepProblems, docToForm, emptyDoc, keepLine, whoSees, type CompanyDoc, type DocFile, type DocForm, type DocsHome } from "@/lib/documents";
import { DocDialog, Field, FilePick, FileView, Note, Pick, Steps, selectClass } from "./DocParts";
import { dropFiles, invalidateDocs, putFiles } from "./docsData";

const STEPS = ["파일", "종류", "끝나는 날", "보는 사람"];

/** 서류 넣기(네 걸음)와 고치기(한 화면). replaces = 새 서류로 바꾸기 */
export function DocFormDialog({ home, edit, files: old = [], replaces, preset, onClose, onSaved }: {
  home: DocsHome; edit?: CompanyDoc; files?: DocFile[]; replaces?: CompanyDoc; preset?: { kind?: string; employee?: string; vehicle?: string; title?: string }; onClose: () => void; onSaved: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [id] = useState(() => edit?.id ?? crypto.randomUUID());
  const [f, setF] = useState<DocForm>(() => {
    if (edit) return docToForm(edit);
    if (replaces) return { ...docToForm(replaces), issued_on: "", valid_until: "", no_expiry: false, legal_hold: false, hold_reason: "" };
    const k = home.kinds.find((x) => x.key === preset?.kind);
    return { ...emptyDoc(), kind: k?.key ?? "", title: preset?.title ?? k?.title ?? "", notify_days: k?.notify_days || 30, employee_id: preset?.employee ?? "", vehicle_id: preset?.vehicle ?? "" };
  });
  const [step, setStep] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [safe, setSafe] = useState(false);
  const [drop, setDrop] = useState<DocFile[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const set = (p: Partial<DocForm>) => { setTouched(true); setF((o) => ({ ...o, ...p })); };
  const { data: companies = [] } = useCompanies(true);
  useEffect(() => { if (!edit && !replaces && companies.length === 1) setF((o) => (o.company_id ? o : { ...o, company_id: companies[0].id })); }, [companies, edit, replaces]);
  const kind = home.kinds.find((k) => k.key === f.kind);
  // 이름이 같은 차가 여러 대라 번호판을 같이 보여 준다
  const { data: cars = [] } = useVehicles(f.kind === "car_ins" || f.kind === "car_reg");
  const carLabel = (v: { id: string; name: string }) => [cars.find((c) => c.id === v.id)?.plate_number, v.name].filter(Boolean).join(" · ");
  const groups = useMemo(() => [...new Set(home.kinds.map((k) => k.category))].map((c) => ({ c, list: home.kinds.filter((k) => k.category === c) })), [home.kinds]);
  const [cat, setCat] = useState(kind?.category ?? "");
  // 직원 서류의 알림은 관리자만 받을 수 있다
  const seers = home.people.filter((p) => p.admin || (kind?.who === "office" && !f.secret));
  const prob = (s: number) => docStepProblems(s, f, kind, edit ? 1 : files.length, edit ? files.length === 0 || safe : safe);
  const problems = edit ? [0, 1, 2, 3].flatMap(prob) : prob(step);

  const pickKind = (key: string) => {
    const k = home.kinds.find((x) => x.key === key)!, was = kind?.title;
    set({ kind: key, title: !f.title.trim() || f.title === was ? k.title : f.title, notify_days: k.notify_days || 30, ...(k.who === "office" ? { employee_id: "" } : { secret: false }), ...(key !== "car_ins" && key !== "car_reg" ? { vehicle_id: "" } : {}) });
  };
  const save = async () => {
    setBusy(files.length ? `0 / ${files.length}장 올리는 중` : "저장하는 중");
    let up: string[] = [];
    try {
      const put = await putFiles("d", id, files, (n) => setBusy(`${n} / ${files.length}장 올리는 중`));
      up = put.map((x) => x.path);
      const r = await callRpc<{ id: string; paths?: string[] }>("save_company_document", { p: { ...f, id, rev: edit?.rev ?? null, files: put, drop_files: drop.map((x) => x.id), replaces: replaces?.id ?? null } });
      up = [];
      await dropFiles(r.paths);
      invalidateDocs(qc);
      toast.success(edit ? "고쳤어요" : replaces ? "새 서류로 바꿨어요" : "서류를 넣었어요");
      onSaved(r.id);
    } catch (e) { await dropFiles(up); toast.error("저장하지 못했어요", { description: (e as Error).message }); setBusy(null); }
  };
  const close = async () => { if ((touched || files.length) && !(await confirmAction("넣던 내용이 사라져요. 닫을까요?", "discard"))) return; onClose(); };

  const parts = [
    <div key="file" className="space-y-3">
      {edit ? <FileView files={old.filter((x) => !drop.includes(x))} onDrop={(x) => { setTouched(true); setDrop([...drop, x]); }} /> : <p className="text-[17px] font-bold">서류를 찍거나 파일을 골라 주세요</p>}
      <FilePick files={files} onFiles={setFiles} safe={safe} onSafe={setSafe} />
    </div>,
    <div key="kind" className="space-y-4">
      {!edit && <p className="text-[17px] font-bold">어떤 서류예요?</p>}
      <div className="flex flex-wrap gap-1.5">{groups.map((g) => <Pick key={g.c} on={(cat || kind?.category) === g.c} onClick={() => setCat(g.c)}>{g.c}</Pick>)}</div>
      {(cat || kind) && (
        <ul className="space-y-1.5">{groups.find((g) => g.c === (cat || kind?.category))?.list.map((k) => (
          <li key={k.key}><button type="button" aria-pressed={f.kind === k.key} onClick={() => pickKind(k.key)} className={`flex min-h-12 w-full flex-col justify-center rounded-2xl border px-3.5 py-2 text-left ${f.kind === k.key ? "border-primary bg-primary/5 ring-1 ring-primary" : "bg-card"}`}>
            <span className="text-[15px] font-semibold">{k.title}</span>{k.hint && <span className="text-xs text-muted-foreground [word-break:keep-all]">{k.hint}</span>}</button></li>))}</ul>
      )}
      {kind && kind.who !== "office" && (
        <Field label="누구 서류예요?"><select className={selectClass} value={f.employee_id} disabled={!!edit} onChange={(e) => set({ employee_id: e.target.value })}><option value="">직원 고르기</option>{home.employees.map((e) => <option key={e.id} value={e.id}>{e.name}{e.active ? "" : " (퇴사)"}</option>)}</select></Field>
      )}
      {(f.kind === "car_ins" || f.kind === "car_reg") && home.vehicles.length > 0 && (
        <Field label="어느 차예요?"><select className={selectClass} value={f.vehicle_id} onChange={(e) => set({ vehicle_id: e.target.value })}><option value="">차 고르기</option>{home.vehicles.map((v) => <option key={v.id} value={v.id}>{carLabel(v)}</option>)}</select></Field>
      )}
      {kind && <>
        <Field label="제목" hint="찾을 때 쓰는 이름이에요"><Input className="h-11 rounded-xl" maxLength={80} value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label="상대 (있으면)" hint="보험사, 건물 주인, 기관 이름"><Input className="h-11 rounded-xl" maxLength={60} value={f.party} onChange={(e) => set({ party: e.target.value })} /></Field>
        {companies.length > 1 && <Field label="어느 회사 서류예요?"><select className={selectClass} value={f.company_id} onChange={(e) => set({ company_id: e.target.value })}><option value="">회사 모두 · 모름</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}</select></Field>}
        <div><p className="mb-1 text-sm font-medium">지점</p><div className="flex gap-1.5">{["", "장흥", "강진"].map((b) => <Pick key={b} on={f.branch === b} onClick={() => set({ branch: b })}>{b || "모두"}</Pick>)}</div></div>
      </>}
    </div>,
    <div key="date" className="space-y-4">
      {!edit && <p className="text-[17px] font-bold">언제 끝나요?</p>}
      <Field label="끝나는 날"><Input type="date" className="h-12 rounded-xl text-base" value={f.valid_until} onChange={(e) => set({ valid_until: e.target.value, no_expiry: false })} /></Field>
      <Pick on={f.no_expiry} onClick={() => set({ no_expiry: !f.no_expiry, valid_until: "" })}>끝나는 날이 없어요</Pick>
      {f.valid_until && <div><p className="mb-1 text-sm font-medium">미리 알려 드릴 때</p><div className="flex flex-wrap gap-1.5">{NOTIFY_DAYS.map((n) => <Pick key={n.v} on={f.notify_days === n.v} onClick={() => set({ notify_days: n.v })}>{n.l}</Pick>)}</div><p className="mt-1.5 text-xs text-muted-foreground">그날 아침에 한 번, 끝나기 일주일 전부터 다시 알려 드려요.</p></div>}
      <Field label="쓴 날 · 시작한 날 (있으면)"><Input type="date" className="h-11 rounded-xl" value={f.issued_on} onChange={(e) => set({ issued_on: e.target.value })} /></Field>
    </div>,
    <div key="who" className="space-y-4">
      {!edit && <p className="text-[17px] font-bold">누가 보고, 누구에게 알릴까요?</p>}
      <Note>{whoSees(kind, f.secret)}</Note>
      {kind?.who === "office" && home.admin && <label className="flex min-h-12 items-center justify-between gap-3 rounded-2xl border px-3.5 text-sm font-medium">관리자만 보기<Switch checked={f.secret} onCheckedChange={(v) => set({ secret: v, notify: v ? f.notify.filter((u) => home.people.find((p) => p.id === u)?.admin) : f.notify })} /></label>}
      {f.valid_until && <div><p className="mb-1 text-sm font-medium">끝나기 전에 알려 줄 사람</p><div className="flex flex-wrap gap-1.5">{seers.map((p) => <Pick key={p.id} on={f.notify.includes(p.id)} onClick={() => set({ notify: f.notify.includes(p.id) ? f.notify.filter((x) => x !== p.id) : [...f.notify, p.id] })}>{p.name}</Pick>)}</div><p className="mt-1.5 text-xs text-muted-foreground">아무도 안 고르면 {kind?.who === "office" && !f.secret ? "문서함을 보는 사람 모두" : "관리자"}에게 알려요.</p></div>}
      <Field label="메모 (안 적어도 돼요)" hint="종이 원본을 둔 곳을 적어 두면 좋아요"><Textarea rows={2} maxLength={500} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      <label className="flex min-h-12 items-center justify-between gap-3 rounded-2xl border px-3.5 text-sm font-medium [word-break:keep-all]">다툼이 있어 지우면 안 돼요<Switch checked={f.legal_hold} disabled={!!edit?.legal_hold && !home.admin} onCheckedChange={(v) => set({ legal_hold: v })} /></label>
      {f.legal_hold && <Field label="까닭"><Input className="h-11 rounded-xl" maxLength={100} value={f.hold_reason} onChange={(e) => set({ hold_reason: e.target.value })} /></Field>}
      {kind && <p className="text-xs text-muted-foreground [word-break:keep-all]">보관: {keepLine(kind)}</p>}
    </div>,
  ];
  const last = step === STEPS.length - 1;
  return (
    <DocDialog title={edit ? "서류 고치기" : replaces ? "새 서류로 바꾸기" : "서류 넣기"} onClose={close} saving={!!busy} blocked={problems} saveLabel={busy ?? (edit || last ? "저장" : "다음")} onSave={() => (edit || last ? void save() : setStep(step + 1))}>
      {!edit && <Steps names={STEPS} at={step} onPick={setStep} />}
      {replaces && step === 0 && <Note>「{replaces.title}」은 끝난 서류로 넘어가고, 지우지 않아요.</Note>}
      {edit ? <div className="space-y-6 divide-y [&>*+*]:pt-6">{parts}</div> : parts[step]}
      {!edit && step > 0 && <Button variant="ghost" className="h-11" onClick={() => setStep(step - 1)}>앞으로 돌아가기</Button>}
    </DocDialog>
  );
}
