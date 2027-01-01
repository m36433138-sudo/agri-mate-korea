import type { CompositionEvent, KeyboardEvent } from "react";

/**
 * 한글을 조합하던 중에 누른 Enter·Tab 다루기. 브라우저는 그 키를 isComposing 으로 알려 주고 조합만 끝내기 때문에,
 * 그대로 두면 적요나 거래처를 한글로 적을 때마다 Enter 를 두 번 눌러야 한다. 조합이 끝난 바로 뒤에 Enter 를 한 번 더 누른 것으로 쳐 준다.
 * 쓰는 법: const ime = useRef(imeKeys()).current;  onKeyDownCapture 에서 if (ime.down(e)) return;  onCompositionEnd={ime.end}
 */
export function imeKeys() {
  let waiting: EventTarget | null = null, at = 0;
  /** 누른 키의 이름. 윈도우 크롬은 조합 중의 키를 "Process" 로 알려 주므로 code 로 본다 */
  const name = (e: KeyboardEvent) => (e.key === "Process" || e.key === "Unidentified" ? e.nativeEvent.code.replace("Numpad", "") : e.key);
  return {
    /** true 를 돌려주면 그 키는 더 다루지 않는다 (조합 중이거나, 조합을 끝낸 Enter 가 한 번 더 온 것) */
    down(e: KeyboardEvent): boolean {
      const k = name(e);
      if (e.nativeEvent.isComposing) { if (k === "Enter" || k === "Tab") { if (k === "Tab") e.preventDefault(); waiting = e.target; } return true; }
      if (k === "Enter" && e.isTrusted && Date.now() - at < 80) { e.preventDefault(); e.stopPropagation(); return true; }
      return false;
    },
    end(e: CompositionEvent) {
      const t = e.target;
      if (waiting !== t) return;
      waiting = null;
      setTimeout(() => { at = Date.now(); t.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); }, 0);
    },
  };
}
/** Tab 을 Enter 처럼: 같은 칸에 Enter 를 보낸다 (Shift+Tab 은 Shift+Enter) */
export function tabAsEnter(e: KeyboardEvent): boolean {
  if (e.key !== "Tab" || e.ctrlKey || e.metaKey || e.altKey) return false;
  e.preventDefault(); e.stopPropagation();
  e.target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, shiftKey: e.shiftKey }));
  return true;
}
