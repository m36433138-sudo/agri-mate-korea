/**
 * 도면 그림 속 번호(콜아웃) 찾기.
 * PDF에서 그림 번호가 글자가 아니라 선으로 그려진 책은 글자 층으로 읽을 수 없어서,
 * 숫자 크기의 검은 덩어리를 찾아 한 칸씩 잘라 OCR(tesseract, 숫자만)로 읽고
 * 그 쪽 부품표에 있는 번호와 맞는 것만 남긴다. 표에 없는 숫자는 버리므로 엉뚱한 부품으로 가지 않는다.
 * 만든 영역은 notes='ocr-auto' 로 표시해 한 번에 검토·되돌리기 할 수 있다.
 *
 * tesseract는 이 글씨체의 「11」을 늘 「1」로, 「41」을 자주 「4」로 읽는다(1을 빠뜨린다). 그대로 두면 11번 볼트가
 * 1번 부품으로 이어지므로, 글자 덩어리의 모양(shape)을 같이 보고 빠진 1을 채운다(withOnes).
 * 얀마 이앙기 책 한 권(266쪽)에서 잰 값: 「11」 130여 곳 모두 「1」이나 빈칸으로 읽힘, 글자 폭/높이는 1이 0.19–0.35, 나머지는 0.44부터.
 */

export const OCR_AUTO_NOTE = "ocr-auto";
const CALLOUT_RE = /^\d{1,3}(-\d{1,2})?$/;

export type Gray = { data: Uint8ClampedArray; width: number; height: number };
export type Box = { x: number; y: number; w: number; h: number; leftText?: boolean; single?: boolean; ring?: number; chain?: boolean; shape?: string }; // 픽셀
export type Region = { x0: number; y0: number; x1: number; y1: number }; // 픽셀, 끝 미포함
export type FoundCallout = Box & { no: string };
type Rect = { x: number; y: number; w: number; h: number };

/** RGBA → 어두운 점(1)/밝은 점(0) */
function darkMask(img: Gray, threshold = 140): Uint8Array {
  const { data, width, height } = img;
  const out = new Uint8Array(width * height);
  for (let k = 0, q = 0; q < out.length; k += 4, q++) {
    // 투명한 점은 바탕(흰색)으로 본다
    out[q] = data[k + 3] > 127 && data[k] * 0.3 + data[k + 1] * 0.59 + data[k + 2] * 0.11 < threshold ? 1 : 0;
  }
  return out;
}

type Comp = { x0: number; y0: number; x1: number; y1: number };

function components(mask: Uint8Array, W: number, H: number, r: Region): Comp[] {
  const lab = new Uint8Array(W * H);
  const comps: Comp[] = [];
  const stack: number[] = [];
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      const q = y * W + x;
      if (!mask[q] || lab[q]) continue;
      let x0 = x, y0 = y, x1 = x, y1 = y;
      lab[q] = 1;
      stack.push(q);
      while (stack.length) {
        const v = stack.pop()!;
        const vx = v % W, vy = (v - vx) / W;
        if (vx < x0) x0 = vx; if (vx > x1) x1 = vx;
        if (vy < y0) y0 = vy; if (vy > y1) y1 = vy;
        if (vx > r.x0 && mask[v - 1] && !lab[v - 1]) { lab[v - 1] = 1; stack.push(v - 1); }
        if (vx < r.x1 - 1 && mask[v + 1] && !lab[v + 1]) { lab[v + 1] = 1; stack.push(v + 1); }
        if (vy > r.y0 && mask[v - W] && !lab[v - W]) { lab[v - W] = 1; stack.push(v - W); }
        if (vy < r.y1 - 1 && mask[v + W] && !lab[v + W]) { lab[v + W] = 1; stack.push(v + W); }
      }
      comps.push({ x0, y0, x1, y1 });
    }
  }
  return comps;
}

/**
 * 숫자 한 글자 크기(높이 ≈ digitH)의 덩어리를 찾아 가로로 붙은 것끼리 묶는다(최대 4글자, 「11-1」 같은 줄표 포함).
 * 선·그림 조각은 크기와 모양으로 걸러진다.
 */
