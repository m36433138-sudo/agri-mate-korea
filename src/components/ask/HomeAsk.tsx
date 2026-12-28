import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, History, Sparkles } from "lucide-react";
import { AskBox } from "@/components/ask/AskBox";
import { useRecentChats } from "@/components/ask/useAskHistory";
import { ScrollRow } from "@/components/page/ScrollRow";
import { useMe } from "@/hooks/useMyAttendance";
import { useUserRole } from "@/hooks/useUserRole";
import { exampleQuestions } from "@/lib/ask";
import { askQuestion, newChat, type AskPhoto } from "@/lib/askStore";

/**
 * 홈 맨 위 묻는 칸: 적거나 예시를 누르면 바로 대화 화면이 열리고 답이 흘러나온다.
 * 아래의 급한 알림과 「무엇을 하시겠어요?」가 첫 화면에 남도록 예시는 한 줄, 최근 질문은 두 줄만 보인다.
 */
export function HomeAsk() {
  const navigate = useNavigate();
  const { isAdmin, isEmployee, hasPermission, permissions } = useUserRole();
  const { data: me } = useMe();
  const { data: recent = [], isLoading } = useRecentChats(2, isAdmin || isEmployee);
  const [text, setText] = useState("");
  const examples = useMemo(() => exampleQuestions(me?.team, isAdmin, hasPermission, 5), [me?.team, isAdmin, permissions]); // eslint-disable-line react-hooks/exhaustive-deps
  const ask = (q: string, photos: AskPhoto[] = []) => { newChat(); askQuestion(q, { photos }); navigate("/chat"); };
  return (
    <section aria-label="무엇이든 물어보세요" className="rounded-3xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-3 card-shadow sm:p-5">
      <h2 className="mb-2.5 hidden items-center gap-2 px-1 text-lg font-bold sm:flex"><Sparkles className="h-5 w-5 text-primary" aria-hidden /> AI가 전산을 찾아보고 답해요</h2>
      <AskBox value={text} onChange={setText} onSend={ask} placeholder="무엇이든 물어보세요" />
      <ScrollRow activeKey="" className="mt-2 gap-1.5" aria-label="예시 질문">
        {examples.map((e) => <button key={e} type="button" onClick={() => ask(e)} className="h-9 shrink-0 rounded-full border bg-background/70 px-3 text-[13px] font-medium hover:bg-muted">{e}</button>)}
      </ScrollRow>
      {!isLoading && !recent.length && <p className="mt-2 px-1.5 text-xs text-muted-foreground">물어본 것은 관리자도 볼 수 있어요</p>}
      {recent.length > 0 && (
        <div className="mt-1.5 flex items-center border-t border-border/60 pt-1.5">
          <ul className="min-w-0 flex-1 sm:flex sm:gap-4" aria-label="최근에 물어본 것">
            {recent.map((c) => (
              <li key={c.id} className="min-w-0 sm:max-w-[45%]">
                <Link to={`/chat?c=${c.id}`} className="flex h-9 min-w-0 items-center gap-2 rounded-lg px-1.5 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground"><History className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{c.title}</span></Link>
              </li>
            ))}
          </ul>
          <Link to="/chat" aria-label="지난 대화 모두 보기" className="flex h-9 shrink-0 items-center gap-0.5 rounded-lg px-1.5 text-[13px] font-semibold text-primary hover:underline">지난 대화 <ChevronRight className="h-4 w-4" /></Link>
        </div>
      )}
    </section>
  );
}
