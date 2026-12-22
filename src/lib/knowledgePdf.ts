import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { joinPageText, mergeParts, pageScale, type TocItem } from "@/lib/knowledge";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * 지식베이스 책의 쪽을 그림으로 꺼낸다 (PDF · 사진 여러 장 · 예전에 나눠 올린 PDF 묶음).
 * 파일을 통째로 읽지 않고 필요한 조각만 읽어, 수백 MB PDF도 휴대폰에서 열린다.
 */

// 한글·일본어 글꼴 표와 기본 글꼴. 글꼴이 안 든 PDF(일본 매뉴얼에 많다)는 이게 없으면 글자가 비거나 깨진다. 필요한 것만 받는다.
const fileMap = (m: Record<string, unknown>) => new Map(Object.entries(m).map(([k, v]) => [k.split("/").pop()!, v as string]));
const CMAPS = fileMap(import.meta.glob("../../node_modules/pdfjs-dist/cmaps/*.bcmap", { query: "?url", import: "default", eager: true }));
const FONTS = fileMap(import.meta.glob("../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}", { query: "?url", import: "default", eager: true }));

async function bytes(url: string | undefined, name: string): Promise<Uint8Array> {
  if (!url) throw new Error(`글꼴 파일이 없어요: ${name}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`글꼴 파일을 받지 못했어요: ${name}`);
  return new Uint8Array(await r.arrayBuffer());
}
class CMapFactory {
  async fetch({ name }: { name: string }) { return { cMapData: await bytes(CMAPS.get(`${name}.bcmap`), name), isCompressed: true }; }
}
class FontFactory {
  async fetch({ filename }: { filename: string }) { return bytes(FONTS.get(filename), filename); }
}
const COMMON = { CMapReaderFactory: CMapFactory, StandardFontDataFactory: FontFactory, useWorkerFetch: false, verbosity: 0 };

/** 고른 파일을 1MB 조각으로 읽어 준다 */
class BlobRange extends pdfjs.PDFDataRangeTransport {
  onFail: (e: unknown) => void = () => {};
  constructor(private blob: Blob, first: Uint8Array) { super(blob.size, first); }
  requestDataRange(begin: number, end: number) {
    this.blob.slice(begin, end).arrayBuffer().then((b) => this.onDataRange(begin, new Uint8Array(b)), (e) => this.onFail(e));
  }
}

export type PageShot = { canvas: HTMLCanvasElement; text: string };
export type PageSupplier = {
  count: number;
  toc: TocItem[];
  /** 첫 쪽의 가로÷세로 */
  ratio: number;
  get(n: number, longEdge?: number): Promise<PageShot>;
  close(): Promise<void>;
};

function pdfError(e: unknown): Error {
  const name = (e as { name?: string } | null)?.name;
  if (name === "PasswordException") return new Error("비밀번호가 걸린 PDF예요. 비밀번호를 풀어 저장한 뒤 다시 올려 주세요.");
  if (name === "InvalidPDFException") return new Error("PDF 파일이 깨져 있거나 PDF가 아니에요.");
  return e instanceof Error ? e : new Error("PDF를 열지 못했어요.");
}

async function outline(pdf: pdfjs.PDFDocumentProxy): Promise<TocItem[]> {
  const out: TocItem[] = [];
  type Node = { title: string; dest: string | unknown[] | null; items?: Node[] };
  const walk = async (nodes: Node[], depth: number) => {
    for (const n of nodes) {
      if (out.length >= 1000) return;
      try {
        const dest = typeof n.dest === "string" ? await pdf.getDestination(n.dest) : n.dest;
        const ref = dest?.[0];
        const page = typeof ref === "number" ? ref + 1 : ref ? (await pdf.getPageIndex(ref as never)) + 1 : 0;
        if (page > 0 && n.title.trim()) out.push({ title: n.title.trim().slice(0, 200), page, depth: Math.min(depth, 4) });
      } catch { /* 가리키는 쪽이 없는 줄 */ }
      if (n.items?.length) await walk(n.items, depth + 1);
    }
  };
  try { await walk(((await pdf.getOutline()) ?? []) as Node[], 0); } catch { /* 목차 없음 */ }
  return out;
}

async function supplierOf(task: pdfjs.PDFDocumentLoadingTask, failed?: Promise<never>): Promise<PageSupplier> {
  const guard = <T,>(p: Promise<T>) => (failed ? Promise.race([p, failed]) : p);
  let pdf: pdfjs.PDFDocumentProxy;
  try { pdf = await guard(task.promise); } catch (e) { void task.destroy(); throw pdfError(e); }
  const one = (await guard(pdf.getPage(1))).getViewport({ scale: 1 });
  return {
    count: pdf.numPages,
    ratio: one.width / one.height,
    toc: await guard(outline(pdf)),
    async get(n, longEdge) {
      const page = await guard(pdf.getPage(n));
      try {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: pageScale(base.width, base.height, longEdge) });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) throw new Error("이 기기에서 쪽을 그리지 못했어요.");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await guard(page.render({ canvasContext: ctx, viewport }).promise);
        const tc = await guard(page.getTextContent().catch(() => ({ items: [] })));
        return { canvas, text: joinPageText(tc.items as { str?: string; hasEOL?: boolean }[]) };
      } finally {
        page.cleanup();
      }
    },
    close: () => task.destroy(),
  };
}

export async function openPdf(blob: Blob): Promise<PageSupplier> {
  const first = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
  const range = new BlobRange(blob, first);
  const failed = new Promise<never>((_, reject) => { range.onFail = () => reject(new Error("파일을 읽지 못했어요. 파일이 옮겨졌거나 지워졌는지 보고 다시 골라 주세요.")); });
  failed.catch(() => {});
  return supplierOf(pdfjs.getDocument({ ...COMMON, range, rangeChunkSize: 1 << 20, disableAutoFetch: true, disableStream: true }), failed);
}

/** 저장된 PDF를 주소로 연다 (예전 방식으로 올린 파일 보기) */
export const openPdfUrl = (url: string) => supplierOf(pdfjs.getDocument({ ...COMMON, url, disableAutoFetch: true }));

/** 사진들: 한 장이 한 쪽 */
export function openImages(files: Blob[]): PageSupplier {
  return {
    count: files.length,
    ratio: 0.707,
    toc: [],
    async get(n, longEdge) {
      let bmp: ImageBitmap;
      try { bmp = await createImageBitmap(files[n - 1], { imageOrientation: "from-image" }); } catch { throw new Error(`${n}번째 사진을 열지 못했어요. JPG나 PNG로 올려 주세요.`); }
      const s = Math.min(1, pageScale(bmp.width, bmp.height, longEdge));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bmp.width * s));
      canvas.height = Math.max(1, Math.round(bmp.height * s));
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) throw new Error("이 기기에서 사진을 그리지 못했어요.");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      bmp.close();
      return { canvas, text: "" };
    },
    close: async () => {},
  };
}

/** 나눠 올린 파일들을 한 권으로. missing 은 어느 파일에도 없는 쪽 */
export async function openParts(parts: { from: number; blob: Blob; image: boolean }[]): Promise<PageSupplier & { missing: number[] }> {
  const open: PageSupplier[] = [];
  const close = async () => { await Promise.all(open.map((s) => s.close())); };
  try {
    for (const p of parts) open.push(p.image ? openImages([p.blob]) : await openPdf(p.blob));
  } catch (e) { await close(); throw e; }
  const merged = mergeParts(parts.map((p, i) => ({ from: p.from, pages: open[i].count })));
  const toc = open.flatMap((s, i) => s.toc.flatMap((t) => {
    const at = merged.pages.find((p) => p.part === i && p.local === t.page);
    return at ? [{ ...t, page: at.page }] : [];
  })).sort((a, b) => a.page - b.page);
  return {
    count: merged.pages.length, ratio: open[0]?.ratio ?? 0.707, toc, missing: merged.missing, close,
    get: (n, longEdge) => { const p = merged.pages[n - 1]; return open[p.part].get(p.local, longEdge); },
  };
}
