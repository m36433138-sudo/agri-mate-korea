import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/pagination";
import { chunks } from "@/lib/diagramThumb";
import { functionErrorMessage } from "@/lib/functionError";
import { BOOK_BUCKET, bookRatio, cleanToc, pickPicture, type BookDoc, type TocItem } from "@/lib/knowledge";

const db = supabase as any;
export const LIBRARY_KEY = ["knowledge", "library"];
const HOURS = 6 * 3600;

export function useLibrary() {
  return useQuery({
    queryKey: LIBRARY_KEY,
    queryFn: async (): Promise<BookDoc[]> => {
      const { data, error } = await db.rpc("knowledge_library");
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

/** 여러 파일의 볼 수 있는 주소를 한꺼번에 받는다. 없는 파일은 빠진다 */
export async function signPaths(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await Promise.all(chunks([...new Set(paths)], 500).map(async (part) => {
    const { data, error } = await supabase.storage.from(BOOK_BUCKET).createSignedUrls(part, HOURS);
    if (error) throw new Error(error.message);
    part.forEach((p, i) => { const u = data?.[i]?.signedUrl; if (u) out.set(p, u); });
  }));
  return out;
}

export function useSignedPaths(paths: string[]) {
  const key = [...paths].sort().join("|");
  return useQuery<Map<string, string>>({ queryKey: ["knowledge", "urls", key], enabled: paths.length > 0, staleTime: HOURS * 500, queryFn: () => signPaths(paths), placeholderData: (prev) => prev });
}

export type PageMeta = { page_no: number; width: number; height: number; image_path: string; thumb_path: string | null; read_state: string; /** 선명하게 다시 그린 그림 (배선도·회로도) */ clean_path: string | null };

/** 책 보기가 쓰는 쪽 공급원. 새 책은 쪽 그림, 예전 파일은 PDF에서 바로 그린다 */
export type ReaderSource = {
  count: number;
  toc: TocItem[];
  /** 책의 쪽 모양 (가로÷세로) */
  ratio: number;
  /** 쪽 글·찾기가 되는 책 */
  indexed: boolean;
  size(n: number): { w: number; h: number } | null;
  /** 쪽 그림. 선명하게 다시 그린 것이 있으면 그것을, original이면 스캔한 그대로 */
  image(n: number, original?: boolean): Promise<string | null>;
  /** 선명하게 다시 그린 쪽 */
  clean(n: number): boolean;
  thumb(n: number): Promise<string | null>;
  close(): void;
};

async function bookSource(id: string): Promise<ReaderSource> {
  const [pages, doc] = await Promise.all([
    fetchAllRows<PageMeta>((a, b) => db.from("knowledge_pages").select("page_no, width, height, image_path, thumb_path, read_state, clean_path").eq("document_id", id).order("page_no").range(a, b)),
    db.from("knowledge_documents").select("page_count, toc").eq("id", id).maybeSingle(),
  ]);
  if (doc.error) throw new Error(doc.error.message);
  const by = new Map(pages.map((p) => [p.page_no, p]));
  const count = doc.data?.page_count ?? pages.length;
  let signed: Promise<Map<string, string>> | null = null;
  let at = 0;
  const urls = () => {
    // 오래 켜 둔 책은 주소가 끝나기 전에 다시 받는다
    if (!signed || Date.now() - at > (HOURS - 600) * 1000) {
      at = Date.now();
      signed = signPaths(pages.flatMap((p) => [p.image_path, p.thumb_path, p.clean_path]).filter((p): p is string => !!p));
      signed.catch(() => { signed = null; });
    }
    return signed;
  };
  return {
    count, toc: cleanToc(doc.data?.toc, count), ratio: bookRatio(pages.map((p) => ({ w: p.width, h: p.height }))), indexed: true,
    size: (n) => { const p = by.get(n); return p ? { w: p.width, h: p.height } : null; },
    image: async (n, original) => {
      const p = by.get(n);
      return p ? pickPicture(p, await urls(), original) ?? null : null;
    },
    clean: (n) => !!by.get(n)?.clean_path,
    thumb: async (n) => { const p = by.get(n)?.thumb_path; return p ? (await urls()).get(p) ?? null : null; },
    close: () => {},
  };
}

/** 예전 방식으로 올린 파일: 저장된 PDF를 열어 보는 쪽만 그린다 */
async function fileSource(doc: BookDoc): Promise<ReaderSource> {
  const url = (await signPaths([doc.file_path])).get(doc.file_path);
  if (!url) throw new Error("파일을 찾지 못했어요.");
  if (doc.mime_type?.startsWith("image/")) {
    return { count: 1, toc: [], ratio: 1, indexed: false, size: () => null, image: async () => url, clean: () => false, thumb: async () => url, close: () => {} };
  }
  const { openPdfUrl } = await import("@/lib/knowledgePdf");
  const { canvasJpeg } = await import("@/lib/diagramThumb");
  const pdf = await openPdfUrl(url);
  const made = new Map<string, Promise<string>>();
  let queue: Promise<unknown> = Promise.resolve();
  const draw = (n: number, edge: number) => {
    const key = `${n}:${edge}`;
    const hit = made.get(key);
    if (hit) return hit;
    const job = queue.then(async () => {
      const { canvas } = await pdf.get(n, edge);
      const blob = await canvasJpeg(canvas, 0.85);
      canvas.width = canvas.height = 0;
      return URL.createObjectURL(blob);
    });
    queue = job.catch(() => {});
    job.catch(() => made.delete(key));
    made.set(key, job);
    return job;
  };
  return {
    count: pdf.count, toc: pdf.toc, ratio: pdf.ratio, indexed: false, size: () => null,
    image: (n) => draw(n, 1800), clean: () => false, thumb: (n) => draw(n, 300),
    close: () => { made.forEach((p) => p.then((u) => URL.revokeObjectURL(u), () => {})); void pdf.close(); },
  };
}

export function useReaderSource(doc: BookDoc | null) {
  const [state, setState] = useState<{ source: ReaderSource | null; error: string | null }>({ source: null, error: null });
  const key = doc ? `${doc.id}:${doc.format === "book" ? doc.pages_up : 0}` : "";
  const ref = useRef(doc);
  ref.current = doc;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    let gone = false;
    let opened: ReaderSource | null = null;
    setState((s) => (s.source ? s : { source: null, error: null }));
    (d.format === "book" ? bookSource(d.id) : fileSource(d)).then(
      (source) => { if (gone) source.close(); else { opened = source; setState({ source, error: null }); } },
      (e) => { if (!gone) setState({ source: null, error: e instanceof Error ? e.message : "책을 열지 못했어요." }); },
    );
    return () => { gone = true; opened?.close(); };
  }, [key]);
  return state;
}

export type WorkState = { id: string; todo: number; unindexed: number; error: string | null; running: boolean };

/** AI가 책을 읽게 한다: 남은 쪽이 없을 때까지 함수를 되풀이해 부른다. 화면을 떠나면 멈추고, 다음에 남은 쪽부터 잇는다 */
export function useBookWork() {
  const qc = useQueryClient();
  const [work, setWork] = useState<Record<string, WorkState>>({});
  const queue = useRef<string[]>([]);
  const alive = useRef(true);
  const busy = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const run = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      while (alive.current && queue.current.length) {
        const id = queue.current[0];
        const patch = (p: Partial<WorkState>) => { if (alive.current) setWork((w) => ({ ...w, [id]: { id, todo: 0, unindexed: 0, error: null, running: true, ...w[id], ...p } })); };
        let waits = 0;
        while (alive.current) {
          const { data, error } = await supabase.functions.invoke("ingest-document", { body: { document_id: id, action: "work" } });
          if (error || data?.error) { patch({ running: false, error: data?.error ?? (await functionErrorMessage(error, "책을 읽지 못했어요.")) }); break; }
          patch({ todo: data.todo ?? 0, unindexed: data.unindexed ?? 0, error: null });
          qc.setQueryData<BookDoc[]>(LIBRARY_KEY, (docs) => docs?.map((d) => (d.id === id ? { ...d, pages_todo: data.todo ?? 0, pages_unindexed: data.unindexed ?? 0, pages_failed: data.failed ?? 0 } : d)));
          if (data.did === "none" || (data.did === "busy" && ++waits > 6)) { patch({ running: false }); break; }
          if (data.did === "busy") await new Promise((r) => setTimeout(r, 10_000));
          else waits = 0;
        }
        queue.current.shift();
      }
    } finally {
      busy.current = false;
      if (alive.current) void qc.invalidateQueries({ queryKey: LIBRARY_KEY });
    }
  }, [qc]);

  const start = useCallback((id: string) => {
    if (queue.current.includes(id)) return;
    queue.current.push(id);
    setWork((w) => ({ ...w, [id]: { id, todo: w[id]?.todo ?? 0, unindexed: w[id]?.unindexed ?? 0, error: null, running: true } }));
    void run();
  }, [run]);
  return { work, start };
}

export type Hit = { document_id: string; title: string; page_no: number; thumb_path: string | null; snippet: string; total: number };

/** 낱말이 모두 든 쪽 찾기. 두 글자부터 */
export function usePageSearch(q: string, docId?: string) {
  const [term, setTerm] = useState(q.trim());
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const on = term.replace(/\s/g, "").length >= 2;
  const query = useQuery<Hit[]>({
    queryKey: ["knowledge", "search", term, docId ?? null], enabled: on, placeholderData: (prev) => prev,
    queryFn: async ({ signal }): Promise<Hit[]> => {
      const { data, error } = await db.rpc("search_knowledge_pages", { p_q: term, p_document: docId ?? null, p_limit: docId ? 200 : 60 }).abortSignal(signal);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
  return { on, term, hits: on ? query.data ?? [] : [], loading: on && query.isFetching, error: query.error };
}
