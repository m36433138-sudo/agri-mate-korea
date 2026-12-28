import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ChevronRight, FileCheck2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page/PageParts";
import { DocDetailDialog } from "@/components/docs/DocDetailDialog";
import { Card, Chip, DocDialog, Note, RowButton } from "@/components/docs/DocParts";
import { SignedDocDialog } from "@/components/docs/SignedDocDialog";
import { SignedLine } from "@/components/docs/SignedDocs";
import { useDocCall, useMyDocs, type MyDocs } from "@/components/docs/docsData";
import { SignaturePad } from "@/components/forms/SignaturePad";
import { Lesson } from "@/components/hr/SafetyTab";
import { useMe } from "@/hooks/useMyAttendance";
import { docState, minutesText, ymd } from "@/lib/documents";
import { todayKst } from "@/lib/kstDate";

/** 내 서류: 서명할 문서 · 받은 교육 · 내 계약서와 자격증. 나와 관리자만 본다 */
export default function MyDocsPage() {
  const [params, setParams] = useSearchParams(), { data, error } = useMyDocs();
  const [lesson, setLesson] = useState<MyDocs["lessons"][number] | null>(null), [doc, setDoc] = useState<string | null>(null), id = params.get("sign");
  const open = (v: string | null) => setParams(v ? { sign: v } : {}, { replace: !v });
  const wait = data?.signed.filter((s) => s.status === "작성 중") ?? [], done = data?.signed.filter((s) => s.status !== "작성 중") ?? [], todo = data?.lessons.filter((l) => !l.signed_at) ?? [];
  const title = "px-3 pb-1 text-[15px] font-bold", box = "px-2 pb-2 sm:px-2";
  return (
    <div className="space-y-4" data-help-private>
      <PageHeader title="내 서류" sub="내가 서명할 것과 서명한 것이에요. 나와 관리자만 볼 수 있어요" />
      {error ? <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card> : !data ? <Skeleton className="h-64 rounded-3xl" /> : !data.linked ? <Note tone="warn">계정이 직원과 이어져 있지 않아요. 관리자에게 말해 주세요.</Note> : <>
        {wait.length + todo.length > 0 ? <Card className={`${box} border-primary/40`}><h2 className={title}>서명해 주세요 {wait.length + todo.length}개</h2><ul>
          {wait.map((s) => <li key={s.id}><SignedLine r={s} onOpen={() => open(s.id)} /></li>)}
          {todo.map((l) => <li key={l.id}><RowButton title={l.topic} sub={`${ymd(l.held_on)} · ${l.kind} · ${minutesText(l.minutes)}`} onClick={() => setLesson(l)} right={<><Chip tone="amber">서명 전</Chip><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></>} /></li>)}</ul></Card>
          : <Card><div className="flex items-center gap-3"><FileCheck2 className="h-8 w-8 shrink-0 text-emerald-600" /><p className="text-[15px] font-bold">지금 서명할 것이 없어요</p></div></Card>}
        {done.length > 0 && <Card className={box}><h2 className={title}>서명한 문서</h2><ul>{done.map((s) => <li key={s.id}><SignedLine r={s} onOpen={() => open(s.id)} /></li>)}</ul></Card>}
        {data.docs.length > 0 && <Card className={box}><h2 className={title}>올려 둔 내 서류</h2><ul>{data.docs.map((d) => { const s = docState(d, todayKst()); return <li key={d.id}><RowButton title={d.title} sub={d.kind_title} onClick={() => setDoc(d.id)} right={<Chip tone={s.tone}>{s.label}</Chip>} /></li>; })}</ul></Card>}
        {data.lessons.some((l) => l.signed_at) && <Card className={box}><h2 className={title}>받은 교육</h2><ul>{data.lessons.filter((l) => l.signed_at).map((l) => <li key={l.id}><RowButton title={l.topic} sub={`${ymd(l.held_on)} · ${l.kind} · ${minutesText(l.minutes)}`} onClick={() => setLesson(l)} /></li>)}</ul></Card>}
      </>}
      {id && <SignedDocDialog id={id} onClose={() => open(null)} onOpen={open} onRewrite={() => undefined} />}
      {doc && <DocDetailDialog id={doc} home={null} onClose={() => setDoc(null)} onOpen={setDoc} />}
      {lesson && <LessonSign l={lesson} onClose={() => setLesson(null)} />}
    </div>
  );
}
function LessonSign({ l, onClose }: { l: MyDocs["lessons"][number]; onClose: () => void }) {
  const { data: me } = useMe(), sign = useDocCall("sign_safety"), [ink, setInk] = useState<string | null>(null);
  if (l.signed_at) return <DocDialog title="받은 교육" onClose={onClose}><Lesson s={l} /></DocDialog>;
  return (
    <DocDialog title="교육 서명" onClose={onClose} saving={sign.isPending} blocked={ink ? [] : ["서명해 주세요"]} saveLabel="서명 끝내기" onSave={() => sign.mutate({ p_session: l.id, p_employee: me?.id, p_signature: ink }, { onSuccess: () => { toast.success("서명했어요"); onClose(); } })}>
      <Lesson s={l} /><p className="text-[17px] font-bold [word-break:keep-all]">이 교육을 받았으면 서명해 주세요</p><SignaturePad onChange={setInk} disabled={sign.isPending} />
      <p className="text-xs text-muted-foreground">안 받은 교육이면 서명하지 말고 관리자에게 말해 주세요.</p>
    </DocDialog>
  );
}