export function findNumberBoxes(img: Gray, region: Region, digitH: number): Box[] {
  const W = img.width, H = img.height;
  const r: Region = {
    x0: Math.max(0, Math.floor(region.x0)), y0: Math.max(0, Math.floor(region.y0)),
    x1: Math.min(W, Math.ceil(region.x1)), y1: Math.min(H, Math.ceil(region.y1)),
  };
  if (r.x1 <= r.x0 || r.y1 <= r.y0 || digitH < 4) return [];
  const mask = darkMask(img);
  const comps = components(mask, W, H, r);
  const glyphs = comps.filter((k) => {
    const h = k.y1 - k.y0 + 1, w = k.x1 - k.x0 + 1;
    const digit = h > digitH * 0.55 && h < digitH * 1.6 && w < h * 1.3 && w > h * 0.12;
    const dash = h < digitH * 0.35 && w > digitH * 0.25 && w < digitH * 0.9;
    return digit || dash;
  }).sort((a, b) => a.x0 - b.x0);

  const tall = (k: Comp) => k.y1 - k.y0 + 1;
  const narrow = (k: Comp) => k.x1 - k.x0 + 1 < tall(k) * 0.45;
  let groups: (Comp & { n: number; members: Comp[] })[] = [];
  for (const k of glyphs) {
    const cy = (k.y0 + k.y1) / 2;
    const g = groups.find((G) => k.x0 - G.x1 < digitH * 0.6 && k.x0 > G.x1 - 2 && Math.abs(cy - (G.y0 + G.y1) / 2) < digitH * 0.6);
    if (g) { g.x1 = Math.max(g.x1, k.x1); g.y0 = Math.min(g.y0, k.y0); g.y1 = Math.max(g.y1, k.y1); g.n++; g.members.push(k); }
    else groups.push({ ...k, n: 1, members: [k] });
  }
  // 「(3-1)」처럼 괄호 안에 든 번호: 양 끝의 괄호(가늘고 숫자보다 키가 큼)를 떼고 안쪽만 읽는다
  groups = groups.map((G) => {
    const digits = G.members.slice(1, -1).filter((k) => tall(k) > digitH * 0.55);
    const ends = [G.members[0], G.members[G.members.length - 1]];
    if (!digits.length || !ends.every((k) => narrow(k) && tall(k) > Math.max(...digits.map(tall)) * 1.12)) return G;
    const members = G.members.slice(1, -1);
    return { x0: Math.min(...members.map((k) => k.x0)), y0: Math.min(...members.map((k) => k.y0)), x1: Math.max(...members.map((k) => k.x1)), y1: Math.max(...members.map((k) => k.y1)), n: members.length, members };
  });
  // 글자마다 모양: 「1」·「7」 = 그 숫자처럼 생긴 것, 「-」 = 줄표, 「|」 = 가는 막대(1인지 선인지 모름), 「0」 = 그 밖의 숫자
  const shape = (G: { members: Comp[] }) => G.members.map((k) =>
    tall(k) <= digitH * 0.55 ? "-" : looksLikeSeven(mask, W, k) ? "7" : !narrow(k) ? "0" : looksLikeOne(mask, W, k) ? "1" : "|").join("");
  // 왼쪽 가까이에 글자 크기 덩어리가 있으면 「Fig 5」 같은 글자일 수 있다 → 읽을 때 왼쪽까지 넓혀 확인한다
  const leftText = (G: Comp & { members: Comp[] }) => {
    const cy = (G.y0 + G.y1) / 2;
    return glyphs.some((k) => !G.members.includes(k) && k.x1 < G.x0 && G.x0 - k.x1 < digitH * 1.6 && Math.abs((k.y0 + k.y1) / 2 - cy) < digitH * 0.5);
  };
  // 상자 둘레(글자 높이의 0.4만큼)에 있는 어두운 점의 비율: 그림 번호는 흰 곳에 혼자 서 있다
  const ring = (G: Comp) => {
    const m = Math.round(digitH * 0.4);
    const ex0 = Math.max(0, G.x0 - m), ey0 = Math.max(0, G.y0 - m), ex1 = Math.min(W - 1, G.x1 + m), ey1 = Math.min(H - 1, G.y1 + m);
    let dark = 0, area = 0;
    for (let y = ey0; y <= ey1; y++) {
      for (let x = ex0; x <= ex1; x++) {
        if (x >= G.x0 && x <= G.x1 && y >= G.y0 && y <= G.y1) continue;
        area++;
        dark += mask[y * W + x];
      }
    }
    return area ? Math.round((dark / area) * 1000) / 1000 : 0;
  };
  // 바로 위나 아래에 비슷한 조각이 이어지면 점선의 한 토막이다
  const chain = (G: Comp) => comps.some((k) => {
    if (k.x0 === G.x0 && k.y0 === G.y0 && k.x1 === G.x1 && k.y1 === G.y1) return false;
    const h = k.y1 - k.y0 + 1, w = k.x1 - k.x0 + 1;
    if (h < digitH * 0.3 || h > digitH * 2 || w > digitH) return false;
    if (k.x0 > G.x1 || k.x1 < G.x0) return false;
    const gap = k.y0 > G.y1 ? k.y0 - G.y1 : G.y0 - k.y1;
    return gap >= 0 && gap < digitH * 1.2;
  });
  return groups
    .filter((G) => G.n <= 4 && G.y1 - G.y0 > digitH * 0.55)
    .map((G) => ({ x: G.x0, y: G.y0, w: G.x1 - G.x0 + 1, h: G.y1 - G.y0 + 1, leftText: leftText(G), single: G.n === 1, ring: ring(G), chain: G.n === 1 && chain(G), shape: shape(G) }));
}

