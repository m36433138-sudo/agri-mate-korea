import { confirmAction } from "@/components/ui/confirmAction";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ReasonDialog } from "@/components/flow/ReasonDialog";
import { Chip, Note, Src } from "@/components/docs/DocParts";
import { useDocCall } from "@/components/docs/docsData";
import { ymd, type HrMove, type HrTask } from "@/lib/documents";
import { withBack, type FlowRun } from "@/lib/flows";

/** 할 일마다 여는 화면 */
const goOf = (t: HrTask, m: HrMove): { label: string; url: string } | null => {
  const e = m.employee_id, sign = (k: string) => `/documents?tab=sign&new=${k}&employee=${e}`;
  switch (t.key) {
    case "info": return { label: "인사카드 열기", url: `/hr?person=${e}` };
    case "labor": case "consent_staff": case "consent_finger": case "secrecy": case "return_items": return { label: "쓰고 서명받기", url: sign(t.key) };
    case "license": return { label: "사진 올리기", url: `/documents?up=license&employee=${e}` };
    case "letter": return { label: "사직서 올리기", url: `/documents?up=roster&employee=${e}` };
    case "safety": return { label: "교육 적기", url: `/hr?tab=safety&new=${encodeURIComponent("채용 때")}` };
    case "account": return { label: "계정 만들기", url: "/users" };
    case "work": return { label: "작업현황판 열기", url: "/dashboard/operations" };
    case "finger_up": return { label: "지문 올리기", url: "/hr?tab=fingerprint" };
    default: return null;
  }
};
/** 끝냄 단추에 적는 말: 할 일 → 단계 → 그 밖 */
const FINISH: Record<string, string> = { insurance: "신고했어요", keep: "봤어요", info: "다 확인했어요", account: "이미 있어요", work: "다 넘겼어요", finger_up: "다 올렸어요", safety: "다른 곳에 적었어요" };

