import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/page/PageParts";
import { cn } from "@/lib/utils";
import { markWords, tocIndexAt } from "@/lib/knowledge";
import { usePageSearch, type ReaderSource } from "./knowledgeData";

export type PanelTab = "pages" | "toc" | "find" | "text";
const NAMES: Record<PanelTab, string> = { pages: "쪽", toc: "목차", find: "찾기", text: "글" };

/** 찾은 낱말에 표시 */
export function Marked({ text, query }: { text: string; query: string }) {
  let last = 0;
  const out: React.ReactNode[] = [];
  for (const [a, b] of markWords(text, query)) {
    out.push(text.slice(last, a), <mark key={a} className="rounded bg-amber-300/60 px-0.5 text-inherit dark:bg-amber-400/35">{text.slice(a, b)}</mark>);
    last = b;
  }
  return <>{out}{text.slice(last)}</>;
}

function Thumb({ source, n, on, onGo }: { source: ReaderSource; n: number; on: boolean; onGo: (n: number) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: "400px" });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let gone = false;
    source.thumb(n).then((u) => !gone && setUrl(u), () => {});
    return () => { gone = true; };
  }, [near, source, n]);
  const s = source.size(n);
  return (
    <button ref={ref} type="button" data-page={n} onClick={() => onGo(n)} aria-label={`${n}쪽`} aria-current={on} className="group flex flex-col items-center gap-1">
      <span className={cn("block w-full overflow-hidden rounded-md border-2 bg-white", on ? "border-primary" : "border-transparent ring-1 ring-border group-hover:ring-primary/50")} style={{ aspectRatio: s ? `${s.w}/${s.h}` : "0.707" }}>
        {url && <img src={url} alt="" loading="lazy" className="h-full w-full object-contain" />}
      </span>
      <span className={cn("text-xs tabular-nums", on ? "font-bold text-primary" : "text-muted-foreground")}>{n}</span>
    </button>
  );
}

function PageText({ docId, pages }: { docId: string; pages: number[] }) {
  const { data, isLoading } = useQuery({
    queryKey: ["knowledge", "text", docId, pages.join(",")],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("knowledge_pages").select("page_no, content, content_from, read_state, read_error").eq("document_id", docId).in("page_no", pages).order("page_no");
      if (error) throw new Error(error.message);
      return data as { page_no: number; content: string; content_from: string; read_state: string; read_error: string | null }[];
    },
  });
  if (isLoading) return <Loader2 className="mx-auto mt-8 h-5 w-5 animate-spin text-muted-foreground" />;
  return (
    <div className="space-y-6">
      {data?.map((p) => (
        <section key={p.page_no}>
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold">{p.page_no}쪽</h3>
            {p.content && (
              <Button variant="ghost" size="sm" className="h-9" onClick={() => navigator.clipboard.writeText(p.content).then(() => toast.success("복사했어요."), () => toast.error("복사하지 못했어요."))}>
                <Copy className="mr-1 h-4 w-4" />복사
              </Button>
            )}
          </div>
          <p className="mb-2 text-xs text-muted-foreground">
            {p.read_state === "blank" ? "빈 쪽이에요." : p.read_state === "failed" ? p.read_error ?? "AI가 못 읽은 쪽이에요." : p.content_from === "ai" ? "AI가 쪽 그림을 보고 정리한 글이에요. 숫자는 책 그림으로 한 번 더 확인해 주세요."
              : p.read_state === "todo" ? "아직 AI가 읽지 않은 쪽이에요." : "PDF에 들어 있는 글자예요."}
          </p>
          {p.content && <p className="select-text whitespace-pre-wrap break-words text-sm leading-relaxed">{p.content}</p>}
        </section>
      ))}
    </div>
  );
}