/** 숫자 「1」은 곧은 막대의 왼쪽 위에만 갈고리가 있다 (점선 조각·나란한 선에는 없다) */
function looksLikeOne(mask: Uint8Array, W: number, k: Comp): boolean {
  const h = k.y1 - k.y0 + 1;
  const left = (y: number) => { for (let x = k.x0; x <= k.x1; x++) if (mask[y * W + x]) return x; return -1; };
  const right = (y: number) => { for (let x = k.x1; x >= k.x0; x--) if (mask[y * W + x]) return x; return -1; };
  // 막대: 가운데부터 아래까지 왼쪽·오른쪽 끝이 거의 그대로
  const from = k.y0 + Math.ceil(h * 0.5), to = k.y1 - 1;
  let l0 = Infinity, l1 = -1, r0 = Infinity, r1 = -1;
  for (let y = from; y <= to; y++) {
    const l = left(y), r = right(y);
    if (l < 0) return false;
    l0 = Math.min(l0, l); l1 = Math.max(l1, l); r0 = Math.min(r0, r); r1 = Math.max(r1, r);
  }
  if (to < from || l1 - l0 > 1 || r1 - r0 > 1 || k.x1 - r1 > 1) return false;
  // 갈고리: 위쪽 절반 어딘가가 막대보다 왼쪽으로 튀어나온다
  let hook = Infinity;
  for (let y = k.y0; y < from; y++) { const l = left(y); if (l >= 0) hook = Math.min(hook, l); }
  return l0 - hook >= Math.max(1, h * 0.06);
}

/** 숫자 「7」은 맨 위에만 가로줄이 있고 그 밑은 오른쪽 위에서 왼쪽 아래로 내려오는 한 줄이다 */
function looksLikeSeven(mask: Uint8Array, W: number, k: Comp): boolean {
  const h = k.y1 - k.y0 + 1, w = k.x1 - k.x0 + 1;
  if (w < h * 0.36 || w > h * 0.75) return false;
  const ink = (y: number) => {
    let first = -1, last = -1, n = 0;
    for (let x = k.x0; x <= k.x1; x++) if (mask[y * W + x]) { if (first < 0) first = x; last = x; n++; }
    return { first, last, n };
  };
  let top = 0;
  for (let y = k.y0; y < k.y0 + Math.max(2, Math.ceil(h * 0.18)); y++) top = Math.max(top, ink(y).n);
  if (top < w * 0.8) return false;
  let high = 0, low = 0;
  for (let y = k.y0 + Math.ceil(h * 0.35); y <= k.y1; y++) {
    const r = ink(y);
    if (r.n === 0 || r.last - r.first + 1 !== r.n || r.n > w * 0.58) return false; // 끊긴 곳·넓은 곳이 있으면 9·4·2·5
    if (!high) high = r.first + r.last;
    low = r.first + r.last;
  }
  return high - low >= w * 0.2;
}

