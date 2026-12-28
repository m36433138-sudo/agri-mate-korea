/** 물어보기에 붙이는 사진: AI가 읽을 크기(긴 변 1568)와 대화에 남길 작은 그림 두 가지로 줄인다. 원본은 어디에도 올리지 않는다 */
import type { AskPhoto } from "@/lib/askStore";

export const MAX_PHOTOS = 2;
const EDGE = 1568, THUMB = 200, THUMB_CHARS = 24_000;

function draw(img: ImageBitmap, edge: number, quality: number): string {
  const k = Math.min(1, edge / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

export async function shrinkPhoto(file: File): Promise<AskPhoto> {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!img) throw new Error("이 사진은 열 수 없어요. JPG나 PNG로 다시 골라 주세요.");
  try {
    const big = draw(img, EDGE, 0.85);
    let thumb = draw(img, THUMB, 0.7);
    for (const q of [0.5, 0.3]) if (thumb.length > THUMB_CHARS) thumb = draw(img, THUMB, q);
    return { big, thumb };
  } finally { img.close(); }
}
