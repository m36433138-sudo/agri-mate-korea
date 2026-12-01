/** 영수증·명세서 파일: PDF 구분과 올리기 전 변환 (지출 관리·매입 관리 공용) */

/** 휴대폰 파일 선택기는 PDF 종류를 비워 보내기도 해서 확장자로도 본다 */
export const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

export async function toDataUrl(file: File): Promise<{ dataUrl: string; blob: Blob; ext: string; type: string }> {
  if (isPdf(file)) {
    const buf = await file.arrayBuffer();
    let bin = "";
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { dataUrl: `data:application/pdf;base64,${btoa(bin)}`, blob: file, ext: "pdf", type: "application/pdf" };
  }
  // 사진은 2000px로 줄여 올린다 (글자는 그대로 읽힘)
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL("image/jpeg", 0.85);
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("사진 변환 실패"))), "image/jpeg", 0.85));
  return { dataUrl, blob, ext: "jpg", type: "image/jpeg" };
}

