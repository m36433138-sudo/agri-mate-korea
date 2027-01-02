import { toast } from "sonner";

/** 예전 방식 복사: 앱 안 화면이나 메신저 브라우저는 새 방식(navigator.clipboard)을 막기도 한다. 창 안에서는 초점이 갇혀 있어 그 창 안에 잠깐 둔다 */
function oldCopy(text: string) {
  const back = document.activeElement as HTMLElement | null;
  const t = document.createElement("textarea");
  t.value = text; t.readOnly = true; t.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  (back?.closest("[role=dialog]") ?? document.body).appendChild(t);
  try { t.focus({ preventScroll: true }); t.select(); t.setSelectionRange(0, text.length); return document.execCommand("copy"); }
  catch { return false; }
  finally { t.remove(); back?.focus?.({ preventScroll: true }); }
}

/** 클립보드에 넣고 알려 준다. 못 넣었으면 못 넣었다고 말한다 */
export async function copyText(text: string, done: string) {
  let ok = true;
  try { await navigator.clipboard.writeText(text); } catch { ok = oldCopy(text); }
  if (ok) toast.success(done); else toast.error("복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요");
}
