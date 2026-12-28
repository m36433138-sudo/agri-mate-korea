import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronLeft, X } from "lucide-react";

type Back = { id: string; title: string };
const KEY = "flow.back";
const read = (): Back | null => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { return null; } };
const save = (b: Back | null) => { try { if (b) sessionStorage.setItem(KEY, JSON.stringify(b)); else sessionStorage.removeItem(KEY); } catch { /* 저장이 막혀도 화면은 그대로 */ } };

/** 순서에서 정리하러 온 화면 위에 「○○ 순서로 돌아가기」 띠 (다시 순서 화면에 가거나 닫으면 사라진다) */
export function FlowBackBar() {
  const { pathname, search } = useLocation();
  const [back, setBack] = useState<Back | null>(read);
  useEffect(() => {
    if (pathname.startsWith("/flow")) { save(null); setBack(null); return; }
    const p = new URLSearchParams(search);
    const id = p.get("back");
    if (id && /^[0-9a-f-]{36}$/.test(id)) { const b = { id, title: (p.get("backTitle") ?? "하던 일").slice(0, 40) }; save(b); setBack(b); }
  }, [pathname, search]);
  if (!back || pathname.startsWith("/flow")) return null;
  return (
    <div className="mb-4 flex items-center rounded-2xl border border-primary/30 bg-primary/5 print:hidden">
      <Link to={`/flow/run/${back.id}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 px-3 text-sm font-semibold text-primary"><ChevronLeft className="h-4 w-4 shrink-0" /><span className="truncate">{back.title} 순서로 돌아가기</span></Link>
      <button type="button" aria-label="띠 닫기" onClick={() => { save(null); setBack(null); }} className="grid h-11 w-11 shrink-0 place-items-center text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
    </div>
  );
}
