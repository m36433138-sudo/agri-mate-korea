import { createRoot } from "react-dom/client";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "./alert-dialog";
import { buttonVariants } from "./button";
import { cn } from "@/lib/utils";

let asking = false;

/** 묻는 글은 호출한 화면에서 그대로 받는다. 확인을 직접 누른 경우만 true. */
export function confirmAction(message: string, action: "confirm" | "delete" | "discard" = "confirm"): Promise<boolean> {
  if (asking) return Promise.resolve(false);
  asking = true;
  const previous = document.activeElement;
  // AlertDialog는 body에 포털로 뜬다. 행 메뉴가 먼저 닫혀도 대답을 기다린다.
  const root = createRoot(document.createElement("div"));
  return new Promise((resolve) => {
    let done = false;
    const cancel = () => finish(false);
    function finish(ok: boolean) {
      if (done) return;
      done = true;
      window.removeEventListener("popstate", cancel);
      queueMicrotask(() => {
        root.unmount();
        asking = false;
        if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
        resolve(ok);
      });
    }
    window.addEventListener("popstate", cancel);
    root.render(
      <AlertDialog open onOpenChange={(open) => { if (!open) cancel(); }}>
        <AlertDialogContent
          className="w-[calc(100%-2rem)] max-w-md grid-rows-[auto_minmax(0,1fr)_auto] rounded-2xl p-5 sm:rounded-2xl"
          style={{ top: "calc((100dvh + var(--sat) - var(--sab)) / 2)", maxHeight: "calc(100dvh - var(--sat) - var(--sab) - 2rem)" }}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <AlertDialogTitle>{action === "delete" ? "삭제 확인" : "확인"}</AlertDialogTitle>
          <AlertDialogDescription className="min-h-0 overflow-y-auto whitespace-pre-wrap text-base leading-relaxed text-foreground [word-break:keep-all] [overflow-wrap:anywhere]">
            {message}
          </AlertDialogDescription>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <AlertDialogCancel className="mt-0 h-12 rounded-xl text-base">취소</AlertDialogCancel>
            <AlertDialogAction
              className={cn(buttonVariants({ variant: action === "confirm" ? "default" : "destructive" }), "h-12 rounded-xl text-base")}
              onClick={() => finish(true)}
            >{action === "delete" ? "지우기" : "확인"}</AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>,
    );
  });
}
