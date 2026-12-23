import { supabase } from "@/integrations/supabase/client";
import { DIAGRAM_BUCKET, type Diagram } from "@/hooks/useDiagrams";
import { canvasJpeg, thumbPath } from "@/lib/diagramThumb";
import { categoryOf } from "@/lib/diagramModelGroup";
import { photoTitles } from "@/lib/photoMatch";

const MAX_EDGE = 2400;
const THUMB_EDGE = 640;

async function readImage(file: File): Promise<{ src: CanvasImageSource; w: number; h: number; done: () => void }> {
  try {
    const b = await createImageBitmap(file);
    return { src: b, w: b.width, h: b.height, done: () => b.close() };
  } catch {
    // 일부 휴대폰 사진은 <img>로만 열린다
    const url = URL.createObjectURL(file);
    const img = new Image();
    try {
      await new Promise<void>((ok, no) => { img.onload = () => ok(); img.onerror = () => no(new Error("이 사진은 열 수 없어요. JPG로 바꿔서 올려 주세요.")); img.src = url; });
    } catch (e) { URL.revokeObjectURL(url); throw e; }
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  }
}

async function scaled(src: CanvasImageSource, w: number, h: number, edge: number, quality: number): Promise<Blob> {
  const s = Math.min(1, edge / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  try { return await canvasJpeg(c, quality); } finally { c.width = c.height = 0; }
}

async function twice<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch { await new Promise((r) => setTimeout(r, 1200)); return work(); }
}

/** 화면의 목록은 기기에 저장해 둔 옛 것일 수 있어, 이름 번호와 순서가 겹치지 않게 올리기 직전의 목록을 받는다 */
async function currentPhotos(): Promise<Pick<Diagram, "title" | "model_name" | "sort_order">[]> {
  const { data, error } = await supabase.from("diagrams").select("title, model_name, sort_order").eq("kind", "photo").order("created_at", { ascending: false }).limit(1000);
  if (error) throw error;
  return data ?? [];
}

export type PhotoBatch = { files: File[]; model: string; part: string; manufacturer: string; diagrams: Diagram[] };
export type PhotoBatchResult = { ids: string[]; failed: { file: File; reason: string }[] };

/** 실물 사진 여러 장을 「기계 사진」으로 올린다. 한 장이 실패해도 나머지는 올리고, 실패한 사진은 돌려준다 */
export async function uploadPhotos({ files, model, part, manufacturer, diagrams }: PhotoBatch, onDone?: (n: number) => void): Promise<PhotoBatchResult> {
  const photos = await currentPhotos().catch(() => diagrams.filter((d) => d.kind === "photo"));
  const titles = photoTitles(model, part, photos.map((d) => d.title), files.length);
  const order = Math.max(0, ...photos.filter((d) => d.model_name === model).map((d) => d.sort_order));
  const out: PhotoBatchResult = { ids: [], failed: [] };
  const bucket = supabase.storage.from(DIAGRAM_BUCKET);
  for (let i = 0; i < files.length; i++) {
    try {
      const img = await readImage(files[i]);
      let big: Blob, small: Blob;
      try {
        big = await scaled(img.src, img.w, img.h, MAX_EDGE, 0.85);
        small = await scaled(img.src, img.w, img.h, THUMB_EDGE, 0.8);
      } finally { img.done(); }
      const path = `photos/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`;
      const put = (p: string, b: Blob) => twice(async () => {
        const { error } = await bucket.upload(p, b, { contentType: "image/jpeg", upsert: false });
        if (error && !/already exists|duplicate/i.test(error.message)) throw error;
      });
      await put(path, big);
      await put(thumbPath(path), small).catch((e) => console.warn("작은 사진 저장 실패 (사진은 올라감)", e));
      const id = crypto.randomUUID();
      await twice(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 자동으로 만든 타입에 제조사 칸이 없다
        const { error } = await (supabase as any).from("diagrams").insert({
          id, title: titles[i], model_name: model, machine_type: categoryOf(model), manufacturer, image_path: path, kind: "photo", sort_order: order + i + 1,
        });
        if (error && error.code !== "23505") throw error; // 23505: 첫 번째 시도가 이미 저장됐다
      });
      out.ids.push(id);
    } catch (e) {
      out.failed.push({ file: files[i], reason: (e as { message?: string })?.message ?? "올리지 못했어요" });
    }
    onDone?.(i + 1);
  }
  return out;
}
