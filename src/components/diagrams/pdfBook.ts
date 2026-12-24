import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { supabase } from "@/integrations/supabase/client";
import { DIAGRAM_BUCKET } from "@/hooks/useDiagrams";
import { inkBottom, isAlreadyExists, pageImageBlob, thumbBlob, thumbPath, type Rect } from "@/lib/diagramThumb";
import { createDigitReader, findCallouts, calloutHotspots } from "@/lib/calloutOcr";
import {
  extractPageTable, drawingArea, figureHeading, figureLabel, isIndexPage, jdCover, leadTitle, pageDocId, contentBottom, pageSlice, stackHotspot,
  YANMAR_CODE_RE, type PageText, type PageTable, type PdfPageReport, type PlanPage, type PlannedFigure,
} from "@/lib/pdfDiagramExtract";
import { continueConditions, coverEdition, relatedRows, type CatalogRow, type Fitment, type ModelColumn } from "@/lib/yanmarCatalog";
import type { Catalog } from "@/lib/diagramCatalog";
import { sendQueue } from "@/lib/sendQueue";

/** 부품책 PDF 읽기(글자)와 도면으로 올리기. 한 권씩 등록하는 창과 얀마 책 여러 권 창이 같이 쓴다. */

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const importPage = supabase.rpc.bind(supabase) as unknown as (
  fn: "import_diagram_page", args: { p_page: Catalog & Record<string, unknown>; p_spots: Record<string, unknown>[] }
) => Promise<{ error: { code: string; message: string } | null }>;

/** 글자 위치를 화면 좌표(회전 반영)로: 90° 돌린 얀마 책도 상자가 제자리에 */
async function pageText(page: pdfjs.PDFPageProxy): Promise<{ items: PageText[]; vw: number; vh: number }> {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items: PageText[] = [];
  for (const i of tc.items) {
    if (!("str" in i) || !i.str.trim()) continue;
    const m = pdfjs.Util.transform(vp.transform, i.transform);
    const h = Math.hypot(m[2], m[3]) || i.height || 6;
    items.push({ str: i.str, x: m[4], y: m[5] - h, w: i.width || i.str.length * h * 0.55, h });
  }
  return { items, vw: vp.width, vh: vp.height };
}

/** 얀마 책의 「Fig.12 연료탱크」 제목 (없으면 null) */
function figTitle(items: PageText[]): string | null {
  const fig = items.filter(i => /^Fig\.?\s*\d+/i.test(i.str.trim())).sort((a, b) => a.x - b.x)[0];
  if (!fig) return null;
  const words = items.filter(i => i.x >= fig.x && i.x < fig.x + 380 && Math.abs(i.y + i.h - fig.y - fig.h) < fig.h / 2);
  return words.sort((a, b) => a.x - b.x).map(i => i.str.trim()).join(" ").slice(0, 120);
}

type Continuation = { fig: string; row: Fitment } | undefined;

function connectPages(previous: Continuation, table: PageTable, items: PageText[]): Continuation {
  if (!table.columns) return;
  const fig = figTitle(items)?.match(/^Fig\.?\s*\d+/i)?.[0];
  if (previous && previous.fig === fig) continueConditions(previous.row, items, table.columns);
  const last = table.hotspots.filter(h => h.fitment).pop()?.fitment;
  if (fig && last && items.some(i => i.str.includes("++ CONTINUE ++"))) return { fig, row: last };
}

export type PageInfo = { vw: number; vh: number; table: PageTable; codes: number; title: string | null; heading: string | null; bottom: number;
  /** 부품표 왼쪽(그림 쪽)에 글자로 들어 있는 자리: 제목·비고. 그림 번호로 읽지 않는다 */
  words: { x: number; y: number; w: number; h: number }[] };

