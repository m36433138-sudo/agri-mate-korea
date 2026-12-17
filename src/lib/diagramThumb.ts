/**
 * 부품 도면 목록용 작은 미리보기 (thumbs/<image_path>).
 * 얀마 도면 쪽(가로)은 왼쪽 그림 부분만 잘라 흰 여백을 걷어내고, 세로 쪽이나 그림을 못 찾은 쪽은
 * 쪽 전체를 줄여 여백만 걷어낸다. 목록에서 원본(장당 수백 KB)을 받지 않게 하려는 것이다.
 */

export const THUMB_WIDTH = 480;
const INK = 180; // 이보다 어두운 점을 그림으로 본다
const PAD = 8;

export type Rect = { sx: number; sy: number; sw: number; sh: number };
export type Box = { left: number; top: number; right: number; bottom: number };

/** 가로 도면 쪽에서 그림이 있는 왼쪽 부분 (오른쪽 부품표·위아래 머리글 제외). 세로 쪽은 null */
export function illustrationRect(w: number, h: number): Rect | null {
  if (!(w > h)) return null;
  return { sx: w * 0.015, sy: h * 0.06, sw: w * 0.485, sh: h * 0.84 };
}

/** RGBA 점들 중 어두운 점을 모두 감싸는 상자. 다 흰색이면 null */
export function inkBox(data: ArrayLike<number>, w: number, h: number, threshold = INK): Box | null {
  let left = w, top = h, right = -1, bottom = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i] < threshold && data[i + 1] < threshold && data[i + 2] < threshold) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right <= left || bottom <= top) return null;
  return { left, top, right, bottom };
}

/** RGBA 점들(w×h) 가운데 어두운 점이 있는 마지막 줄. 다 흰색이면 -1 */
export function lastInkRow(data: ArrayLike<number>, w: number, h: number, threshold = INK): number {
  for (let y = h - 1; y >= 0; y--) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i] < threshold && data[i + 1] < threshold && data[i + 2] < threshold) return y;
    }
  }
  return -1;
}

/** 캔버스의 [from, to) 줄 가운데 그림·글자가 끝나는 줄 (아래에서부터 128줄씩 읽는다). 다 비었으면 -1 */
export function inkBottom(canvas: HTMLCanvasElement, from: number, to: number): number {
  const ctx = canvas.getContext("2d");
  if (!ctx) return -1;
  const w = canvas.width;
  for (let end = Math.min(to, canvas.height); end > from; end -= 128) {
    const start = Math.max(from, end - 128);
    const row = lastInkRow(ctx.getImageData(0, start, w, end - start).data, w, end - start);
    if (row >= 0) return start + row;
  }
  return -1;
}

/** 원본 (sx,sy,sw,sh) 부분을 너비 THUMB_WIDTH로 줄여 그린 뒤 여백을 걷어낸 캔버스. 그림이 없으면 null */
function trimmed(src: CanvasImageSource, r: Rect): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = THUMB_WIDTH;
  canvas.height = Math.max(1, Math.round((THUMB_WIDTH * r.sh) / r.sw));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, r.sx, r.sy, r.sw, r.sh, 0, 0, canvas.width, canvas.height);
  const box = inkBox(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  if (!box) return null;
  const bw = box.right - box.left + 1;
  const bh = box.bottom - box.top + 1;
  const out = document.createElement("canvas");
  out.width = bw + PAD * 2 + 1;
  out.height = bh + PAD * 2 + 1;
  const octx = out.getContext("2d");
  if (!octx) return null;
  octx.fillStyle = "#fff";
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(canvas, box.left, box.top, bw, bh, PAD, PAD, bw, bh);
  canvas.width = canvas.height = 0;
  return out;
}

/** 미리보기 캔버스: area(그림이 있는 곳, 원본 좌표)를 알면 그 부분, 가로 도면은 왼쪽 그림 부분, 아니면 쪽 전체. 그래도 못 만들면 null */
export function thumbCanvas(src: CanvasImageSource, w: number, h: number, area?: Rect | null): HTMLCanvasElement | null {
  if (!(w > 0 && h > 0)) return null;
  const part = area && area.sw > 0 && area.sh > 0 ? area : illustrationRect(w, h);
  return (part && trimmed(src, part)) || trimmed(src, { sx: 0, sy: 0, sw: w, sh: h });
}

export function canvasJpeg(canvas: HTMLCanvasElement, quality = 0.8): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("미리보기 변환 실패"))), "image/jpeg", quality),
  );
}

/** 저장할 미리보기 JPEG. 그림을 못 찾으면 null */
export async function thumbBlob(src: CanvasImageSource, w: number, h: number, area?: Rect | null): Promise<Blob | null> {
  const c = thumbCanvas(src, w, h, area);
  if (!c) return null;
  try {
    return await canvasJpeg(c);
  } finally {
    c.width = c.height = 0;
  }
}

export const thumbPath = (imagePath: string) => `thumbs/${imagePath}`;

/** 이미 있어서 실패한 업로드는 성공으로 본다 (같은 미리보기를 두 번 만든 경우) */
export function isAlreadyExists(err: { message?: string; statusCode?: string | number } | null | undefined): boolean {
  if (!err) return false;
  return String(err.statusCode ?? "") === "409" || /already exists|duplicate/i.test(err.message ?? "");
}

/** 1.2GB · 160MB · 820KB */
export function formatBytes(n: number): string {
  if (!(n > 0)) return "0MB";
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)}GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)}MB`;
  return `${Math.max(1, Math.round(n / 1024))}KB`;
}

/** 남은 장수와 지금까지 속도(장/초)로 「약 N분」. 속도를 모르면 한 장 0.4초로 어림한다 */
export function remainingText(left: number, perSecond?: number): string {
  if (left <= 0) return "곧 끝나요";
  const rate = perSecond && perSecond > 0 ? perSecond : 2.5;
  const min = Math.ceil(left / rate / 60);
  return min <= 1 ? "1분 안쪽" : `약 ${min}분`;
}

export function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export type StorageReport = {
  total_files: number;
  total_bytes: number;
  missing_thumbs: string[];
  orphans: string[];
  orphan_bytes: number;
};

/**
 * 도면 원본으로 저장할 그림. 선 그림은 WebP가 같은 크기 JPEG의 1/3쯤이라 WebP로 저장하고,
 * WebP를 못 만드는 브라우저(예전 사파리 등)에서는 지금처럼 JPEG로 저장한다.
 */
export async function pageImageBlob(canvas: HTMLCanvasElement): Promise<{ blob: Blob; ext: "webp" | "jpg"; type: string }> {
  const webp = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/webp", 0.8));
  if (webp && webp.type === "image/webp") return { blob: webp, ext: "webp", type: "image/webp" };
  const jpg = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  if (!jpg) throw new Error("이미지 변환 실패");
  return { blob: jpg, ext: "jpg", type: "image/jpeg" };
}
