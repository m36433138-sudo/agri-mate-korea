import { Suspense, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useUserRole } from "@/hooks/useUserRole";
import { HELP_EVENT, readScreen, type HelpOpenDetail, type ScreenCtx } from "@/lib/helpContext";
import { askState, newChat } from "@/lib/askStore";
import { lazyWithRetry } from "@/lib/lazyWithRetry";

// 창 안은 처음 열 때 불러온다 (첫 화면을 가볍게)
const AskSide = lazyWithRetry(() => import("@/components/ask/AskSide"));

/** 창이 아니라 화면 전체가 입력 칸인 곳 */
const EDITORS = /^\/quotes\/(?!products|companies)[^/]+/;
/** 이만큼 지난 대화는 이어 붙이지 않고 새로 시작한다 (지난 대화에 남아 있다) */
const KEEP_MS = 30 * 60_000;
type Opened = { key: number; ctx: ScreenCtx; stay: boolean; question: string | null };

/**
 * 어느 화면에서든(머리 막대 「물어보기」, 입력 창 위 「?」) 옆에서 열리는 물어보기.
 * 여는 순간의 화면(열린 창의 칸·값·눌리지 않는 버튼, 저장 막힘 이유)을 읽어 같이 보낸다. 개인정보는 가린다.
 */
export function HelpAssistant() {
  const { pathname } = useLocation();
  const { isAdmin, isEmployee } = useUserRole();
  const staff = isAdmin || isEmployee;
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<Opened | null>(null);
  useEffect(() => {
    const onOpen = (ev: Event) => {
      const d = ((ev as CustomEvent<HelpOpenDetail>).detail ?? {}) as HelpOpenDetail;
      const over = !!document.querySelector('[role="dialog"][data-state="open"]:not([data-help-panel])');
      // 이미 큰 물어보기 화면이면 그 칸으로
      if (pathname === "/chat" && !over) { document.querySelector<HTMLTextAreaElement>("main textarea")?.focus(); return; }
      const s = askState();
      if (!s.busy && s.msgs.length && Date.now() - s.lastAt > KEEP_MS) newChat();
      setAt({ key: Date.now(), ctx: readScreen(pathname, d), stay: over || EDITORS.test(pathname), question: d.question ?? null });
      setOpen(true);
    };
    window.addEventListener(HELP_EVENT, onOpen);
    return () => window.removeEventListener(HELP_EVENT, onOpen);
  }, [pathname]);
  // 뒤로 가기로 화면이 바뀌면 그 화면 이야기가 아니므로 닫는다
  useEffect(() => { setOpen(false); }, [pathname]);

  if (!staff) return null;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="right" data-help-panel aria-describedby={undefined} className="flex w-full flex-col gap-0 p-0 pb-[var(--sab)] pt-[var(--sat)] sm:max-w-lg [&>[data-sheet-close]]:hidden"
        onOpenAutoFocus={(e) => e.preventDefault()}>
        {at && (
          <Suspense fallback={<><SheetTitle className="sr-only">물어보기</SheetTitle><div className="grid flex-1 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div></>}>
            <AskSide key={at.key} ctx={at.ctx} stay={at.stay} question={at.question} onClose={() => setOpen(false)} />
          </Suspense>
        )}
      </SheetContent>
    </Sheet>
  );
}
