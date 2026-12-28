import { useEffect, useState } from "react";
import { ChevronRight, FileSignature, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { FilterPick, SearchField } from "@/components/page/PageParts";
import { todayKst } from "@/lib/kstDate";
import { ymd, type DocTemplate, type SignedRow } from "@/lib/documents";
import { Card, Chip, DocDialog, Field, Note, RowButton, Src } from "./DocParts";
import { FillDialog, SignedDocDialog, type SignStart } from "./SignedDocDialog";
import { useDocCall, useSignedList, useTemplates } from "./docsData";

const TONE = { "작성 중": "amber", 서명함: "green", 무효: "gray" } as const;
const kst = (at: string) => ymd(new Date(new Date(at).getTime() + 9 * 3600e3).toISOString());
export const SignedLine = ({ r, onOpen }: { r: Pick<SignedRow, "id" | "title" | "status" | "doc_no" | "practice" | "signed_at" | "created_at"> & { party_name?: string }; onOpen: () => void }) => (
  <RowButton title={r.party_name ? `${r.party_name} · ${r.title}` : r.title} sub={[r.doc_no, r.signed_at ? `${kst(r.signed_at)} 서명` : `${kst(r.created_at)} 만듦`, r.practice && "연습용"].filter(Boolean).join(" · ")} onClick={onOpen} right={<><Chip tone={TONE[r.status]}>{r.status === "작성 중" ? "서명 전" : r.status}</Chip><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></>} />
);

/** 서명 문서 목록과 새로 쓰기 */
export function SignedDocs({ open, onOpen, start, onStart, choosing, onChoosing, customer, machine, admin, reviewing, onReviewing }: {
  open: string | null; onOpen: (id: string | null) => void; start: SignStart | null; onStart: (s: SignStart | null) => void; choosing: boolean; onChoosing: (v: boolean) => void; customer?: string | null; machine?: string | null; admin: boolean; reviewing: boolean; onReviewing: (v: boolean) => void;
}) {
  const [q, setQ] = useState(""), [find, setFind] = useState(""), [status, setStatus] = useState("");
  useEffect(() => { const t = setTimeout(() => setFind(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const [only, setOnly] = useState(true), narrow = only && (customer || machine);
  const { data: rows, error } = useSignedList({ q: find, status, limit: 200, ...(narrow ? (customer ? { customer_id: customer } : { subject_type: "machine", subject_id: machine! }) : {}) });
  const { data: tpls = [] } = useTemplates();
  const t = start && tpls.find((x) => x.key === start.template), blocked = start && tpls.length > 0 && !t;
  return (
    <div className="space-y-4">
      <div className="flex gap-2"><SearchField value={q} onChange={setQ} placeholder="이름, 문서, 번호" /><FilterPick label="상태" value={status || "all"} onChange={(v) => setStatus(v === "all" ? "" : v)} options={[{ value: "all", label: "모두" }, { value: "작성 중", label: "서명 전" }, { value: "서명함", label: "서명함" }, { value: "무효", label: "무효" }]} /></div>
      {(customer || machine) && <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary/10 px-3.5 text-sm font-medium text-primary" onClick={() => setOnly(!only)}>{narrow ? <>이 {customer ? "고객" : "기계"} 문서만 <X className="h-4 w-4" /></> : `이 ${customer ? "고객" : "기계"} 문서만 보기`}</button>}
      {error ? <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card> : !rows ? <Skeleton className="h-48 rounded-3xl" /> : !rows.length ? (
        <Card><div className="py-6 text-center"><FileSignature className="mx-auto h-9 w-9 text-muted-foreground" /><p className="mt-3 text-[17px] font-bold">{find || status ? "찾는 문서가 없어요" : "아직 쓴 문서가 없어요"}</p><p className="mt-1 text-sm text-muted-foreground [word-break:keep-all]">보관증·인수증·계약서를 고르고 빈칸을 채운 뒤, 손님이 휴대폰에 손가락으로 서명해요.</p><Button className="mt-4 h-12 rounded-2xl px-6 text-base font-bold" onClick={() => onChoosing(true)}>문서 쓰기</Button></div></Card>
      ) : <Card className="px-2 pb-2 pt-2 sm:px-2 sm:pt-2"><ul>{rows.map((r) => <li key={r.id}><SignedLine r={r} onOpen={() => onOpen(r.id)} /></li>)}</ul></Card>}
      {choosing && (
        <DocDialog title="어떤 문서를 쓸까요?" onClose={() => onChoosing(false)} saveLabel="닫기">
          {[{ l: "손님과", list: tpls.filter((x) => x.who === "customer") }, { l: "기계를 팔 때", list: tpls.filter((x) => x.who === "sale") }, { l: "직원과", list: tpls.filter((x) => x.who === "staff") }].filter((g) => g.list.length).map((g) => (
            <div key={g.l}><p className="px-1 text-sm font-bold">{g.l}</p><ul className="mt-1 space-y-1.5">{g.list.map((x) => <li key={x.key}><RowButton className="rounded-2xl border bg-card" title={x.title} sub={x.hint} onClick={() => { onChoosing(false); onStart({ template: x.key, customer, machine }); }} right={<>{x.paper_only && <Chip>종이로만</Chip>}{!x.reviewed_by && <Chip tone="amber">연습용</Chip>}</>} /></li>)}</ul></div>))}
          <p className="text-xs text-muted-foreground [word-break:keep-all]">「연습용」은 변호사·노무사가 아직 안 본 글이에요.</p>
        </DocDialog>
      )}
      {blocked && <DocDialog title="서명 문서" onClose={() => onStart(null)}><Note tone="warn">이 문서를 쓸 권한이 없어요. 관리자에게 물어봐 주세요.</Note></DocDialog>}
      {t && <FillDialog key={`${start!.template}|${start!.from?.id ?? ""}`} template={t} start={start!} onClose={() => onStart(null)} onSaved={(id) => { onStart(null); onOpen(id); }} />}
      {open && !start && <SignedDocDialog id={open} onClose={() => onOpen(null)} onOpen={onOpen} onRewrite={onStart} />}
      {reviewing && admin && <Templates onClose={() => onReviewing(false)} />}
    </div>
  );
}

/** 문서 글 고치기와 「전문가가 봤어요」 표시 (관리자) */
function Templates({ onClose }: { onClose: () => void }) {
  const { data = [] } = useTemplates(true);
  const [open, setOpen] = useState<DocTemplate | null>(null);
  const now = data.filter((t) => t.is_active);
  if (open) return <TemplateDialog t={now.find((x) => x.key === open.key) ?? open} old={data.filter((x) => x.key === open.key && !x.is_active)} onClose={() => setOpen(null)} />;
  return (
    <DocDialog title="문서 글과 확인 표시" hint="변호사·노무사가 글을 보고 괜찮다고 하면 여기서 표시해 주세요. 표시하면 「연습용」이 안 찍혀요." onClose={onClose} saveLabel="닫기">
      <ul className="space-y-1.5">{now.map((t) => <li key={t.key}><RowButton className="border" title={t.title} sub={t.reviewed_by ? `${t.reviewed_by} · ${ymd(t.reviewed_on)} 확인` : `${t.reviewer} 확인 전`} onClick={() => setOpen(t)} right={<Chip tone={t.reviewed_by ? "green" : "amber"}>{t.reviewed_by ? "확인함" : "연습용"}</Chip>} /></li>)}</ul>
    </DocDialog>
  );
}
function TemplateDialog({ t, old, onClose }: { t: DocTemplate; old: DocTemplate[]; onClose: () => void }) {
  const save = useDocCall<unknown>("save_doc_template", { ok: "저장했어요" });
  const [body, setBody] = useState(t.body), [by, setBy] = useState(t.reviewed_by ?? ""), [on, setOn] = useState(t.reviewed_on ?? todayKst());
  const changed = body !== t.body;
  return (
    <DocDialog wide title={t.title} onClose={onClose} saving={save.isPending} saveLabel={changed ? "새 글로 저장" : "확인"} onSave={changed ? () => save.mutate({ p: { key: t.key, version: t.version, body } }, { onSuccess: onClose }) : undefined}>
      <p className="text-sm text-muted-foreground">{t.version}판{t.law && ` · ${t.law}`}{old.length > 0 && ` · 지난 글 ${old.length}개`} {t.source_url && <Src url={t.source_url} />}</p>
      <Field label="글" hint="「## 」은 제목, 「- 」는 줄, 「! 」는 손님이 눌러야 하는 줄이에요. {{ }} 안은 저절로 채워지니 그대로 두세요."><Textarea rows={16} className="text-sm" value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      {changed ? <Note tone="warn">글을 고치면 확인 표시가 없어지고 다시 「연습용」이 돼요. 이미 서명한 문서는 그때 글 그대로 남아요.</Note> : (
        <div className="space-y-3 rounded-2xl border p-4"><p className="text-sm font-bold">{t.reviewer}가 이 글을 봤나요?</p>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="본 사람"><Input className="h-11 rounded-xl" maxLength={60} value={by} placeholder={`예: ${t.reviewer} ○○○`} onChange={(e) => setBy(e.target.value)} /></Field><Field label="본 날"><Input type="date" className="h-11 rounded-xl" value={on} max={todayKst()} onChange={(e) => setOn(e.target.value)} /></Field></div>
          <div className="flex flex-wrap gap-2"><Button className="h-11 rounded-xl" disabled={by.trim().length < 2 || !on || save.isPending} onClick={() => save.mutate({ p: { key: t.key, version: t.version, reviewed_by: by.trim(), reviewed_on: on } })}>확인받았어요</Button>
            {t.reviewed_by && <Button variant="outline" className="h-11 rounded-xl" disabled={save.isPending} onClick={() => save.mutate({ p: { key: t.key, version: t.version, reviewed_by: null, reviewed_on: null } }, { onSuccess: () => setBy("") })}>확인 표시 지우기</Button>}</div></div>
      )}
    </DocDialog>
  );
}
