/**
 * 기계 사진(machine_photos)은 두 곳의 파일을 가리킨다:
 * - machine-photos: 기계 화면에서 직접 올린 사진 (기계에서 지우면 파일도 지운다)
 * - part-photos: 매입관리에서 올린 매입 사진 (purchase_id가 있음; 기계에서 빼도 매입 사진 파일은 남긴다)
 */
export const MACHINE_PHOTO_BUCKET = "machine-photos";
export const PURCHASE_PHOTO_BUCKET = "part-photos";

export type PhotoRef = { file_path: string; bucket?: string | null; purchase_id?: string | null };

export const photoBucket = (p: PhotoRef) => p.bucket || MACHINE_PHOTO_BUCKET;

/** 매입관리에서 온 사진인지 */
export const isPurchasePhoto = (p: PhotoRef) => photoBucket(p) === PURCHASE_PHOTO_BUCKET;

/** 기계에서 지울 때 저장소 파일까지 지워도 되는지 (매입 사진은 매입에 남아 있어야 한다) */
export const ownsFile = (p: PhotoRef) => photoBucket(p) === MACHINE_PHOTO_BUCKET;

/** 서명 URL을 한 번에 받으려고 저장소별로 경로를 모은다 (중복 경로는 한 번만) */
export function pathsByBucket(photos: PhotoRef[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const p of photos) {
    const b = photoBucket(p);
    const list = out.get(b) ?? [];
    if (!list.includes(p.file_path)) list.push(p.file_path);
    out.set(b, list);
  }
  return out;
}

/** 저장소 + 경로로 찾는 열쇠 */
export const photoKey = (p: PhotoRef) => `${photoBucket(p)}/${p.file_path}`;
