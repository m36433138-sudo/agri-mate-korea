import { supabase } from "@/integrations/supabase/client";

/** 기계 사진 저장소 (기계 상세 「기계 사진」) */
export const MACHINE_PHOTO_BUCKET = "machine-photos";
const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.82;

async function loadImage(file: File) {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 긴 변 1600px JPEG로 줄인다 (흰 배경) */
export async function compressPhoto(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("이미지 파일만 등록할 수 있습니다.");

  const image = await loadImage(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("사진 크기를 줄일 수 없습니다.");

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => result ? resolve(result) : reject(new Error("사진 압축에 실패했습니다.")),
      "image/jpeg",
      JPEG_QUALITY,
    );
  });

  const baseName = file.name.replace(/\.[^.]+$/, "") || "machine-photo";
  return new File([blob], `${baseName}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
}

/** 사진들을 기계 사진으로 올린다 (기계 등록·중고 입고에서 찍은 명판 사진 등). 올린 장수를 돌려준다 */
export async function uploadMachinePhotos(machineId: string, files: File[]): Promise<number> {
  const { data: authData } = await supabase.auth.getUser();
  let done = 0;
  for (const original of files) {
    if (!original.type.startsWith("image/")) continue;
    const compressed = await compressPhoto(original);
    const path = `${machineId}/${Date.now()}-${crypto.randomUUID()}.jpg`;
    const { error: upErr } = await supabase.storage.from(MACHINE_PHOTO_BUCKET).upload(path, compressed, { contentType: "image/jpeg", cacheControl: "3600" });
    if (upErr) throw upErr;
    const { error } = await (supabase as any).from("machine_photos").insert({
      machine_id: machineId, file_path: path, file_name: original.name, mime_type: "image/jpeg",
      original_size: original.size, compressed_size: compressed.size, uploaded_by: authData.user?.id ?? null,
    });
    if (error) { await supabase.storage.from(MACHINE_PHOTO_BUCKET).remove([path]); throw error; }
    done += 1;
  }
  return done;
}