/**
 * 읽은 글자와 덩어리 모양을 맞춰 빠진 「1」을 채운다: 「11」 → 「1」(또는 빈칸), 「41」 → 「4」, 「11-1」 → 「1-1」로 읽히는 것.
 * 7처럼 생긴 글자를 1로 읽었으면 7로 고친다. 덩어리보다 적게 읽었는데 빠진 1로 설명되지 않으면(「44」 → 「4」) 믿지 않는다(빈칸).
 */
export function withOnes(shape: string | undefined, text: string): string {
  // 7 하나뿐인데 옆의 짧은 선까지 「17」로 읽은 것
  if (shape && shape.length < text.length && shape.includes("7") && /^[17-]+$/.test(shape) && text.replace(/1/g, "") === shape.replace(/1/g, "")) return shape;
  if (!shape || shape.length < text.length || !text && !shape.includes("1")) return text;
  const seven = (k: number, t: string) => (shape[k] === "7" && t === "1" ? "7" : t);
  if (shape.length === text.length) return [...text].map((t, k) => seven(k, t)).join("");
  // 1처럼 생긴 덩어리는 읽힌 1을 쓰거나(있으면) 빠진 것으로 보고, 나머지는 읽힌 글자를 하나씩 가져간다
  const fits = (k: number, i: number): string | null => {
    if (k === shape.length) return i === text.length ? "" : null;
    const s = shape[k], t = text[i];
    if (s === "1") {
      const rest = (t === "1" ? fits(k + 1, i + 1) : null) ?? fits(k + 1, i);
      return rest === null ? null : `1${rest}`;
    }
    if (t === undefined || (s === "-") !== (t === "-") || (t === "1" && s !== "7")) return null;
    const rest = fits(k + 1, i + 1);
    return rest === null ? null : seven(k, t) + rest;
  };
  return (shape.includes("|") ? null : fits(0, 0)) ?? "";
}

/** 믿고 쓸 만큼 또렷한가: 둘레에 선이 많으면(볼트 구멍·와셔를 8·9로 읽는 자리) 더 자신 있게 읽혔을 때만 받는다 */
export function isClearRead(b: Pick<Box, "ring" | "shape">, text: string, confidence: number): boolean {
  const ring = b.ring ?? 0;
  if (/^11+$/.test(text) && b.shape === text) return ring <= 0.15; // 1 모양을 눈으로 확인했으니 읽은 점수는 보지 않는다
  return confidence > (ring > 0.17 ? 92 : ring > 0.1 ? 80 : 50);
}

/** 「1」 한 글자는 점선 조각·짧은 선과 똑같이 생겼다: 둘레에 선이 지나가거나(그림 속) 위아래로 조각이 이어지면(점선) 번호로 보지 않는다 */
export const LONE_ONE_RING = 0.035;
export function isLikelyLine(b: Box, text: string): boolean {
  return text === "1" && !!b.single && ((b.ring ?? 0) > LONE_ONE_RING || !!b.chain);
}

/** 상자 안의 글자만 흰 바탕에 옮기고 작은 글자는 키워서 OCR에 넘긴다 */
function cropCanvas(src: HTMLCanvasElement, b: Box, digitH: number): HTMLCanvasElement {
  const scale = digitH < 28 ? Math.min(3, 32 / digitH) : 1;
  const pad = Math.round(digitH * 0.5 * scale);
  const c = document.createElement("canvas");
  c.width = Math.round((b.w + 2) * scale) + pad * 2;
  c.height = Math.round((b.h + 2) * scale) + pad * 2;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingEnabled = true;
  g.drawImage(src, b.x - 1, b.y - 1, b.w + 2, b.h + 2, pad, pad, (b.w + 2) * scale, (b.h + 2) * scale);
  return c;
}

const DIGITS = { tessedit_char_whitelist: "0123456789-" };
const ANY = { tessedit_char_whitelist: "" };

type OcrWorker = {
  recognize: (img: HTMLCanvasElement) => Promise<{ data: { text: string; confidence: number } }>;
  setParameters: (p: Record<string, string>) => Promise<unknown>;
  terminate: () => Promise<unknown>;
};

