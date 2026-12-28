import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchField, Segmented } from "@/components/page/PageParts";
import { Card, Chip, DocDialog, Note, RowButton } from "@/components/docs/DocParts";
import { useDocsHome, useHrPapers, useSignedList } from "@/components/docs/docsData";
import { PAPERS, docState, type HrPerson } from "@/lib/documents";

const lack = (p: HrPerson) => PAPERS.filter((x) => !p.has[x.key]);

/** 인사관리 › 직원 서류: 누구의 무엇이 없는지. 「있음」은 기록이 있다는 뜻일 뿐이다 */
export function PapersTab() {
  const { data, error } = useHrPapers();
  const [q, setQ] = useState(""), [who, setWho] = useState<"now" | "left">("now"), [open, setOpen] = useState<string | null>(null);
  if (error) return <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card>;
  if (!data) return <Skeleton className="h-64 rounded-3xl" />;
  const list = data.people.filter((p) => p.active === (who === "now") && (!q.trim() || p.name.includes(q.trim()))), person = data.people.find((p) => p.id === open);
  const none = data.people.filter((p) => p.active && !p.has.labor).length;
  return (
    <div className="space-y-4">
      {none > 0 && <Note tone="warn">근로계약서 기록이 없는 직원이 {none}명 있어요. 이름을 눌러 하나씩 넣어 주세요.</Note>}
      <div className="flex flex-wrap gap-2"><SearchField value={q} onChange={setQ} placeholder="이름" className="min-w-[9rem]" /><Segmented label="재직" value={who} onChange={(v) => setWho(v as "now" | "left")} options={[{ value: "now", label: "다니는 직원" }, { value: "left", label: "퇴사" }]} /></div>
      <Card className="px-2 py-2 sm:px-2 sm:py-2">{!list.length ? <p className="py-8 text-center text-sm text-muted-foreground">보여 드릴 직원이 없어요.</p> : <ul>{list.map((p) => { const n = lack(p).length; return (
        <li key={p.id}><RowButton title={p.name} sub={n ? `없는 것: ${lack(p).map((x) => x.label).join(", ")}` : `서명한 서류 ${PAPERS.length}가지 · 올린 서류 ${p.docs}장`} onClick={() => setOpen(p.id)}
          right={<>{p.waiting.length > 0 && <Chip tone="blue">서명 기다림 {p.waiting.length}</Chip>}<Chip tone={n ? "amber" : "green"}>{n ? `${n}가지 없음` : "다 있음"}</Chip><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></>} /></li>); })}</ul>}</Card>
      {person && <PersonPapers p={person} onClose={() => setOpen(null)} />}
    </div>
  );
}

function PersonPapers({ p, onClose }: { p: HrPerson; onClose: () => void }) {
  const go = useNavigate();
  const { data: signed = [] } = useSignedList({ employee_id: p.id });
  const { data: home } = useDocsHome();
  const docs = (home?.rows ?? []).filter((d) => d.employee_id === p.id && !d.closed_on);
  return (
    <DocDialog title={`${p.name} 서류`} onClose={onClose} saveLabel="닫기">
      {p.missing.length > 0 && <Note tone="warn">인사카드에 빈칸이 있어요: {p.missing.join(", ")} <Link to={`/hr?person=${p.id}`} onClick={onClose} className="whitespace-nowrap font-semibold underline underline-offset-4">채우기</Link></Note>}
      <ul className="space-y-1.5">{PAPERS.map((x) => {
        const s = signed.find((r) => r.template === x.key && r.status === "서명함"), w = signed.find((r) => r.template === x.key && r.status === "작성 중"), scan = !s && p.has[x.key];
        const onClick = () => go(s || w ? `/documents?tab=sign&sign=${(s ?? w)!.id}` : scan ? `/documents` : `/documents?tab=sign&new=${x.key}&employee=${p.id}`);
        return <li key={x.key}><RowButton className="border" title={x.label} sub={s ? `${s.doc_no} · ${s.practice ? "연습용 글로 서명함" : "서명함"}` : w ? "본인이 「내 서류」에서 서명할 수 있어요" : scan ? "종이를 찍어 올려 뒀어요" : "눌러서 쓰기"} onClick={onClick} right={<Chip tone={s || scan ? "green" : w ? "blue" : "amber"}>{s || scan ? "있어요" : w ? "서명 기다림" : "없어요"}</Chip>} /></li>;
      })}</ul>
      <div><p className="mb-1 px-1 text-sm font-bold">올린 서류</p>
        {docs.length ? <ul className="space-y-1.5">{docs.map((d) => { const st = docState(d, home!.today); return <li key={d.id}><RowButton className="border" title={d.title} sub={d.kind_title} onClick={() => go(`/documents?doc=${d.id}`)} right={<Chip tone={st.tone}>{st.label}</Chip>} /></li>; })}</ul> : <p className="px-1 text-sm text-muted-foreground">자격증·면허·사직서를 찍어 올려 두는 자리예요.</p>}</div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" className="h-11 rounded-xl" onClick={() => go(`/documents?up=license&employee=${p.id}`)}>자격증·면허 올리기</Button><Button variant="outline" className="h-11 rounded-xl" onClick={() => go(`/documents?up=staff_etc&employee=${p.id}`)}>다른 서류 올리기</Button></div>
      <p className="text-xs text-muted-foreground [word-break:keep-all]">신분증·통장·진단서 사진은 올리지 마세요. 종이 근로계약서는 급여가 적혀 있어 급여 담당이 올려요.</p>
    </DocDialog>
  );
}
