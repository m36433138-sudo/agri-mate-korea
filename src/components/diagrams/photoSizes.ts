/** 올릴 실물 사진의 크기: 볼 때 쓰는 큰 것(긴 변 2400)과 목록에 쓰는 작은 것(640) */
export type Shrunk = { big: Blob; small: Blob };
type Canvas = HTMLCanvasElement | OffscreenCanvas;

export function fitEdge(w: number, h: number, edge: number): [number, number] {
  const s = Math.min(1, edge / Math.max(w, h));
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

/** 원본은 한 번만 줄여 큰 것을 만들고, 작은 것은 그 큰 것에서 만든다 (원본을 두 번 줄이면 휴대폰에서 오래 걸린다) */
export async function shrinkFrom(src: CanvasImageSource, w: number, h: number, make: (w: number, h: number) => Canvas, save: (c: Canvas, quality: number) => Promise<Blob>): Promise<Shrunk> {
  const draw = (from: CanvasImageSource, a: number, b: number) => {
    const c = make(a, b), g = c.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!g) throw new Error("사진을 줄일 수 없어요");
    g.imageSmoothingQuality = "medium";
    g.drawImage(from, 0, 0, a, b);
    return c;
  };
  const big = draw(src, ...fitEdge(w, h, 2400)), small = draw(big, ...fitEdge(big.width, big.height, 640));
  try {
    const [a, b] = await Promise.all([save(big, 0.85), save(small, 0.8)]);
    return { big: a, small: b };
  } finally { big.width = big.height = small.width = small.height = 0; }
}
