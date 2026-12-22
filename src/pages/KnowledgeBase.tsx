import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { BookOpen, FileText, Loader2, MoreVertical, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageHeader, SearchField } from "@/components/page/PageParts";
import { useUserRole } from "@/hooks/useUserRole";
import { bookLink, groupOldFiles, madeFrom, type BookDoc, type OldGroup } from "@/lib/knowledge";
import { BookReader } from "@/components/knowledge/BookReader";
import { BookUploadDialog } from "@/components/knowledge/BookUploadDialog";
import { Marked } from "@/components/knowledge/ReaderPanel";
import { LIBRARY_KEY, useBookWork, useLibrary, usePageSearch, useSignedPaths, type WorkState } from "@/components/knowledge/knowledgeData";

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/** 책 밑에 붙는 한 줄: 쪽수나 지금 하는 일 */
function statusText(d: BookDoc, w?: WorkState): { text: string; tone: string } {
  const plain = "text-muted-foreground", warn = "text-amber-700 dark:text-amber-400", busy = "text-primary";
  if (d.format === "file") return { text: d.refused ? "예전 파일 · AI가 못 읽음" : "예전 파일", tone: d.refused ? warn : plain };
  if (d.status !== "ready") return { text: `${d.pages_up} / ${d.page_count}쪽 올라옴`, tone: warn };
  if (w?.error) return { text: `${d.page_count}쪽 · AI 읽기 멈춤`, tone: warn };
  if (w?.running) return { text: d.pages_todo ? `AI가 읽는 중 · ${d.pages_todo}쪽 남음` : "찾기 준비 중", tone: busy };
  if (d.pages_todo) return { text: `${d.page_count}쪽 · AI가 읽을 ${d.pages_todo}쪽 남음`, tone: warn };
  return { text: `${d.page_count}쪽${d.pages_failed ? ` · ${d.pages_failed}쪽 못 읽음` : ""}`, tone: plain };
}

