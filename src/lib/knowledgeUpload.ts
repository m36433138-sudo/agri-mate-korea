import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/pagination";
import { withRetry } from "@/lib/retry";
import { canvasJpeg, isAlreadyExists, pageImageBlob } from "@/lib/diagramThumb";
import { BOOK_BUCKET, PAGE_THUMB_WIDTH, classifyPage, inkRatio, missingPages, pagePath, pageThumbPath } from "@/lib/knowledge";
import type { PageSupplier } from "@/lib/knowledgePdf";

/**
 * 책 올리기: 쪽을 하나씩 그려서 작은 파일로 올리고 쪽마다 저장한다.
 * 한 번에 큰 파일을 보내지 않으니 용량 제한에 안 걸리고, 끊기면 올라간 쪽 다음부터 이어 올린다.
 */

const db = supabase as any;
const AT_ONCE = 3;
const RETRY = { retries: 5, baseDelayMs: 1000, maxDelayMs: 15_000 };

export class StoppedError extends Error { constructor() { super("멈췄어요."); } }

export type NewBook = {
  title: string; sourceName: string; size: number; mime: string | null; userId: string | null; madeFrom?: string[];
};

export async function createBook(b: NewBook, supplier: PageSupplier): Promise<string> {
  const id = crypto.randomUUID();
  const { error } = await withRetry(async () => db.from("knowledge_documents").insert({
    id, title: b.title, format: "book", status: "uploading", page_count: supplier.count, file_path: `books/${id}`, mime_type: b.mime, file_size: b.size,
    source_name: b.sourceName, toc: supplier.toc.length ? supplier.toc : null, made_from: b.madeFrom ?? null, uploaded_by: b.userId, chunk_count: 0,
  }), RETRY) as any;
  if (error && error.code !== "23505") throw new Error(error.message);
  return id;
}

async function putFile(path: string, blob: Blob, type: string) {
  const { error } = await withRetry(async () => supabase.storage.from(BOOK_BUCKET).upload(path, blob, { contentType: type, cacheControl: "31536000" }) as any, RETRY) as any;
  if (error && !isAlreadyExists(error)) throw new Error(error.message);
}

function shrink(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.min(PAGE_THUMB_WIDTH, src.width);
  c.height = Math.max(1, Math.round((src.height * c.width) / src.width));
  const ctx = c.getContext("2d", { alpha: false, willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export type UploadTick = { done: number; total: number; read: number };

/** 아직 안 올라간 쪽을 모두 올린다. 다 올리면 책을 「다 됨」으로 바꾼다. 돌려주는 값 = AI가 읽을 쪽 수 */
export async function uploadPages(docId: string, supplier: PageSupplier, onTick: (t: UploadTick) => void, signal: AbortSignal): Promise<number> {
  const have = await fetchAllRows<{ page_no: number; read_state: string }>((a, b) =>
    db.from("knowledge_pages").select("page_no, read_state").eq("document_id", docId).order("page_no").range(a, b));
  const total = supplier.count;
  const todo = missingPages(total, have.map((p) => p.page_no));
  let done = total - todo.length;
  let read = have.filter((p) => p.read_state === "todo").length;
  onTick({ done, total, read });

  const running = new Set<Promise<void>>();
  let failed: unknown = null;
  const send = async (n: number, image: { blob: Blob; ext: string; type: string }, thumb: Blob, row: Record<string, unknown>, toRead: boolean) => {
    const path = pagePath(docId, n, image.ext), tpath = pageThumbPath(docId, n);
    await Promise.all([putFile(path, image.blob, image.type), putFile(tpath, thumb, "image/jpeg")]);
    const { error } = await withRetry(async () => db.from("knowledge_pages").insert({ document_id: docId, page_no: n, image_path: path, thumb_path: tpath, ...row }), RETRY) as any;
    if (error && error.code !== "23505") throw new Error(error.message);
    if (n === 1) await db.from("knowledge_documents").update({ cover_path: tpath }).eq("id", docId);
    done++;
    if (toRead) read++;
    onTick({ done, total, read });
  };

  try {
    for (const n of todo) {
      if (signal.aborted) throw new StoppedError();
      if (failed) break;
      const { canvas, text } = await supplier.get(n);
      const small = shrink(canvas);
      const ink = inkRatio(small.getContext("2d")!.getImageData(0, 0, small.width, small.height).data);
      const kind = classifyPage(text, ink);
      const row = { width: canvas.width, height: canvas.height, ...kind };
      const [image, thumb] = await Promise.all([pageImageBlob(canvas), canvasJpeg(small, 0.75)]);
      canvas.width = canvas.height = small.width = small.height = 0;
      const p: Promise<void> = send(n, image, thumb, row, kind.read_state === "todo").catch((e) => { failed ??= e; }).finally(() => running.delete(p));
      running.add(p);
      if (running.size >= AT_ONCE) await Promise.race(running);
    }
  } finally {
    await Promise.all(running);
  }
  if (failed) throw failed;
  const { error } = await withRetry(async () => db.from("knowledge_documents").update({ status: "ready", error_message: null }).eq("id", docId), RETRY) as any;
  if (error) throw new Error(error.message);
  return read;
}

/** 책과 쪽 그림을 지운다 (되살릴 수 없다). 파일을 먼저 지우고, 남으면 책은 그대로 둬서 다시 지울 수 있다 */
export async function deleteBook(doc: { id: string; format: string; file_path: string }): Promise<void> {
  let paths = [doc.file_path];
  if (doc.format === "book") {
    const rows = await fetchAllRows<{ image_path: string; thumb_path: string | null; clean_path: string | null }>((a, b) =>
      db.from("knowledge_pages").select("image_path, thumb_path, clean_path").eq("document_id", doc.id).order("page_no").range(a, b));
    paths = rows.flatMap((r) => [r.image_path, r.thumb_path, r.clean_path]).filter((p): p is string => !!p);
  }
  for (let i = 0; i < paths.length; i += 200) {
    const { error } = await supabase.storage.from(BOOK_BUCKET).remove(paths.slice(i, i + 200));
    if (error) throw new Error(error.message);
  }
  const { data, error } = await db.from("knowledge_documents").delete().eq("id", doc.id).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("지울 권한이 없어요.");
}