/** 숫자만 읽는 OCR 일꾼. 무거우니 필요할 때만 불러오고, 다 쓰면 terminate 한다. */
export async function createDigitReader(): Promise<OcrWorker> {
  const { createWorker, PSM } = await import("tesseract.js");
  const w = (await createWorker("eng", 1)) as unknown as OcrWorker;
  await w.setParameters({ tessedit_pageseg_mode: String(PSM.SINGLE_LINE), ...DIGITS });
  return w;
}

/** 왼쪽에 글자가 붙어 있는지 넓혀서 읽어 본다: 영문자가 나오면(「Fig 5」) 그림 번호가 아니다 */
async function hasLetterBefore(reader: OcrWorker, canvas: HTMLCanvasElement, b: Box, digitH: number) {
  const wide: Box = { x: Math.max(0, Math.round(b.x - digitH * 2.5)), y: b.y, w: b.w + Math.round(Math.min(b.x, digitH * 2.5)), h: b.h };
  await reader.setParameters(ANY);
  try {
    const { text } = await readBox(reader, canvas, wide, digitH);
    return /[A-Za-z]{2}|Fig/i.test(text);
  } finally {
    await reader.setParameters(DIGITS);
  }
}

async function readBox(reader: OcrWorker, canvas: HTMLCanvasElement, b: Box, digitH: number) {
  const crop = cropCanvas(canvas, b, digitH);
  try {
    const { data } = await reader.recognize(crop);
    return { text: data.text.replace(/\s/g, ""), confidence: data.confidence };
  } finally {
    crop.width = crop.height = 0;
  }
}

/**
 * 그림 쪽(region)에서 번호를 찾아 읽는다. valid(그 쪽 부품표 번호)에 있는 것만 돌려준다.
 * 같은 번호가 그림에 여러 번 나오면 모두 돌려준다(같은 부품을 여러 군데 가리키는 경우).
 */
export async function findCallouts(
  reader: OcrWorker,
  canvas: HTMLCanvasElement,
  opts: { region: Region; digitH: number; valid: Set<string>; words?: Rect[]; signal?: AbortSignal; onProgress?: (done: number, total: number) => void },
): Promise<FoundCallout[]> {
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  const img = g.getImageData(0, 0, canvas.width, canvas.height);
  // PDF에 글자로 들어 있는 자리(도면 제목, 아래 「비고」)는 그림 번호가 아니다
  const boxes = findNumberBoxes(img, opts.region, opts.digitH)
    .filter((b) => !opts.words?.some((t) => b.x < t.x + t.w && t.x < b.x + b.w && b.y < t.y + t.h && t.y < b.y + b.h));
  const out: FoundCallout[] = [];
  for (let i = 0; i < boxes.length; i++) {
    if (opts.signal?.aborted) break;
    const r = await readBox(reader, canvas, boxes[i], opts.digitH);
    const no = withOnes(boxes[i].shape, r.text);
    if (opts.valid.has(no) && isClearRead(boxes[i], no, r.confidence) && !isLikelyLine(boxes[i], no) && !(boxes[i].leftText && await hasLetterBefore(reader, canvas, boxes[i], opts.digitH))) {
      const { x, y, w, h } = boxes[i];
      out.push({ x, y, w, h, no });
    }
    opts.onProgress?.(i + 1, boxes.length);
  }
  return out;
}

/**
 * 이미 등록된 도면용: 부품표 줄(부품번호 상자) 왼쪽의 「번호」 칸을 읽어 번호 → 부품번호 표를 만든다.
 * 같은 번호가 두 줄이면 처음 줄을 쓴다(PDF 등록 때와 같은 규칙).
 */