/** 잠깐 끊긴 연결(코드 없는 오류·5xx)이면 true — 권한·형식 오류는 다시 해도 같다 */
function transient(e: { code?: string; message?: string; statusCode?: string | number; status?: number } | null | undefined): boolean {
  if (!e) return false;
  const status = Number(e.statusCode ?? e.status ?? 0);
  return status >= 500 || /fetch|network|timeout|gateway|<none>|load failed/i.test(e.message ?? "") || (!e.code && !status);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ReadBook = {
  pages: number;
  info: Map<number, PageInfo>;
  plan: PlanPage[];
  reports: PdfPageReport[];
  edition: string;
  /** 존디어 표지에서 읽은 기종·책 번호 */
  jd: ReturnType<typeof jdCover>;
  /** 설계 변경 기호가 있는 줄 (미리보기용) */
  changes: { page: number; row: CatalogRow; rows: CatalogRow[] }[];
};

export const openPdf = async (file: File) => pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
type Pdf = Awaited<ReturnType<typeof openPdf>>;

/** 표지의 책 번호·판본만 빨리 본다 (얀마 책이 아니면 빈 글자) */
export async function readCover(file: File): Promise<string> {
  const pdf = await openPdf(file);
  try { return coverEdition((await pageText(await pdf.getPage(1))).items); } finally { await pdf.destroy(); }
}

/** 책 전체의 글자를 읽어 쪽마다 부품표·제목을 뽑는다 (아직 아무것도 올리지 않는다) */
export async function readBook(pdf: Pdf, opts: { loose: boolean; jd: boolean }, onPage?: (n: number, total: number) => void): Promise<ReadBook> {
  const out: ReadBook = { pages: pdf.numPages, info: new Map(), plan: [], reports: [], edition: "", jd: null, changes: [] };
  let continuation: Continuation;
  let jd = opts.jd;
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const { items, vw, vh } = await pageText(page);
    if (n === 1) {
      out.edition = coverEdition(items);
      out.jd = jdCover(items, vh);
      jd ||= !!out.jd;
    }
    const table = extractPageTable(items, vw, vh, { loose: opts.loose });
    const codes = table.hotspots.filter((h) => !h.callout_no).length;
    continuation = connectPages(continuation, table, items);
    const rows = table.hotspots.flatMap(h => h.fitment ? [{ code: h.part_code, data: h.fitment }] : []);
    for (const row of rows) if (row.data.change) out.changes.push({ page: n, row, rows: relatedRows(rows, row.code, row.data.no) });
    const title = figTitle(items) ?? leadTitle(items, vw, vh);
    // 존디어 그림 이름(「Inlet Valve / Priority 1, …」): 그림 쪽과 다음 부품표 쪽을 묶는 데도 쓴다
    const heading = !title && jd ? figureHeading(items, vw, vh) : null;
    out.info.set(n, { vw, vh, table, codes, title, heading, bottom: contentBottom(items, vh),
      // 부품표가 없는 그림 쪽(존디어)은 번호가 글자로 들어 있기도 해서 숫자만 있는 낱말은 남긴다
      words: items.filter((i) => codes === 0 ? !/^\d{1,3}(-\d{1,2})?$/.test(i.str.trim()) : i.x < table.tableLeft).map(({ x, y, w, h }) => ({ x, y, w, h })) });
    out.reports.push({ page: n, textCount: items.length, yanmarCodes: items.filter((i) => YANMAR_CODE_RE.test(i.str.trim().toUpperCase())).length, looseCodes: codes });
    out.plan.push({ n, cover: n === 1 && !!out.edition, yanmarTable: !!table.columns, index: isIndexPage(items, vh), codes, spots: table.hotspots.length, title: title ?? heading, docId: pageDocId(items, vh), textCount: items.length });
    page.cleanup();
    if (n % 10 === 0 || n === pdf.numPages) onPage?.(n, pdf.numPages);
  }
  return out;
}

export type UploadCount = { diagrams: number; parts: number; imageOnly: number; callouts: number; bytes: number; skipped: number };
export type UploadOptions = {
  fileName: string; model: string; machineType: string | null; maker: string; catalog: Catalog;
  ocr: boolean;
  /** 이미 올린 쪽 (건너뛴다) */
  already: Set<string>;
  onProgress: (done: number, total: number, count: UploadCount, note: string) => void;
  /** true면 다음 도면부터 멈춘다 (올린 것은 남고, 다시 하면 이어서 올린다) */
  stopped?: () => boolean;
};

