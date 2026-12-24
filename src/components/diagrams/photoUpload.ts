import { supabase } from "@/integrations/supabase/client";
import { DIAGRAM_BUCKET, type Diagram } from "@/hooks/useDiagrams";
import { thumbPath } from "@/lib/diagramThumb";
import { categoryOf } from "@/lib/diagramModelGroup";
import { photoTitles } from "@/lib/photoMatch";
import { sendQueue } from "@/lib/sendQueue";
import type { Shrunk } from "./photoSizes";

/** 같이 보내는 사진 수: 휴대폰 데이터로도 서로 밀리지 않을 만큼만 */
const TOGETHER = 3;

async function twice<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch { await new Promise((r) => setTimeout(r, 1200)); return work(); }
}

/** 화면의 목록은 기기에 저장해 둔 옛 것일 수 있어, 이름 번호와 순서가 겹치지 않게 올리기 직전의 목록을 받는다 */
async function currentPhotos(): Promise<Pick<Diagram, "title" | "model_name" | "sort_order">[]> {
  const { data, error } = await supabase.from("diagrams").select("title, model_name, sort_order").eq("kind", "photo").order("created_at", { ascending: false }).limit(1000);
  if (error) throw error;
  return data ?? [];
}

export type PhotoBatch = { files: File[]; model: string; part: string; manufacturer: string; diagrams: Diagram[]; /** 줄여 둔 사진 (createShrinker) */ shrink: (file: File) => Promise<Shrunk> };
export type PhotoBatchResult = { ids: string[]; failed: { file: File; reason: string }[] };

/** 실물 사진 여러 장을 「기계 사진」으로 올린다. 한 장이 실패해도 나머지는 올리고, 실패한 사진은 돌려준다 */
export async function uploadPhotos({ files, model, part, manufacturer, diagrams, shrink }: PhotoBatch, onDone?: (file: File) => void): Promise<PhotoBatchResult> {
  const photos = await currentPhotos().catch(() => diagrams.filter((d) => d.kind === "photo"));
  const titles = photoTitles(model, part, photos.map((d) => d.title), files.length);
  const order = Math.max(0, ...photos.filter((d) => d.model_name === model).map((d) => d.sort_order));
  const bucket = supabase.storage.from(DIAGRAM_BUCKET);
  const put = (p: string, b: Blob) => twice(async () => {
    const { error } = await bucket.upload(p, b, { contentType: "image/jpeg", upsert: false });
    if (error && !/already exists|duplicate/i.test(error.message)) throw error;
  });
  const send = async (i: number, { big, small }: Shrunk) => {
    const path = `photos/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`;
    await Promise.all([put(path, big), put(thumbPath(path), small).catch((e) => console.warn("작은 사진 저장 실패 (사진은 올라감)", e))]);
    const id = crypto.randomUUID();
    await twice(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 자동으로 만든 타입에 제조사 칸이 없다
      const { error } = await (supabase as any).from("diagrams").insert({
        id, title: titles[i], model_name: model, machine_type: categoryOf(model), manufacturer, image_path: path, kind: "photo", sort_order: order + i + 1,
      });
      if (error && error.code !== "23505") throw error; // 23505: 첫 번째 시도가 이미 저장됐다
    });
    return id;
  };
  // 이름과 순서는 고른 차례대로 정해 두고, 먼저 준비된 것부터 몇 장씩 같이 보낸다
  const ids: (string | null)[] = files.map(() => null), reasons = new Map<number, string>();
  const queue = sendQueue(TOGETHER);
  for (const [i, file] of files.entries()) await queue.add(async () => {
    try { ids[i] = await send(i, await shrink(file)); } catch (e) { reasons.set(i, (e as { message?: string })?.message ?? "올리지 못했어요"); }
    onDone?.(file);
  });
  await queue.done();
  return { ids: ids.filter((x) => x !== null), failed: files.flatMap((file, i) => (reasons.has(i) ? [{ file, reason: reasons.get(i)! }] : [])) };
}
