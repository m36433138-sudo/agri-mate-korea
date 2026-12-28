import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ChevronRight, UserMinus, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { MoreMenu } from "@/components/page/MoreMenu";
import { ReasonDialog } from "@/components/flow/ReasonDialog";
import { Card, Chip, DocDialog, Field, Note, Pick, RowButton, selectClass } from "@/components/docs/DocParts";
import { TaskCard } from "@/components/hr/TaskCard";
import { useDocCall, useHrMove, useHrPapers } from "@/components/docs/docsData";
import { useFlowActions } from "@/hooks/useFlow";
import { callRpc } from "@/lib/callRpc";
import { LEAVE_REASONS, hasResident, ymd, type HrMove, type HrPapers } from "@/lib/documents";
import { runPath } from "@/lib/flows";
import { todayKst } from "@/lib/kstDate";

/** 인사관리 › 입사·퇴사: 시작하면 「순서대로 하기」로 이어진다 */
export function MovesTab({ openId }: { openId: string | null }) {
  const { data, error } = useHrPapers();
  const go = useNavigate(), { open } = useFlowActions();
  const [form, setForm] = useState<"in" | "out" | null>(null), [stop, setStop] = useState<HrPapers["moves"][number] | null>(null);
  const [all, setAll] = useState<string | null>(null);
  const cancel = useDocCall("cancel_hr_move", { ok: "그만뒀어요" });
  const enter = async (id: string, replace = false) => {
    try {
      const m = await callRpc<HrMove>("hr_move", { p_id: id });
      const run = m.run_id ?? await open.mutateAsync({ flow: m.kind === "in" ? "hire" : "leave_job", subject: m.id, title: `${m.name} ${m.kind === "in" ? "입사" : "퇴사"}`, due: null });
      go(runPath(run), { replace });
    } catch (e) { toast.error("열지 못했어요", { description: (e as Error).message }); }
  };
  useEffect(() => { if (openId) void enter(openId, true); }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card>;
  if (!data) return <Skeleton className="h-64 rounded-3xl" />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <Button className="h-14 gap-2 rounded-2xl text-base font-bold" onClick={() => setForm("in")}><UserPlus className="h-5 w-5" />새 직원</Button>
        <Button variant="outline" className="h-14 gap-2 rounded-2xl text-base font-bold" onClick={() => setForm("out")}><UserMinus className="h-5 w-5" />그만두는 직원</Button>
      </div>
      <Card className="px-2 py-2 sm:px-2 sm:py-2">{!data.moves.length ? <p className="px-3 py-8 text-center text-sm text-muted-foreground [word-break:keep-all]">시작한 것이 없어요. 위 단추를 누르면 계약서·보험 신고·교육·계정까지 할 일을 날짜와 함께 차례로 보여 드려요.</p>
        : <ul>{data.moves.map((m) => <li key={m.id} className="flex items-center"><RowButton title={`${m.name} ${m.kind === "in" ? "입사" : "퇴사"}`} sub={`${ymd(m.on_date)} · ${m.left ? `${m.total}가지 중 ${m.left}가지 남음` : "다 했어요"}`} onClick={() => void enter(m.id)} right={<><Chip tone={m.left ? "amber" : "green"}>{m.left ? "하는 중" : "끝"}</Chip><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></>} />
          <MoreMenu className="w-11 shrink-0 border-0 bg-transparent" actions={[{ label: "할 일 모두 보기", onSelect: () => setAll(m.id) }, { label: "잘못 시작했어요 (그만두기)", onSelect: () => setStop(m) }]} /></li>)}</ul>}</Card>
      {form && <StartDialog kind={form} data={data} onClose={() => setForm(null)} onDone={(id) => { setForm(null); void enter(id); }} />}
      {all && <AllTasks id={all} onClose={() => setAll(null)} />}
      {stop && <ReasonDialog title={`${stop.name} ${stop.kind === "in" ? "입사" : "퇴사"} 순서를 그만둘까요?`} hint="적어 둔 할 일이 목록에서 빠져요. 이미 닫은 계정이나 서명한 서류는 그대로예요." label="까닭" button="그만두기" busy={cancel.isPending} onClose={() => setStop(null)} onSubmit={(r) => cancel.mutate({ p_id: stop.id, p_reason: r }, { onSuccess: () => setStop(null) })} />}
    </div>
  );
}