/** 도면마다 그림을 만들어(존디어처럼 그림 쪽 + 부품표 쪽이면 위아래로 이어 붙여) 올린다. count는 끊겨도 올린 만큼 남는다 */
export async function uploadFigures(pdf: Pdf, info: Map<number, PageInfo>, figures: PlannedFigure[], o: UploadOptions, count: UploadCount) {
  const base = o.fileName.replace(/\.pdf$/i, "");
  let reader: Awaited<ReturnType<typeof createDigitReader>> | null = null;
  // 그림은 한 장씩 만들고, 다 만든 도면은 다음 장을 만드는 동안 보낸다 (보내는 시간이 절반을 넘는다)
  const queue = sendQueue(3);
  let finished = 0;
  try {
  for (const fig of figures) {
    if (o.stopped?.()) break;
    const label = figureLabel(fig.pages);
    if (o.already.has(label)) {
      count.skipped++;
      o.onProgress(++finished, figures.length, count, `이미 올린 ${count.skipped}장 건너뜀`);
      continue;
    }
    const W = 2400;
    const hotspots: Record<string, unknown>[] = [];
    const refs = new Map<string, string>();
    let canvas: HTMLCanvasElement;
    let offset = 0, textCallouts = 0, digitH = 0;
    let area: Rect | null = null;
    const segs: { n: number; p: PageInfo; s: number; y0: number; y1: number; px: number; slice: HTMLCanvasElement | null; offset: number }[] = [];
    if (fig.pages.length === 1 && !fig.crop) {
      // 한 쪽 그대로 (얀마 등): 지금까지처럼 바로 그린다
      const n = fig.pages[0], p = info.get(n)!, s = W / p.vw;
      const page = await pdf.getPage(n);
      const vp = page.getViewport({ scale: s });
      canvas = document.createElement("canvas");
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      await page.render({ canvasContext: canvas.getContext("2d")!, viewport: vp }).promise;
      page.cleanup();
      segs.push({ n, p, s, y0: 0, y1: p.vh, px: canvas.height, slice: null, offset: 0 });
    } else {
      // 그림 쪽 + 부품표 쪽: 쪽마다 그린 뒤 아래쪽 쪽 번호와 빈 곳을 잘라 위아래로 잇는다
      for (const n of fig.pages) {
        const p = info.get(n)!, s = W / p.vw;
        const page = await pdf.getPage(n);
        const vp = page.getViewport({ scale: s });
        const tmp = document.createElement("canvas");
        tmp.width = Math.round(vp.width);
        tmp.height = Math.round(vp.height);
        await page.render({ canvasContext: tmp.getContext("2d", { willReadFrequently: true })!, viewport: vp }).promise;
        page.cleanup();
        const { y0, y1: y1Page } = pageSlice(p, fig.crop);
        let y1 = y1Page;
        const ink = inkBottom(tmp, Math.round(y0 * s), Math.round(y1 * s));
        if (ink >= 0) y1 = Math.min(y1, ink / s + p.vh * 0.015);
        const px = Math.max(1, Math.round((y1 - y0) * s));
        const slice = document.createElement("canvas");
        slice.width = W;
        slice.height = px;
        slice.getContext("2d")!.drawImage(tmp, 0, Math.round(y0 * s), tmp.width, px, 0, 0, W, px);
        tmp.width = tmp.height = 0;
        segs.push({ n, p, s, y0, y1, px, slice, offset: 0 });
      }
      canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = segs.reduce((t, g) => t + g.px, 0);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      let at = 0;
      for (const g of segs) {
        ctx.drawImage(g.slice!, 0, at);
        at += g.px;
        g.slice!.width = g.slice!.height = 0;
      }
    }
    const stacked = segs.length > 1 || fig.crop;
    for (const g of segs) {
      g.offset = offset;
      const seg = { vh: g.p.vh * g.s, y0: g.y0 * g.s, offset };
      for (const h of g.p.table.hotspots) {
        // 잘라낸 아래쪽에 걸친 번호는 뺀다 (쪽 번호 띠 등)
        if (stacked && ((h.y as number) / 100) * g.p.vh > g.y1) continue;
        hotspots.push(stacked ? stackHotspot(h, seg, canvas.height) : h);
      }
      for (const [no, code] of g.p.table.refs) if (!refs.has(no)) refs.set(no, code);
      textCallouts += g.p.table.textCallouts;
      if (!digitH && g.p.codes > 0) digitH = g.p.table.textHeight * g.s * 0.95;
      // 그림이 있는 곳: 첫 쪽(그림 쪽)의 그림 부분
      if (!area) {
        const a = drawingArea(g.p.table, g.p.vw, g.p.vh);
        const top = Math.max(a.y0, g.y0), bottom = Math.min(a.y1, g.y1);
        if (bottom > top) area = { sx: a.x0 * g.s, sy: (top - g.y0) * g.s + offset, sw: (a.x1 - a.x0) * g.s, sh: (bottom - top) * g.s };
      }
      offset += g.px;
    }
    const hasTable = segs.some((g) => g.p.codes > 0);
    const first = fig.pages[0];
    // 그림 번호가 글자가 아니라 그림으로 박힌 쪽: OCR로 찾아 부품표 번호와 맞춘다 (notes='ocr-auto')
    if (o.ocr && hasTable && textCallouts === 0 && refs.size > 0 && area && digitH > 0) {
      try {
        o.onProgress(finished, figures.length, count, reader ? `${label}쪽 그림 번호 읽는 중…` : "글자 읽기 도구 준비 중…");
        reader ??= await createDigitReader();
        const found = await findCallouts(reader, canvas, {
          region: { x0: area.sx, y0: area.sy, x1: area.sx + area.sw, y1: area.sy + area.sh },
          digitH,
          valid: new Set(refs.keys()),
          words: segs.flatMap((g) => g.p.words.map((t) => ({ x: t.x * g.s, y: (t.y - g.y0) * g.s + g.offset, w: t.w * g.s, h: t.h * g.s }))),
        });
        const spots = calloutHotspots(found, refs, canvas.width, canvas.height);
        hotspots.push(...spots);
        count.callouts += spots.length;
      } catch (e) {
        console.warn("그림 번호 OCR 실패, 부품표만 등록", e);
      }
    }
    const img = await pageImageBlob(canvas);
    // 목록용 작은 미리보기도 같이 만든다 (없으면 목록이 원본을 받아 잘라 보여 줘야 한다)
    const thumb = await thumbBlob(canvas, canvas.width, canvas.height, fig.crop ? area : null).catch(() => null);
    canvas.width = canvas.height = 0;
    const path = `pdf-import/${Date.now()}-${first}-${Math.random().toString(36).slice(2, 6)}.${img.ext}`;
    const head = fig.titlePage ? info.get(fig.titlePage) : undefined;
    // 존디어 그림 이름은 쪽 번호를 앞에 붙인다 (「p.696 Inlet Valve / …」: 책 쪽으로도 찾게)
    const title = head?.title || (head?.heading ? `p.${first} ${head.heading}` : `${base} p.${first}`);
    await queue.add(async () => {
      const putImage = async () => {
        for (let attempt = 0; ; attempt++) {
          const { error: upErr } = await supabase.storage.from(DIAGRAM_BUCKET).upload(path, img.blob, { contentType: img.type });
          // 응답만 끊겨 이미 저장된 경우는 「이미 있음」으로 온다
          if (!upErr || (attempt > 0 && isAlreadyExists(upErr))) break;
          if (attempt >= 3 || !transient(upErr)) throw upErr;
          await wait(3000 * (attempt + 1));
        }
      };
      const putThumb = async () => {
        if (!thumb) return;
        const { error: tErr } = await supabase.storage.from(DIAGRAM_BUCKET).upload(thumbPath(path), thumb, { contentType: "image/jpeg" });
        if (tErr && !isAlreadyExists(tErr)) console.warn("미리보기 저장 실패 (도면은 등록됨)", tErr);
      };
      await Promise.all([putImage(), putThumb().catch((e) => console.warn("미리보기 저장 실패 (도면은 등록됨)", e))]);
      count.bytes += img.blob.size;
      for (let attempt = 0; ; attempt++) {
        const { error: dErr } = await importPage("import_diagram_page", {
          p_page: {
            ...o.catalog, title: `${title} (${o.model})`, model_name: o.model, machine_type: o.machineType,
            manufacturer: o.maker, image_path: path, sort_order: first,
            notes: hasTable ? `${o.fileName} ${label}쪽 자동 등록` : `${o.fileName} ${label}쪽 · 글자 없는 쪽(스캔) — 번호는 영역 편집으로 지정`,
          },
          p_spots: hotspots,
        });
        if (!dErr) break;
        if (transient(dErr) && attempt < 3) {
          // 응답만 끊긴 것일 수 있다: 이 그림으로 저장된 도면이 있으면 성공으로 보고, 없을 때만 다시 보낸다
          await wait(3000 * (attempt + 1));
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- diagrams는 생성된 타입에 없다
          const { data: saved } = await (supabase as any).from("diagrams").select("id").eq("image_path", path).limit(1);
          if (saved?.length) break;
          continue;
        }
        // 연결이 끊겨 응답만 유실됐을 때 저장된 도면의 그림을 지우지 않는다.
        if (dErr.code) await supabase.storage.from(DIAGRAM_BUCKET).remove([path, thumbPath(path)]);
        throw dErr;
      }
      if (hasTable && hotspots.length) count.parts += hotspots.length;
      else count.imageOnly++;
      count.diagrams++;
      o.onProgress(++finished, figures.length, count, "");
    });
  }
  await queue.done();
  } finally {
    await queue.settle(); // 중간에 멈춰도 보내던 것은 끝까지 기다려야 올린 개수가 맞는다
    await reader?.terminate().catch(() => {});
  }
}
