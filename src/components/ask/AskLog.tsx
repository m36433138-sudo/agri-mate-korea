import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { FilterPick, ShowMore } from "@/components/page/PageParts";
import { AnswerText } from "@/components/ask/AnswerText";
import { supabase } from "@/integrations/supabase/client";
import { pairLog, type LogEntry, type LogMsg } from "@/lib/ask";

type OldRow = { id: string; user_name: string | null; route: string | null; screen: string | null; question: string; answer: string | null; helpful: boolean | null; problems: string[] | null; created_at: string };
type Kind = "all" | "bad" | "fail";
const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

async function loadLog(): Promise<LogEntry[]> {
  const [now, old] = await Promise.all([
    supabase.from("ai_messages" as never).select("id, seq, chat_id, role, content, status, helpful, replaced, created_at, chat:ai_chats(user_name), sources:meta->sources, problems:meta->problems, screen:meta->>screen, route:meta->>route, error:meta->>error").order("seq", { ascending: false }).limit(600),
    supabase.from("help_questions" as never).select("id, user_name, route, screen, question, answer, helpful, problems, created_at").order("created_at", { ascending: false }).limit(200),
  ]);
  if (now.error && old.error) throw new Error(old.error.message);
  const before = ((old.data ?? []) as unknown as OldRow[]).map((r): LogEntry => ({
    id: r.id, at: r.created_at, who: r.user_name ?? "?", where: r.screen || r.route || "?", question: r.question, answer: r.answer ?? "", helpful: r.helpful, problems: r.problems ?? [], failed: false, sources: [], old: true,
  }));
  // 붙인 사진(meta.photos)은 무거워 빼고 읽는다
  const rows = ((now.data ?? []) as unknown as (LogMsg & Record<string, unknown>)[]).map(({ sources, problems, screen, route, error, ...r }) => ({ ...r, meta: { sources, problems, screen, route, error } }) as LogMsg);
  return [...pairLog(rows), ...before].sort((a, b) => b.at.localeCompare(a.at));
}

/** 관리자: 직원들이 무엇을 물었나. 자주 막히는 화면과 모자란 자료를 찾으려고 본다 (예전 「도우미」 질문도 같이) */
export default function AskLog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [kind, setKind] = useState<Kind>("all"), [openId, setOpenId] = useState<string | null>(null), [shown, setShown] = useState(100);
  const { data = [], isLoading, error } = useQuery({ queryKey: ["ask", "log"], enabled: open, queryFn: loadLog });
  const rows = data.filter((r) => kind === "all" || (kind === "bad" ? r.helpful === false : r.failed));
  const count = new Map<string, number>();
  for (const r of data) count.set(r.where, (count.get(r.where) ?? 0) + 1);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] flex-col sm:max-w-2xl" aria-describedby={undefined}>
        <DialogTitle>직원들이 물어본 것</DialogTitle>
        <p className="-mt-2 text-[13px] text-muted-foreground">자주 막히는 화면과 답이 모자란 것을 찾아 고쳐요. 본인이 지운 대화는 안 보여요.</p>
        {top.length > 0 && <div className="flex flex-wrap gap-1.5" aria-label="많이 물은 화면">{top.map(([k, n]) => <span key={k} className="rounded-full bg-muted px-2.5 py-0.5 text-xs">{k} <b>{n}</b></span>)}</div>}
        <FilterPick<Kind> label="볼 질문" value={kind} onChange={setKind} options={[{ value: "all", label: "모두" }, { value: "bad", label: "도움 안 됐어요" }, { value: "fail", label: "답 못 함" }]} />
        <div className="min-h-0 flex-1 divide-y overflow-y-auto rounded-2xl border">
          {error ? <p className="p-4 text-sm text-destructive">질문을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>
            : isLoading ? <p className="p-4 text-sm text-muted-foreground">불러오는 중…</p>
            : !rows.length ? <p className="p-4 text-sm text-muted-foreground">해당하는 질문이 없어요.</p>
            : rows.slice(0, shown).map((r) => (
              <div key={r.id}>
                <button type="button" aria-expanded={openId === r.id} className="w-full px-3 py-2.5 text-left hover:bg-muted/40" onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="shrink-0 tabular-nums">{when(r.at)}</span><b className="shrink-0 font-semibold text-foreground">{r.who}</b><span className="min-w-0 flex-1 truncate">{r.where}{r.old ? " · 예전 도우미" : ""}</span>
                    {r.failed && <span className="shrink-0 text-rose-600 dark:text-rose-400">답 못 함</span>}
                    {r.helpful === true && <ThumbsUp className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-label="도움 됐어요" />}
                    {r.helpful === false && <ThumbsDown className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-label="도움 안 됐어요" />}
                  </span>
                  <span className="mt-0.5 block text-sm font-medium">{r.question}</span>
                </button>
                {openId === r.id && (
                  <div className="space-y-1.5 px-3 pb-3">
                    {r.problems.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">저장 막힘: {r.problems.join(" · ")}</p>}
                    <div className="rounded-xl bg-muted/60 px-3 py-2.5">{r.answer ? <AnswerText text={r.answer} sources={r.sources} onLeave={() => onOpenChange(false)} /> : <p className="text-sm text-muted-foreground">남은 답이 없어요.</p>}</div>
                  </div>
                )}
              </div>
            ))}
          {rows.length > shown && <div className="p-3"><ShowMore total={rows.length} shown={shown} onMore={() => setShown((n) => n + 100)} /></div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
