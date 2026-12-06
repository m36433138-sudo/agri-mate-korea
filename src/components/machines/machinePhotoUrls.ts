import { supabase } from "@/integrations/supabase/client";
import { pathsByBucket, photoKey, type PhotoRef } from "@/lib/machinePhotos";

/** 기계 사진 서명 URL: 저장소(기계 사진 / 매입 사진)별로 한 번에 받아 각 사진에 붙인다 */
export async function signMachinePhotos<T extends PhotoRef>(photos: T[], ttl = 60 * 60): Promise<(T & { url?: string })[]> {
  const urlOf = new Map<string, string>();
  await Promise.all([...pathsByBucket(photos)].map(async ([bucket, paths]) => {
    const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, ttl);
    for (const s of data ?? []) if (s.signedUrl && s.path) urlOf.set(`${bucket}/${s.path}`, s.signedUrl);
  }));
  return photos.map((p) => ({ ...p, url: urlOf.get(photoKey(p)) }));
}