/** 끝낸 것까지 모두: 잘못 누른 것을 되돌리는 자리 */
function AllTasks({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: m } = useHrMove(id);
  return <DocDialog title={m ? `${m.name} ${m.kind === "in" ? "입사" : "퇴사"} 할 일` : "할 일"} onClose={onClose} saveLabel="닫기">{m ? <ul className="space-y-3">{m.tasks.map((t) => <TaskCard key={t.id} t={t} m={m} />)}</ul> : <Skeleton className="h-64 rounded-2xl" />}</DocDialog>;
}

function StartDialog({ kind, data, onClose, onDone }: { kind: "in" | "out"; data: HrPapers; onClose: () => void; onDone: (id: string) => void }) {
  const [id] = useState(() => crypto.randomUUID());
  const start = useDocCall<{ id: string; already?: boolean }>("start_hr_move");
  const [emp, setEmp] = useState(""), [on, setOn] = useState(todayKst()), [why, setWhy] = useState(""), [note, setNote] = useState("");
  const people = data.people.filter((p) => p.active), out = kind === "out", pick = (v: string) => { setEmp(v); const j = data.people.find((p) => p.id === v)?.join_date; if (!out && j) setOn(j); };
  const problems = [...(emp ? [] : ["직원을 골라 주세요"]), ...(on ? [] : ["날짜를 골라 주세요"]), ...(out && !why ? ["왜 그만두는지 골라 주세요"] : []), ...(hasResident(note) ? ["주민등록번호는 적지 마세요"] : [])];
  return (
    <DocDialog title={out ? "그만두는 직원" : "새 직원"} onClose={onClose} saving={start.isPending} blocked={problems} saveLabel="시작" onSave={() => start.mutate({ p: { id, kind, employee_id: emp, ...(out ? { last_day: on, reason_kind: why, reason: note } : { on_date: on }) } }, { onSuccess: (r) => { if (r.already) toast.info("이미 시작한 순서가 있어 이어서 열어요"); onDone(r.id); } })}>
      <Field label="직원"><select className={selectClass} value={emp} onChange={(e) => pick(e.target.value)}><option value="">직원 고르기</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      {!out && <Note>목록에 없으면 먼저 <Link to="/users" className="font-semibold underline underline-offset-4">사용자 관리</Link>에서 직원을 만들어 주세요.</Note>}
      <Field label={out ? "마지막으로 일하는 날" : "일 시작하는 날"} hint={out ? "퇴사일은 그다음 날로 계산해요" : undefined}><Input type="date" className="h-12 rounded-xl text-base" value={on} onChange={(e) => setOn(e.target.value)} /></Field>
      {out && <><div><p className="mb-1 text-sm font-medium">왜 그만두나요?</p><div className="flex flex-wrap gap-1.5">{LEAVE_REASONS.map((r) => <Pick key={r} on={why === r} onClick={() => setWhy(r)}>{r}</Pick>)}</div><p className="mt-1.5 text-xs text-muted-foreground">실업급여와 이어지니 본인과 맞춰 보고 사실대로 골라 주세요.</p></div>
        {why === "회사 사정" && <Note tone="warn">회사가 내보내는 경우는 미리 알리는 날과 글이 필요할 수 있어요. 먼저 노무사에게 물어봐 주세요.</Note>}
        <Field label="덧붙일 말 (안 적어도 돼요)"><Input className="h-11 rounded-xl" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></Field></>}
      <p className="text-xs text-muted-foreground [word-break:keep-all]">시작해도 아무것도 바로 바뀌지 않아요. 할 일이 날짜와 함께 생기고, 관리자의 아침 알림에도 나와요.</p>
    </DocDialog>
  );
}
