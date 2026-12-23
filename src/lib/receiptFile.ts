/** 영수증·명세서 파일: PDF 구분과 올리기 전 변환 (지출 관리·매입 관리 공용) */

/** 휴대폰 파일 선택기는 PDF 종류를 비워 보내기도 해서 확장자로도 본다 */
export const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/**
 * 사진·그림을 AI가 줄이지 않고 읽는 크기로: 긴 변 2576px, (가로/28 올림)×(세로/28 올림) ≤ 4784 칸.
 * 작은 그림은 키우지 않는다.
 */
export function fitForAi(w: number, h: number, maxEdge = 2576, maxCells = 4784): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: 0, h: 0 };
  let s = Math.min(1, maxEdge / Math.max(w, h));
  const cells = (k: number) => Math.ceil((w * k) / 28) * Math.ceil((h * k) / 28);
  while (s > 0.05 && cells(s) > maxCells) s *= 0.98;
  return { w: Math.max(1, Math.floor(w * s)), h: Math.max(1, Math.floor(h * s)) };
}

export async function toDataUrl(file: File): Promise<{ dataUrl: string; blob: Blob; ext: string; type: string }> {
  if (isPdf(file)) {
    const buf = await file.arrayBuffer();
    let bin = "";
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { dataUrl: `data:application/pdf;base64,${btoa(bin)}`, blob: file, ext: "pdf", type: "application/pdf" };
  }
  // AI가 더 줄이지 않는 가장 큰 크기로 보낸다 (작은 숫자·긴 영수증도 또렷하게)
  const img = await createImageBitmap(file);
  const size = fitForAi(img.width, img.height);
  const c = document.createElement("canvas");
  c.width = size.w;
  c.height = size.h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL("image/jpeg", 0.9);
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("사진 변환 실패"))), "image/jpeg", 0.9));
  return { dataUrl, blob, ext: "jpg", type: "image/jpeg" };
}

