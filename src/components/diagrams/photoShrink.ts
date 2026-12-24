import { canvasJpeg } from "@/lib/diagramThumb";
import { shrinkFrom, type Shrunk } from "./photoSizes";
import type { ShrinkReply } from "./photoShrink.worker";

/** 화면에서 바로 줄이기: 일꾼을 못 쓰는 브라우저나, <img>로만 열리는 사진 */
async function shrinkHere(file: File): Promise<Shrunk> {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    await new Promise<void>((ok, no) => { img.onload = () => ok(); img.onerror = () => no(new Error("이 사진은 열 수 없어요. JPG로 바꿔서 올려 주세요.")); img.src = url; });
    return await shrinkFrom(img, img.naturalWidth, img.naturalHeight,
      (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h }), (c, q) => canvasJpeg(c as HTMLCanvasElement, q));
  } finally { URL.revokeObjectURL(url); }
}

export type Shrinker = { get: (file: File) => Promise<Shrunk>; drop: (file: File) => void; close: () => void };

/** 고른 사진을 하나씩 줄여 둔다. 같은 사진은 한 번만 줄이고, 못 연 사진은 다시 부르면 다시 해 본다 */
export function createShrinker(): Shrinker {
  const kept = new Map<File, Promise<Shrunk>>(), waiting = new Map<number, (m: ShrinkReply | null) => void>();
  let worker: Worker | null = null, n = 0, last: Promise<unknown> = Promise.resolve();
  const quit = () => { worker?.terminate(); worker = null; for (const f of [...waiting.values()]) f(null); waiting.clear(); };
  try {
    worker = new Worker(new URL("./photoShrink.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<ShrinkReply>) => { waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id); };
    worker.onerror = quit;
  } catch { worker = null; }
  const work = async (file: File): Promise<Shrunk> => {
    if (worker) {
      const id = ++n, r = await new Promise<ShrinkReply | null>((ok) => { waiting.set(id, ok); worker!.postMessage({ id, file }); });
      if (r?.made) return r.made;
    }
    return shrinkHere(file);
  };
  return {
    get(file) {
      const had = kept.get(file);
      if (had) return had;
      // 큰 사진을 한꺼번에 펼치면 휴대폰 메모리가 모자라 하나씩 한다. 기다리는 동안 뺀 사진은 건너뛴다
      const p = last.then(() => { if (!kept.has(file)) throw new Error("뺀 사진"); return work(file); });
      last = p.catch(() => undefined);
      kept.set(file, p);
      p.catch(() => { if (kept.get(file) === p) kept.delete(file); });
      return p;
    },
    drop: (file) => void kept.delete(file),
    close() { kept.clear(); quit(); },
  };
}