export async function readRefColumn(
  reader: OcrWorker,
  canvas: HTMLCanvasElement,
  rows: (Box & { code: string })[],
  signal?: AbortSignal,
): Promise<Map<string, string>> {
  const img = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
  const read: { row: Box & { code: string }; no: string }[] = [];
  const sorted = [...rows].sort((a, b) => a.y - b.y);
  for (const row of sorted) {
    if (signal?.aborted) break;
    // 번호 칸은 부품번호 왼쪽(사이에 「레벨」 칸이 있는 책도 있다): 글자 높이의 7배 폭에서 숫자 덩어리를 찾아 맨 왼쪽 것을 읽는다
    const digitH = row.h * 0.7;
    const box = findNumberBoxes(img, { x0: row.x - row.h * 7, y0: row.y, x1: row.x - 1, y1: row.y + row.h }, digitH)
      .sort((a, b) => a.x - b.x)[0];
    if (!box) continue;
    const r = await readBox(reader, canvas, box, digitH);
    const no = withOnes(box.shape, r.text);
    if (isClearRead(box, no, r.confidence) && CALLOUT_RE.test(no)) read.push({ row, no });
  }
  const refs = new Map<string, string>();
  for (const { row, no } of keepAscending(read)) if (!refs.has(no)) refs.set(no, row.code);
  return refs;
}

/**
 * 부품표 번호는 위에서 아래로 커진다. 잘못 읽은 줄(앞뒤와 순서가 안 맞는 번호)은 버린다:
 * 칸(가로 위치)별로 가장 긴 「줄어들지 않는」 번호 순서만 남긴다.
 */
export function keepAscending<T extends { row: Box; no: string }>(items: T[]): T[] {
  const cols: T[][] = [];
  for (const it of [...items].sort((a, b) => a.row.x - b.row.x)) {
    const col = cols.find((c) => Math.abs(c[0].row.x - it.row.x) < it.row.h * 2);
    if (col) col.push(it); else cols.push([it]);
  }
  const key = (no: string) => { const [a, b = "0"] = no.split("-"); return Number(a) * 100 + Number(b); };
  const out: T[] = [];
  for (const col of cols) {
    col.sort((a, b) => a.row.y - b.row.y);
    const len = col.map(() => 1), prev = col.map(() => -1);
    for (let i = 0; i < col.length; i++) {
      for (let j = 0; j < i; j++) {
        if (key(col[j].no) <= key(col[i].no) && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; }
      }
    }
    let best = len.indexOf(Math.max(...len));
    const keep: T[] = [];
    while (best >= 0) { keep.unshift(col[best]); best = prev[best]; }
    out.push(...keep);
  }
  return out;
}

export type CalloutHotspot = {
  part_code: string; part_name: string | null; callout_no: string; notes: string;
  x: number; y: number; w: number; h: number; // %
};

const pct = (v: number, total: number) => Math.round((v / total) * 10000) / 100;

/** 찾은 번호 → 누를 수 있는 동그란 영역(%). 이미 같은 자리에 같은 번호가 있으면 건너뛴다. */
export function calloutHotspots(
  found: FoundCallout[],
  refs: Map<string, string>,
  width: number,
  height: number,
  existing: { callout_no?: string | null; x: number; y: number; w: number; h: number }[] = [],
): CalloutHotspot[] {
  const out: CalloutHotspot[] = [];
  const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const f of found) {
    const code = refs.get(f.no);
    if (!code) continue;
    const r = Math.max(f.w, f.h) / 2 + Math.max(4, f.h * 0.35);
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    const spot = {
      part_code: code, part_name: null, callout_no: f.no, notes: OCR_AUTO_NOTE,
      x: Math.max(0, pct(cx - r, width)), y: Math.max(0, pct(cy - r, height)),
      w: pct(r * 2, width), h: pct(r * 2, height),
    };
    if ([...existing, ...out].some((e) => e.callout_no === f.no && overlaps(e, spot))) continue;
    out.push(spot);
  }
  return out;
}

type SavedHotspot = { id?: string; fitment?: { no?: string | null } | null; part_code: string; callout_no?: string | null; target_diagram_id?: string | null; notes?: string | null; x: number; y: number; w: number; h: number };

export type CalloutFix = { id: string; callout_no: string; part_code: string };

