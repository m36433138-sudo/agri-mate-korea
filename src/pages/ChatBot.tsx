import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Gauge, History, ListChecks, Sparkles, SquarePen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page/PageParts";
import { MoreMenu } from "@/components/page/MoreMenu";
import { AskBox } from "@/components/ask/AskBox";
import { AskThread } from "@/components/ask/AskThread";
import { ChatHistory } from "@/components/ask/ChatHistory";
import { useUserRole } from "@/hooks/useUserRole";
import { useMe } from "@/hooks/useMyAttendance";
import { exampleQuestions } from "@/lib/ask";
import { askQuestion, askStop, newChat, openChat, useAsk } from "@/lib/askStore";
import { lazyWithRetry } from "@/lib/lazyWithRetry";

const AskLog = lazyWithRetry(() => import("@/components/ask/AskLog"));
const ASK_NOTE = "AI가 전산을 찾아보고 답해요. 돈·재고는 화면에서 한 번 더 보세요. 물어본 것은 관리자도 볼 수 있어요.";

/**
 * 물어보기 전체 화면. 홈·옆 창과 같은 대화를 본다.
 * ?c=<대화> 그 대화를 열고, ?q=<글> 묻는 칸에 채우기만 한다 (보내기는 사람이 누른다).
 */
export default function ChatBot() {
  const { isAdmin, hasPermission, permissions } = useUserRole();
  const { data: me } = useMe();
  const { chat, msgs, busy, loading, problem } = useAsk();
  const [params, setParams] = useSearchParams();
  const [draft, setDraft] = useState(() => params.get("q") ?? "");
  const [listOpen, setListOpen] = useState(false), [logOpen, setLogOpen] = useState(false);
  const wanted = params.get("c"), q = params.get("q");

  // 주소의 대화를 연다
  useEffect(() => { if (wanted) void openChat(wanted); }, [wanted]);
  // ?q= 는 칸에 채운 뒤 주소에서 지운다 (이미 이 화면에 있을 때 눌러도 채워진다)
  useEffect(() => {
    if (q == null) return;
    setDraft(q); newChat();
    setParams((p) => { const n = new URLSearchParams(p); n.delete("q"); n.delete("c"); return n; }, { replace: true });
  }, [q, setParams]);
  // 대화가 생기면 주소에 적어 둔다: 새로고침해도, 뒤로 왔을 때도 그 대화가 보인다. 주소가 앞서 있으면(여는 중) 건드리지 않는다
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const id = chat?.id ?? null;
    if (id === shown.current) return;
    shown.current = id;
    if (id && id !== wanted) setParams((p) => { const n = new URLSearchParams(p); n.set("c", id); return n; }, { replace: true });
  }, [chat?.id, wanted, setParams]);

  const examples = useMemo(() => exampleQuestions(me?.team, isAdmin, hasPermission, 6), [me?.team, isAdmin, permissions]); // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = () => { newChat(); shown.current = null; setListOpen(false); setDraft(""); setParams({}, { replace: true }); };
  const open = (id: string) => { setListOpen(false); setParams({ c: id }); void openChat(id); };
  const history = <ChatHistory active={chat?.id ?? null} onOpen={open} onDeleted={(id) => { if (wanted === id) fresh(); }} />;
  const round = "h-11 w-11 shrink-0 rounded-xl bg-card p-0";

  return (
    // Layout 의 여백을 지우고 화면을 꽉 채운다: 머리 막대 56px, 휴대폰은 아래 탭 56px
    <div className="-mx-4 -mb-24 -mt-5 flex h-[calc(100dvh-112px-var(--sat)-var(--sab))] sm:-mx-6 sm:-mt-8 md:-mb-8 md:h-[calc(100dvh-56px-var(--sat))] lg:-mx-8">
      <aside className="hidden w-72 shrink-0 flex-col border-r pt-4 lg:flex">
        <div className="px-3 pb-3"><Button variant="outline" className="h-11 w-full justify-start gap-2 rounded-xl bg-card" onClick={fresh}><SquarePen className="h-4 w-4" /> 새 대화</Button></div>
        <div className="min-h-0 flex-1">{history}</div>
      </aside>
      <section aria-label="대화" className="flex min-w-0 flex-1 flex-col">
        <PageHeader className="border-b px-4 py-2.5 sm:px-6" title="물어보기" actions={<>
          <Button variant="outline" className={`${round} lg:hidden`} aria-label="지난 대화" title="지난 대화" onClick={() => setListOpen(true)}><History className="h-5 w-5" /></Button>
          <Button variant="outline" className={`${round} lg:hidden`} aria-label="새 대화" title="새 대화" onClick={fresh}><SquarePen className="h-5 w-5" /></Button>
          <MoreMenu actions={[isAdmin && { label: "직원들이 물어본 것", icon: ListChecks, onSelect: () => setLogOpen(true) }, isAdmin && { label: "AI 사용량·한도", icon: Gauge, to: "/ai-usage" }]} />
        </>} />
        {loading ? <div className="mx-auto w-full max-w-3xl flex-1 space-y-3 px-4 py-6"><Skeleton className="ml-auto h-11 w-3/5 rounded-3xl" /><Skeleton className="h-32 rounded-2xl" /></div>
          : problem ? <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center"><p className="text-sm text-muted-foreground">{problem}</p><Button variant="outline" className="h-11 rounded-xl" onClick={fresh}>새로 물어보기</Button></div>
          : (
            <AskThread msgs={msgs} busy={busy} inner="mx-auto max-w-3xl sm:px-6" head={
              <div className="pt-[4vh] sm:pt-[10vh]">
                <Sparkles className="mb-3 h-8 w-8 text-primary" aria-hidden />
                <h2 className="text-xl font-bold sm:text-2xl">{me?.name ? `${me.name} 님, ` : ""}무엇을 찾아 드릴까요?</h2>
                <p className="mt-1.5 text-sm text-muted-foreground [word-break:keep-all]">재고, 고객, 수리, 고장, 일정, 전산 쓰는 법까지 말하듯 물어보세요. 사진을 붙여도 돼요.</p>
                <ul className="mt-5 grid gap-2 sm:grid-cols-2">
                  {examples.map((e) => <li key={e}><button type="button" onClick={() => askQuestion(e)} className="min-h-12 w-full rounded-2xl border bg-card px-4 py-2.5 text-left text-[15px] font-medium hover:bg-muted [word-break:keep-all]">{e}</button></li>)}
                </ul>
              </div>
            } />
          )}
        <div className="border-t px-3 pb-2.5 pt-2.5 sm:px-6 sm:pb-4">
          <div className="mx-auto max-w-3xl">
            <AskBox value={draft} onChange={setDraft} busy={busy} disabled={loading} onStop={askStop} autoFocus
              onSend={(t, photos) => { setDraft(""); askQuestion(t, { photos }); }} placeholder={msgs.length ? "이어서 물어보세요" : "무엇이든 물어보세요"} />
            <p className="mt-1.5 px-2 text-center text-[11px] leading-snug text-muted-foreground [word-break:keep-all] sm:text-xs">{ASK_NOTE}</p>
          </div>
        </div>
      </section>
      <Sheet open={listOpen} onOpenChange={setListOpen}>
        <SheetContent side="left" onOpenAutoFocus={(e) => e.preventDefault()} className="flex w-[86vw] flex-col gap-0 p-0 pb-[var(--sab)] pt-[calc(var(--sat)+0.75rem)] sm:max-w-sm">
          <SheetTitle className="flex h-10 items-center px-4 text-lg">지난 대화</SheetTitle>
          <SheetDescription className="sr-only">전에 물어본 대화를 골라 이어서 물을 수 있어요</SheetDescription>
          <div className="min-h-0 flex-1 pt-3">{history}</div>
        </SheetContent>
      </Sheet>
      {isAdmin && logOpen && <Suspense fallback={null}><AskLog open onOpenChange={setLogOpen} /></Suspense>}
    </div>
  );
}
