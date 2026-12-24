/** 사진 줄이기: 화면이 바쁘면 브라우저가 사진 저장(toBlob)을 뒤로 미루므로, 화면과 따로 도는 곳에서 한다 */
import { shrinkFrom, type Shrunk } from "./photoSizes";

export type ShrinkReply = { id: number; made?: Shrunk };
const me = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; file: File }>) => void) | null; postMessage: (m: ShrinkReply) => void };
me.onmessage = async ({ data: { id, file } }) => {
  try {
    const src = await createImageBitmap(file);
    try {
      const made = await shrinkFrom(src, src.width, src.height, (w, h) => new OffscreenCanvas(w, h), (c, quality) => (c as OffscreenCanvas).convertToBlob({ type: "image/jpeg", quality }));
      me.postMessage({ id, made });
    } finally { src.close(); }
  } catch {
    me.postMessage({ id }); // 화면 쪽에서 <img>로 다시 해 본다
  }
};
