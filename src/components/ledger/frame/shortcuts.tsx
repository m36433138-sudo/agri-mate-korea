import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * 회계 화면의 단축키. 브라우저가 이미 쓰는 키(F1 도움말, F3 찾기, F5 새로 고침, F6 주소창, F7, F11, F12)는 피했다.
 * 화면마다 뜻이 같아야 하므로 새 키는 여기에 더한다.
 */
export const BOOK_KEYS = {
  find: { keys: "F2", also: "/", label: "찾기" },
  excel: { keys: "F4", label: "엑셀" },
  print: { keys: "F9", label: "인쇄" },
  prev: { keys: "[", label: "앞 기간" },
  next: { keys: "]", label: "다음 기간" },
  save: { keys: "Ctrl+S", label: "저장" },
  submit: { keys: "Ctrl+Enter", label: "승인 올리기" },
  newRow: { keys: "Ctrl+I", label: "줄 넣기" },
  copyRow: { keys: "Ctrl+D", label: "줄 복사" },
  dropRow: { keys: "Ctrl+Backspace", label: "줄 지우기" },
  fill: { keys: "F8", label: "차액 채우기" },
  open: { keys: "Enter", label: "열기" },
  move: { keys: "↑↓", label: "줄 옮기기" },
  help: { keys: "F2", label: "코드도움" },
  insRow: { keys: "Ctrl+Insert", label: "줄 넣기" },
  delRow: { keys: "Ctrl+Delete", label: "줄 지우기" },
  zeros: { keys: "+", label: "000" },
  check: { keys: "Space", label: "줄 고르기" },
  nextCell: { keys: "Enter", label: "다음 칸" },
  cancel: { keys: "Esc", label: "취소" },
  menu: { keys: "M", label: "전체메뉴" },
} as const;
export type KeyHintItem = { keys: string; also?: string; label: string };

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
/** 누른 키를 「Ctrl+S」 「F2」 「/」 꼴로. Mac 의 ⌘ 도 Ctrl 로 친다 */
export function keyName(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): string {
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return `${e.ctrlKey || e.metaKey ? "Ctrl+" : ""}${e.altKey ? "Alt+" : ""}${e.shiftKey && k.length > 1 ? "Shift+" : ""}${k}`;
}
/**
 * 화면 단축키 걸기: useBookKeys({ F2: focusSearch, "/": focusSearch, "Ctrl+S": save }).
 * 글자 키(/, [, ] …)는 글을 적는 중에는 끼어들지 않는다. F 키와 Ctrl 조합은 적는 중에도 듣는다.
 * 다른 창(대화 상자)이 떠 있으면 그 창 밖의 화면은 듣지 않는다. 함수가 false 를 돌려주면 브라우저 기본 동작을 막지 않는다.
 * @param scope 대화 상자 안에서 쓸 때 그 상자의 ref (그 안에서 누른 키만 듣는다)
 */
export function useBookKeys(map: Record<string, ((e: KeyboardEvent) => void | boolean) | undefined | false>, on = true, scope?: { current: HTMLElement | null }) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!on) return;
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const name = keyName(e), run = ref.current[name];
      if (!run) return;
      if (name.length === 1 && typing(e.target)) return;
      const t = e.target instanceof Element ? e.target : null;
      if (scope ? !scope.current || !t || !scope.current.contains(t) : !!(t?.closest("[role=dialog],[role=alertdialog],[role=listbox],[role=menu]") || document.querySelector("[role=dialog][data-state=open],[role=alertdialog][data-state=open]"))) return;
      if (run(e) !== false) e.preventDefault();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [on, scope]);
}

export function Kbd({ children, className }: { children: string; className?: string }) {
  return <kbd className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded border border-b-2 bg-muted/60 px-1 font-sans text-[11px] font-medium leading-none text-muted-foreground", className)}>{children}</kbd>;
}
/** 단축키 안내 한 줄. 자판이 없는 휴대폰에서는 감춘다 */
export function KeyHint({ items, className }: { items: KeyHintItem[]; className?: string }) {
  if (!items.length) return null;
  return (
    <ul aria-label="단축키" className={cn("hidden flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground md:flex print:hidden", className)}>
      {items.map((k) => <li key={k.keys + k.label} className="flex items-center gap-1"><Kbd>{k.keys}</Kbd>{k.also && <Kbd>{k.also}</Kbd>}<span>{k.label}</span></li>)}
    </ul>
  );
}