/** 같은 자리에 자동으로 달아 둔 번호가 이번에 읽은 것과 다르면(11을 1로 읽었던 것) 새로 달지 않고 그 번호를 고친다 */
export function splitFixes(spots: CalloutHotspot[], existing: SavedHotspot[]): { spots: CalloutHotspot[]; fixes: CalloutFix[] } {
  const fixes: CalloutFix[] = [], rest: CalloutHotspot[] = [];
  for (const s of spots) {
    const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
    const old = existing.find((h) => h.id && h.notes === OCR_AUTO_NOTE && h.callout_no && h.callout_no !== s.callout_no && cx > h.x && cx < h.x + h.w && cy > h.y && cy < h.y + h.h);
    if (old?.id) fixes.push({ id: old.id, callout_no: s.callout_no, part_code: s.part_code }); else rest.push(s);
  }
  return { spots: rest, fixes };
}

/**
 * 이미 등록된 도면에서 번호 찾기: 부품표 줄(번호 없는 부품 영역)의 왼쪽 「번호」 칸을 읽어 번호표를 만들고,
 * 표 왼쪽 그림에서 그 번호들을 찾아 새 영역을 돌려준다. 이미 있는 그림 번호 영역은 번호표에 먼저 쓴다.
 */
export async function findCalloutsForDiagram(
  canvas: HTMLCanvasElement,
  hotspots: SavedHotspot[],
  opts: { signal?: AbortSignal; onStep?: (msg: string) => void } = {},
): Promise<{ spots: CalloutHotspot[]; fixes: CalloutFix[]; refs: number; reason?: string }> {
  const W = canvas.width, H = canvas.height;
  const px = (h: SavedHotspot) => ({ x: (h.x / 100) * W, y: (h.y / 100) * H, w: (h.w / 100) * W, h: (h.h / 100) * H });
  const rows = hotspots
    .filter((h) => !h.callout_no && !h.target_diagram_id && h.part_code)
    .map((h) => ({ ...px(h), code: h.part_code, no: h.fitment?.no ?? null }));
  if (rows.length < 2) return { spots: [], fixes: [], refs: 0, reason: "부품표 줄(부품번호 영역)이 2개 이상 있어야 번호를 맞출 수 있어요" };
  const rowH = [...rows.map((r) => r.h)].sort((a, b) => a - b)[rows.length >> 1];
  // 부품표 칸: 줄 영역이 모인 가로 위치. 그림은 그 왼쪽(번호 칸 앞)까지.
  const xs = rows.map((r) => r.x).sort((a, b) => a - b);
  const medX = xs[xs.length >> 1];
  const tableRows = rows.filter((r) => Math.abs(r.x - medX) < W * 0.08);
  const tableX = Math.min(...tableRows.map((r) => r.x));
  // 얀마 책처럼 줄마다 번호를 적어 둔 도면은 번호 칸을 다시 읽지 않는다 (그런 줄의 영역은 번호 칸부터 시작한다)
  const known = tableRows.every((r) => r.no);
  const drawRight = known ? tableX : tableX - rowH * 7;
  if (drawRight < W * 0.15) return { spots: [], fixes: [], refs: 0, reason: "부품표 왼쪽에 그림이 없어요" };

  const reader = await createDigitReader();
  try {
    const refs = new Map<string, string>();
    if (known) for (const r of [...tableRows].sort((a, b) => a.y - b.y)) if (r.no && !refs.has(r.no)) refs.set(r.no, r.code);
    if (!known) {
      for (const h of hotspots) if (h.callout_no && !h.target_diagram_id && h.part_code && !refs.has(h.callout_no)) refs.set(h.callout_no, h.part_code);
      opts.onStep?.("부품표 번호 읽는 중…");
      const read = await readRefColumn(reader, canvas, tableRows, opts.signal);
      for (const [no, code] of read) if (!refs.has(no)) refs.set(no, code);
    }
    if (!refs.size) return { spots: [], fixes: [], refs: 0, reason: "부품표의 번호 칸을 읽지 못했어요" };
    const found = await findCallouts(reader, canvas, {
      region: { x0: 0, y0: 0, x1: drawRight, y1: H },
      digitH: Math.max(8, rowH * 0.75),
      valid: new Set(refs.keys()),
      signal: opts.signal,
      onProgress: (d, t) => opts.onStep?.(`그림 번호 읽는 중… ${d}/${t}`),
    });
    return { ...splitFixes(calloutHotspots(found, refs, W, H, hotspots), hotspots), refs: refs.size };
  } finally {
    await reader.terminate();
  }
}