export default function KnowledgeBase() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const { userId, hasPermission } = useUserRole();
  const canManage = hasPermission("manage_knowledge");
  const { data: docs = [], isLoading, error } = useLibrary();
  const { work, start } = useBookWork();
  const [q, setQ] = useState("");
  const [upload, setUpload] = useState<{ groups?: OldGroup[]; files?: File[] } | null>(null);
  const [rename, setRename] = useState<{ doc: BookDoc; title: string } | null>(null);
  const [remove, setRemove] = useState<BookDoc | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const made = useMemo(() => madeFrom(docs), [docs]);
  const old = useMemo(() => groupOldFiles(docs), [docs]);
  const shelf = docs.filter((d) => !made.has(d.id));
  const covers = useSignedPaths(docs.map((d) => d.cover_path).filter((p): p is string => !!p));
  const search = usePageSearch(q);
  const words = q.trim().split(/\s+/).filter(Boolean).map(squash);
  const books = shelf.filter((d) => words.every((w) => squash(d.title).includes(w)));

  // 책은 주소로 연다: 뒤로 가기로 닫히고, AI 답변·알림에서 바로 그 쪽을 연다
  const openId = params.get("d");
  const opened = openId ? docs.find((d) => d.id === openId) ?? null : null;
  const page = Math.max(1, Number(params.get("p")) || 1);
  const open = (id: string, p?: number) => navigate(bookLink(id, p), { state: { shelf: true, find: p ? q.trim() : "" } });
  const closeBook = () => { if (location.state?.shelf) navigate(-1); else setParams({}, { replace: true }); };
  useEffect(() => {
    if (openId && !isLoading && !error && !opened) { toast.error("지워졌거나 볼 수 없는 책이에요."); setParams({}, { replace: true }); }
  }, [openId, isLoading, error, opened, setParams]);

  const refresh = () => qc.invalidateQueries({ queryKey: LIBRARY_KEY });
  const saveTitle = async () => {
    if (!rename?.title.trim()) return;
    setBusy(true);
    const { data, error } = await (supabase as any).from("knowledge_documents").update({ title: rename.title.trim() }).eq("id", rename.doc.id).select("id");
    setBusy(false);
    if (error || !data?.length) { toast.error("이름을 바꾸지 못했어요."); return; }
    setRename(null);
    void refresh();
  };
  const doRemove = async () => {
    if (!remove) return;
    setBusy(true);
    try {
      await (await import("@/lib/knowledgeUpload")).deleteBook(remove);
      toast.success("책을 지웠어요.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "지우지 못했어요.");
    } finally {
      setBusy(false);
      setRemove(null);
      void refresh();
    }
  };
  const readAgain = async (d: BookDoc) => {
    if (d.pages_failed) {
      const { error } = await (supabase as any).from("knowledge_pages").update({ read_state: "todo", read_error: null }).eq("document_id", d.id).eq("read_state", "failed");
      if (error) { toast.error("다시 읽지 못했어요."); return; }
    }
    start(d.id);
  };

  // 업로드가 끊겨 AI가 다 못 읽은 책: 누르면 남은 쪽을 읽는다
  const waiting = docs.filter((d) => d.format === "book" && d.status === "ready" && (d.pages_todo > 0 || d.pages_unindexed > 0) && !work[d.id]?.running);
  const waitPages = waiting.reduce((s, d) => s + d.pages_todo, 0);
  const workError = Object.values(work).find((w) => w.error)?.error;

  return (
    <div className="space-y-4">
      <PageHeader
        title="지식베이스" sub="정비서·카탈로그를 책처럼 넘겨 보고, 내용으로 찾고, AI에게 물어봐요"
        actions={canManage && <Button className="h-11 rounded-xl" onClick={() => picker.current?.click()}><Plus className="mr-1.5 h-4 w-4" />책 올리기</Button>}
      />
      <input ref={picker} type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden"
        onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) setUpload({ files }); }} />
      <SearchField value={q} onChange={setQ} placeholder="책 이름·내용·에러코드·부품번호 찾기" />

      {canManage && !q && old.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4">
          <BookOpen className="h-5 w-5 shrink-0 text-primary" />
          <p className="min-w-0 flex-1 basis-56 text-sm">예전에 올린 파일 {old.reduce((s, g) => s + g.ids.length, 0)}개를 책 {old.length}권으로 바꿀 수 있어요. 바꾸면 내용 찾기와 AI 답변에 쓰여요.</p>
          <Button variant="outline" className="h-10 rounded-xl max-sm:w-full" onClick={() => setUpload({ groups: old })}>책으로 바꾸기</Button>
        </div>
      )}
      {canManage && !q && (waiting.length > 0 || workError) && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4">
          <Sparkles className="h-5 w-5 shrink-0 text-primary" />
          <p className="min-w-0 flex-1 basis-56 text-sm">{workError ?? (waitPages ? `AI가 아직 안 읽은 쪽이 ${waitPages}쪽 있어요.` : "찾기 준비가 덜 된 책이 있어요.")}</p>
          <Button variant="outline" className="h-10 rounded-xl max-sm:w-full" disabled={!waiting.length} onClick={() => waiting.forEach((d) => start(d.id))}>이어서 읽기</Button>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="aspect-[3/4] rounded-xl" />)}</div>
      ) : error ? (
        <div className="rounded-2xl border bg-card p-10 text-center text-sm text-muted-foreground">책장을 불러오지 못했어요. <button type="button" className="font-semibold text-primary" onClick={() => refresh()}>다시 불러오기</button></div>
      ) : shelf.length === 0 ? (
        <div className="rounded-2xl border bg-card p-10 text-center">
          <BookOpen className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="font-semibold">아직 올린 책이 없어요</p>
          <p className="mt-1 text-sm text-muted-foreground">{canManage ? "정비서나 카탈로그 PDF를 올려 보세요." : "자료를 올리는 직원에게 부탁해 주세요."}</p>
        </div>
      ) : (
        <>
          {books.length > 0 && (
            <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
              {books.map((d) => {
                const s = statusText(d, work[d.id]);
                const cover = d.cover_path ? covers.data?.get(d.cover_path) : null;
                return (
                  <li key={d.id} className="relative min-w-0">
                    <button type="button" onClick={() => open(d.id)} className="group block w-full text-left">
                      <span className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-r-xl rounded-l-[4px] border bg-white shadow-md transition-transform group-hover:-translate-y-1 dark:border-white/10">
                        {cover ? <img src={cover} alt="" loading="lazy" className="h-full w-full object-contain" /> : <FileText className="h-10 w-10 text-neutral-300" />}
                      </span>
                      <span className="mt-2 line-clamp-2 break-words pr-7 text-[15px] font-semibold leading-snug">{d.title}</span>
                      <span className={`mt-0.5 flex items-center gap-1 text-xs ${s.tone}`}>{work[d.id]?.running && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}{s.text}</span>
                    </button>
                    {canManage && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label={`${d.title} 더 보기`} className="absolute right-1 top-1 h-10 w-10 rounded-full bg-white/85 text-neutral-700 shadow hover:bg-white hover:text-neutral-900"><MoreVertical className="h-4 w-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-[10rem]">
                          <DropdownMenuItem className="min-h-10" onSelect={() => setRename({ doc: d, title: d.title })}>이름 바꾸기</DropdownMenuItem>
                          {d.format === "book" && d.status === "ready" && (d.pages_todo > 0 || d.pages_failed > 0 || d.pages_unindexed > 0) && !work[d.id]?.running && <DropdownMenuItem className="min-h-10" onSelect={() => readAgain(d)}>남은 쪽 AI가 읽기</DropdownMenuItem>}
                          <DropdownMenuItem className="min-h-10 text-destructive" onSelect={() => setRemove(d)}>지우기</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {search.on && (
            <section className="overflow-hidden rounded-2xl border bg-card">
              <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-bold">
                책 내용{search.hits.length > 0 && <span className="font-normal text-muted-foreground">{search.hits[0].total}쪽{search.hits[0].total > search.hits.length && ` 가운데 ${search.hits.length}쪽`}</span>}
                {search.loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              </h2>
              {search.error ? <p className="p-6 text-center text-sm text-destructive">찾지 못했어요. 잠시 뒤 다시 해 주세요.</p>
                : !search.hits.length && !search.loading ? <p className="p-6 text-center text-sm text-muted-foreground">책 안에는 「{search.term}」가 없어요.</p>
                : search.hits.map((h) => (
                  <button key={`${h.document_id}:${h.page_no}`} type="button" onClick={() => open(h.document_id, h.page_no)} className="block w-full border-b px-4 py-3 text-left last:border-0 hover:bg-foreground/[0.03]">
                    <span className="flex items-baseline gap-2 text-sm"><b className="min-w-0 truncate">{h.title}</b><span className="shrink-0 font-bold text-primary">{h.page_no}쪽</span></span>
                    <span className="mt-0.5 line-clamp-2 break-words text-sm text-muted-foreground"><Marked text={h.snippet} query={search.term} /></span>
                  </button>
                ))}
            </section>
          )}
          {q.trim() && !books.length && !search.on && <p className="p-8 text-center text-sm text-muted-foreground">그런 이름의 책이 없어요.</p>}
        </>
      )}

      {canManage && !q && made.size > 0 && (
        <details className="rounded-2xl border bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm text-muted-foreground">책으로 바꾼 예전 파일 {docs.filter((d) => made.has(d.id)).length}개</summary>
          <ul className="border-t">
            {docs.filter((d) => made.has(d.id)).map((d) => (
              <li key={d.id} className="flex items-center gap-2 border-b px-4 py-1.5 last:border-0">
                <span className="min-w-0 flex-1 truncate text-sm">{d.title}</span>
                <Button variant="ghost" size="sm" className="h-9 text-destructive" onClick={() => setRemove(d)}>지우기</Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {opened && <BookReader key={opened.id} doc={opened} page={page} startQuery={location.state?.find ?? ""} onClose={closeBook}
        onPage={(p) => navigate(bookLink(opened.id, p), { replace: true, state: location.state })} />}
      {upload && <BookUploadDialog docs={docs} groups={upload.groups} files={upload.files} userId={userId} onClose={() => { setUpload(null); void refresh(); }} onBook={start} />}

      <Dialog open={!!rename} onOpenChange={(o) => !o && setRename(null)}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader><DialogTitle>책 이름 바꾸기</DialogTitle></DialogHeader>
          <Input value={rename?.title ?? ""} maxLength={200} onChange={(e) => setRename((r) => r && { ...r, title: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") void saveTitle(); }} aria-label="책 이름" className="h-11" />
          <DialogFooter className="gap-2"><Button variant="outline" onClick={() => setRename(null)}>취소</Button><Button disabled={busy || !rename?.title.trim()} onClick={saveTitle}>저장</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!remove} onOpenChange={(o) => !o && !busy && setRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>「{remove?.title}」을(를) 지울까요?</AlertDialogTitle>
            <AlertDialogDescription>쪽 그림과 AI가 읽은 내용이 모두 지워지고, 되살릴 수 없어요.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>취소</AlertDialogCancel>
            <AlertDialogAction disabled={busy} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={(e) => { e.preventDefault(); void doRemove(); }}>{busy ? "지우는 중" : "지우기"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