/** 책 옆 창: 쪽 모아 보기 · 목차 · 책 안에서 찾기 · 쪽 글 */
export function ReaderPanel({ source, docId, tab, setTab, shown, onGo, onClose, query, setQuery }: {
  source: ReaderSource; docId: string; tab: PanelTab; setTab: (t: PanelTab) => void; shown: number[]; onGo: (n: number) => void; onClose: () => void; query: string; setQuery: (q: string) => void;
}) {
  const tabs = (["pages", "toc", "find", "text"] as const).filter((t) => (t === "toc" ? source.toc.length > 0 : t === "pages" ? true : source.indexed));
  const now = tabs.includes(tab) ? tab : "pages";
  const body = useRef<HTMLDivElement>(null);
  const at = tocIndexAt(source.toc, shown.at(-1) ?? 1);
  const find = usePageSearch(now === "find" ? query : "", docId);
  // 열 때 지금 쪽이 보이게
  useEffect(() => { body.current?.querySelector("[aria-current=true]")?.scrollIntoView({ block: "center" }); }, [now]);

  return (
    <aside className="absolute inset-0 z-30 flex flex-col bg-background md:static md:w-80 md:shrink-0 md:border-r">
      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        <div role="tablist" className="flex flex-1 gap-1">
          {tabs.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={t === now} onClick={() => setTab(t)}
              className={cn("h-10 rounded-full px-3.5 text-sm font-medium", t === now ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-foreground/[0.06]")}>{NAMES[t]}</button>
          ))}
        </div>
        <Button variant="ghost" size="icon" className="h-10 w-10 rounded-full" onClick={onClose} aria-label="옆 창 닫기"><X className="h-5 w-5" /></Button>
      </div>
      {now === "find" && <div className="border-b p-2"><SearchField value={query} onChange={setQuery} placeholder="이 책에서 찾기" /></div>}
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        {now === "pages" && (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-2">
            {Array.from({ length: source.count }, (_, i) => <Thumb key={i + 1} source={source} n={i + 1} on={shown.includes(i + 1)} onGo={onGo} />)}
          </div>
        )}
        {now === "toc" && source.toc.map((t, i) => (
          <button key={i} type="button" aria-current={i === at} onClick={() => onGo(t.page)} style={{ paddingLeft: 12 + t.depth * 16 }}
            className={cn("flex min-h-11 w-full items-center gap-3 rounded-lg py-2 pr-3 text-left text-sm hover:bg-foreground/[0.05]", i === at && "bg-primary/10 font-semibold text-primary", t.depth === 0 && "font-medium")}>
            <span className="min-w-0 flex-1 break-words">{t.title}</span><span className="shrink-0 text-xs tabular-nums text-muted-foreground">{t.page}</span>
          </button>
        ))}
        {now === "find" && (
          !find.on ? <p className="px-1 py-6 text-center text-sm text-muted-foreground">두 글자부터 찾아요. 띄어쓰기는 달라도 돼요.</p>
            : find.error ? <p className="px-1 py-6 text-center text-sm text-destructive">찾지 못했어요. 잠시 뒤 다시 해 주세요.</p>
            : find.loading && !find.hits.length ? <Loader2 className="mx-auto mt-8 h-5 w-5 animate-spin text-muted-foreground" />
            : !find.hits.length ? <p className="px-1 py-6 text-center text-sm text-muted-foreground">이 책에는 없어요.</p>
            : (
              <>
                <p className="mb-2 px-1 text-xs text-muted-foreground">{find.hits[0].total}쪽에서 찾았어요</p>
                {find.hits.map((h) => (
                  <button key={h.page_no} type="button" onClick={() => onGo(h.page_no)} className={cn("block w-full rounded-lg px-2 py-2.5 text-left hover:bg-foreground/[0.05]", shown.includes(h.page_no) && "bg-primary/10")}>
                    <span className="text-xs font-bold text-primary">{h.page_no}쪽</span>
                    <span className="mt-0.5 line-clamp-2 break-words text-sm"><Marked text={h.snippet} query={find.term} /></span>
                  </button>
                ))}
              </>
            )
        )}
        {now === "text" && <PageText docId={docId} pages={shown} />}
      </div>
    </aside>
  );
}