/** 입사·퇴사 할 일 하나 */
export function TaskCard({ t, m, run }: { t: HrTask; m: HrMove; run?: FlowRun }) {
  const set = useDocCall("set_hr_task"), acc = useDocCall<{ active: boolean; admin_left?: boolean }>("close_hr_account");
  const [on, setOn] = useState(m.today), [note, setNote] = useState(""), [skip, setSkip] = useState(false);
  const go = goOf(t, m), late = !t.done && t.due_on && t.due_on < m.today, busy = set.isPending || acc.isPending, isAccount = t.key === "account_off";
  const w = t.key === "work" ? (t.more as { board: number; visits: number; tasks: number } | null) : null, adminLeft = isAccount && t.more === true;
  const more = t.key === "info" && Array.isArray(t.more) ? (t.more as string[]) : w ? [w.board && `작업현황판 ${w.board}건`, w.visits && `방문수리 ${w.visits}건`, w.tasks && `업무 메모 ${w.tasks}건`].filter((x): x is string => !!x) : [];
  // 서명·교육·인사카드는 전산이 스스로 확인한다. 종이로 했을 때만 사람이 누른다
  const dated = ["insurance", "settle"].includes(t.step) || ["pay_paper", "bank_copy", "finger_off", "letter"].includes(t.key);
  return (
    <li className="rounded-2xl border p-4">
      <div className="flex items-start gap-2"><p className="min-w-0 flex-1 text-base font-bold [word-break:keep-all]">{t.title}</p><Chip tone={t.done ? "green" : late ? "red" : t.required ? "amber" : "gray"}>{t.done ? (t.status === "해당 없음" ? "해당 없음" : "끝") : late ? "날짜 지남" : t.required ? "할 일" : "있으면"}</Chip></div>
      {t.hint && !t.done && <p className="mt-1 text-sm leading-relaxed text-muted-foreground [word-break:keep-all]">{t.hint}</p>}
      {!t.done && t.due_on && <p className="mt-1 text-sm font-medium">{ymd(t.due_on)}까지</p>}
      {(t.basis || t.checked) && <p className="mt-1 text-xs text-muted-foreground [word-break:keep-all]">{[t.basis, t.checked].filter(Boolean).join(" · ")} <Src url={t.source_url} /></p>}
      {more.length > 0 && !t.done && <ul className="mt-2 rounded-xl bg-foreground/[0.04] px-3 py-2 text-sm">{more.map((x, i) => <li key={i}>· {x}</li>)}</ul>}
      {adminLeft && <Note tone="warn" className="mt-2">관리자 계정이에요. {m.active ? "계정을 닫은 뒤 " : "계정은 닫았지만 관리자 역할이 남아 계속 들어올 수 있어요. "}<Link to={run ? withBack("/users", run) : "/users"} className="font-semibold underline underline-offset-4">사용자 관리</Link>에서 역할을 직원으로 바꿔 주세요.</Note>}
      {t.done ? (
        <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><Check className="h-4 w-4 shrink-0 text-emerald-600" /><span className="min-w-0 flex-1 [word-break:keep-all]">{t.status === "할 일" ? "전산에서 확인했어요" : [t.done_on && ymd(t.done_on), t.done_by_name, t.note].filter(Boolean).join(" · ")}</span>
          {isAccount ? <Button variant="ghost" className="h-10" disabled={busy} onClick={() => acc.mutate({ p_move: m.id, p_open: true })}>다시 열기</Button> : t.status !== "할 일" && <Button variant="ghost" className="h-10" disabled={busy} onClick={() => set.mutate({ p_id: t.id, p_status: "할 일" })}>되돌리기</Button>}</div>
      ) : isAccount ? (m.active &&
        <Button variant="destructive" className="mt-3 h-12 w-full rounded-xl text-[15px] font-bold" disabled={busy} onClick={async () => { if (await confirmAction(`${m.name} 님의 전산 계정을 닫을까요? 바로 전산에 못 들어와요.`, "discard")) acc.mutate({ p_move: m.id, p_open: false }); }}>전산 계정 닫기</Button>
      ) : (
        <div className="mt-3 space-y-2">
          {go && <Button asChild className="h-12 w-full gap-1.5 rounded-xl text-[15px] font-bold"><Link to={run ? withBack(go.url, run) : go.url}>{go.label}<ExternalLink className="h-4 w-4" /></Link></Button>}
          {dated && <div className="grid grid-cols-[9.5rem_1fr] gap-2"><Input type="date" aria-label="한 날" className="h-11 rounded-xl" value={on} max={m.today} onChange={(e) => setOn(e.target.value)} /><Input aria-label="메모" className="h-11 rounded-xl" placeholder="메모 (금액 말고)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></div>}
          <div className="flex gap-2"><Button variant={go ? "outline" : "default"} className="h-11 flex-1 rounded-xl" disabled={busy} onClick={() => set.mutate({ p_id: t.id, p_status: "끝", p_done_on: dated ? on || null : null, p_note: note || null })}>{FINISH[t.key] ?? FINISH[t.step] ?? (go ? "종이로 했어요" : "끝냈어요")}</Button>
            {t.key !== "keep" && <Button variant="ghost" className="h-11 rounded-xl" disabled={busy} onClick={() => setSkip(true)}>해당 없음</Button>}</div>
        </div>
      )}
      {skip && <ReasonDialog title={`「${t.title}」을 안 해도 되나요?`} hint={t.key === "consent_finger" ? "지문 대신 무엇으로 출퇴근을 남길지 적어 주세요 (예: 종이 출근부)." : "나중에 되돌릴 수 있어요."} label="까닭" button="해당 없음" busy={busy} onClose={() => setSkip(false)} onSubmit={(r) => set.mutate({ p_id: t.id, p_status: "해당 없음", p_note: r }, { onSuccess: () => setSkip(false) })} />}
    </li>
  );
}
