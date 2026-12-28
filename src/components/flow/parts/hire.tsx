import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DocDialog, Note } from "@/components/docs/DocParts";
import { useHrMove } from "@/components/docs/docsData";
import { TaskCard } from "@/components/hr/TaskCard";
import { ymd } from "@/lib/documents";
import type { FlowPartProps, FlowParts } from "./index";

/** 새 직원 · 그만두는 직원: 단계마다 그 단계의 할 일을 연다 */
function Tasks({ run, row, onDone }: FlowPartProps) {
  const { data: m, error } = useHrMove(run.subject), [all, setAll] = useState(false);
  return (
    <DocDialog title={`${m?.name ?? ""} ${TITLE[row.key] ?? ""}`.trim()} onClose={onDone} onSave={onDone} saveLabel="닫기">
      {error ? <p className="text-sm text-destructive">{(error as Error).message}</p> : !m ? <Skeleton className="h-48 rounded-2xl" /> : <>
        {row.key === "reason" && <Note>마지막 일한 날 {ymd(m.last_day)} · 퇴사일 {ymd(m.on_date)} · {m.reason_kind}{m.reason && ` (${m.reason})`}. 틀리면 「입사·퇴사」에서 그만두고 다시 시작해 주세요.</Note>}
        {row.key === "keep" && <Note tone="good">근로자명부·계약서·동의서는 {ymd(m.keep_until)}까지 보관해요. 그날이 지나도 저절로 지워지지 않고, 「개인정보 정리」에서 골라 지워요.</Note>}
        <ul className="space-y-3">{m.tasks.filter((t) => all || t.step === row.key).map((t) => <TaskCard key={t.id} t={t} m={m} run={run} />)}</ul>
        {!all && <Button variant="ghost" className="h-11 w-full rounded-xl" onClick={() => setAll(true)}>다른 단계 할 일도 보기</Button>}
      </>}
    </DocDialog>
  );
}
const TITLE: Record<string, string> = { info: "기본 정보", contract: "계약서", papers: "받을 서류", insurance: "신고", start: "교육과 계정", reason: "퇴사일과 사유", handover: "남은 일", close: "계정·물건", settle: "마지막 정산", keep: "서류 보관" };

const action = Object.fromEntries(Object.keys(TITLE).map((k) => [k, Tasks]));
export default { action } satisfies FlowParts;
