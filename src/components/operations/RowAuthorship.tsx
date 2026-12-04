import { useMemo, useState } from "react";
import { ChevronDown, History, UserRound } from "lucide-react";
import type { SheetRow } from "@/types/operations";
import { useRowHistory } from "@/lib/audit";
import { useWhoName } from "@/components/audit/ChangeHistory";
import { useMe } from "@/hooks/useMyAttendance";
import { OP_KIND_STYLE, opChangeLines, opLogKind, opWhen, restoredIds, type OpLogEntry } from "@/lib/operationLog";
import { cn } from "@/lib/utils";

/**
 * 수정 창 아래 「누가 올리고 고쳤나」: 입력자는 저장할 때 DB가 자동으로 적고(직접 쓰지 않음),
 * 마지막으로 고친 사람과 이 작업의 변경 기록(누가 언제 무엇을)을 보여 준다.
 */
export function RowAuthorship({ row }: { row: SheetRow | null }) {
  const { data: me } = useMe();
  const who = useWhoName();
  const [open, setOpen] = useState(false);
  const { data: history = [], isLoading } = useRowHistory("operation_rows", row?._id, !!row?._id);
  const restored = useMemo(() => restoredIds(history), [history]);

  if (!row) {
    return (
      <div className="rounded-2xl border border-border/70 bg-muted/40 px-3.5 py-3 text-sm flex items-center gap-2">
        <UserRound className="h-4 w-4 text-muted-foreground shrink-0" />
        <span><b>올린 사람</b> {me?.name ?? "나"} <span className="text-muted-foreground">· 저장하면 자동으로 적혀요</span></span>
      </div>
    );
  }

  const born = [...history].reverse().find((e) => e.action === "등록");
  const writer = row.입력자?.trim() || (born ? who(born.user_id) : "");
  const writerText = writer === "구글시트" ? "구글시트 (시트에서 가져온 작업)" : writer || "기록 없음";
  const bornAt = row._createdAt ?? born?.at;
  const lastEdit = history.find((e) => e.action === "수정");

  return (
    <div className="rounded-2xl border border-border/70 bg-muted/40 text-sm">
      <dl className="px-3.5 py-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
        <dt className="text-muted-foreground">올린 사람</dt>
        <dd className="min-w-0"><b>{writerText}</b>{bornAt && writer && <span className="text-muted-foreground"> · {opWhen(bornAt)}</span>}</dd>
        <dt className="text-muted-foreground">마지막 수정</dt>
        <dd className="min-w-0">
          {isLoading ? <span className="text-muted-foreground">불러오는 중…</span>
            : lastEdit ? <><b>{who(lastEdit.user_id)}</b><span className="text-muted-foreground"> · {opWhen(lastEdit.at)}</span></>
            : <span className="text-muted-foreground">고친 기록 없음</span>}
        </dd>
      </dl>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-3.5 py-2.5 border-t border-border/60 text-left"
      >
        <History className="h-4 w-4 text-muted-foreground" />
        <span className="font-semibold flex-1">변경 기록 {history.length > 0 && <span className="text-muted-foreground font-normal">{history.length}건</span>}</span>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        history.length === 0 ? (
          <p className="px-3.5 pb-3 text-xs text-muted-foreground">기록이 없어요. 변경 기록이 생기기 전에 만든 작업은 그 뒤에 바뀐 것부터 남아요.</p>
        ) : (
          <ul className="border-t border-border/60 divide-y divide-border/60">
            {history.map((e) => {
              const kind = opLogKind({ ...e, moved_to_onsite: false } as OpLogEntry, restored);
              const lines = opChangeLines(e);
              return (
                <li key={e.id} className="px-3.5 py-2.5 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", OP_KIND_STYLE[kind])}>{kind}</span>
                    <b>{who(e.user_id)}</b>
                    <span className="text-xs text-muted-foreground ml-auto">{opWhen(e.at)}</span>
                  </div>
                  {lines.length > 0 && (
                    <ul className="text-xs text-muted-foreground space-y-0.5">
                      {lines.slice(0, 8).map((l, i) => <li key={i} className="break-words">{l}</li>)}
                      {lines.length > 8 && <li>…외 {lines.length - 8}칸</li>}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )
      )}
    </div>
  );
}
