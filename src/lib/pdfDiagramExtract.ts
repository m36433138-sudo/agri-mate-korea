import { yanmarTable, type Fitment, type ModelColumn } from "./yanmarCatalog";
/**
 * PDF 부품표 페이지 → 누를 수 있는 영역.
 * 글자 위치는 화면(회전 반영) 좌표로 받는다: 얀마 책처럼 90° 돌려 놓은 쪽도 제자리에 상자가 생긴다.
 */
export type PageText = { str: string; x: number; y: number; w: number; h: number }; // x,y = 글자 왼쪽 위(화면 좌표)

export type ExtractedHotspot = {
  part_code: string;
  part_name: string | null;
  callout_no: string | null;
  fitment?: Fitment;
  x: number; y: number; w: number; h: number; // %
};

/** 얀마 부품번호: 1A8060-00600, 129107-44590, 26106-060162, 41851-000110CN (+ -YNK 등 접미사). 책 번호(0CNP7-M04590KO)는 아니다 */
export const YANMAR_CODE_RE = /^[0-9A-Z]{5,6}-(?:[0-9A-Z]{5,6}|\d{6}[A-Z]{2})(-[0-9A-Z]{1,3})?$/;
/** 타사 부품번호(구보다 1G311-81110, LS 40250012, 대동 T4655-41111, 존디어 RE70401·A120R 등): 숫자가 섞인 5자 이상 */
export const LOOSE_CODE_RE = /^(?=.*\d)[0-9A-Z][0-9A-Z.-]{4,19}$/;
const HEADER_RE = /^(부품번호|품번|부품\s*번호|PART\s*NO\.?|PART\s*NUMBER|P\/NO\.?)$/i;
const NO_HEADER_RE = /^(번호|NO\.?|REF\.?|순번|KEY)$/i;
const CALLOUT_RE = /^\d{1,3}(-\d{1,2})?$/;

const pct = (v: number, total: number) => Math.round((v / total) * 10000) / 100;
const sameRow = (a: PageText, b: PageText) => Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) < Math.max(2.5, Math.min(a.h, b.h) * 0.6);
const NUMERIC_RE = /^[\d.,]*\d[\d.,]*$/;
/** 이보다 아래(쪽 높이 비율)는 꼬리말: 쪽 번호·책 번호·문서 번호 */
const FOOTER = 0.945;

/**
 * 자간 때문에 한 낱말이 조각난 것(존디어 PDF의 「V」「alve」, 「1」「103」)을 다시 붙인다.
 * PDF에 적힌 차례로 이어진 두 조각이 같은 줄에서 사이 없이 붙어 있을 때만 붙이므로, 띄어 쓴 낱말·다른 칸은 그대로다.
 */
export function mergeKerning(items: PageText[]): PageText[] {
  const out: PageText[] = [];
  for (const i of items) {
    const prev = out[out.length - 1];
    if (prev && sameRow(prev, i)) {
      const gap = i.x - (prev.x + prev.w);
      const h = Math.min(prev.h, i.h);
      if (gap > -h * 0.5 && gap < h * 0.12) {
        out[out.length - 1] = { str: prev.str + i.str, x: prev.x, y: Math.min(prev.y, i.y), w: i.x + i.w - prev.x, h: Math.max(prev.h, i.h) };
        continue;
      }
    }
    out.push(i);
  }
  return out;
}

/** start 줄에서 cur 바로 오른쪽(글자 높이 × gapH 안쪽)에 이어지는 낱말 */
function nextWord(all: PageText[], cur: PageText, start: PageText, gapH: number): PageText | undefined {
  return all
    .filter((o) => o !== start && sameRow(o, start) && o.x >= cur.x + cur.w - 1 && o.x - (cur.x + cur.w) < Math.max(o.h, cur.h) * gapH)
    .sort((a, b) => a.x - b.x)[0];
}
const joinWords = (a: PageText, b: PageText): PageText =>
  ({ str: `${a.str} ${b.str}`, x: a.x, y: Math.min(a.y, b.y), w: b.x + b.w - a.x, h: Math.max(a.h, b.h) });

/** 같은 줄에서 바짝 이어지는 낱말들을 한 덩어리로 (이름 「Valve」「Cover」 → 「Valve Cover」) */
function rowRun(all: PageText[], start: PageText, maxWords: number, stop: (o: PageText) => boolean, gapH = 1): PageText {
  let cur = start;
  for (let n = 1; n < maxWords; n++) {
    const next = nextWord(all, cur, start, gapH);
    if (!next || stop(next)) break;
    cur = joinWords(cur, next);
  }
  return cur;
}

/** 낱말로 끊긴 이름을 이으며 생긴 빈칸 정리: 「서포트 , 액셀 와이어」 → 「서포트, 액셀 와이어」 */
const tidyName = (s: string) => s.replace(/\s+([,)])/g, "$1").replace(/\(\s+/g, "(").replace(/\s+/g, " ").trim() || null;

/**
 * 도면 제목 잇기. 얀마 책은 「호퍼 (좌측)」을 「호퍼 좌측」 한 덩어리와 그 사이에 얹은 「(」 「)」로 나눠 찍어서,
 * 왼쪽부터 그냥 이으면 「호퍼 좌측 ( )」이 된다. 덩어리 안에 놓인 괄호는 그 자리의 빈칸에 끼운다.
 */
export function joinTitle(words: PageText[]): string {
  const at = [...words].sort((a, b) => a.x - b.x);
  const inside = new Map<PageText, PageText[]>();
  const rest = at.filter((i) => {
    if (!/^[()]$/.test(i.str.trim())) return true;
    const home = at.find((o) => o !== i && o.str.trim().length > 1 && i.x > o.x + 1 && i.x < o.x + o.w - 1);
    if (home) inside.set(home, [...(inside.get(home) ?? []), i]);
    return !home;
  });
  const text = rest.map((o) => {
    let str = o.str;
    for (const b of [...(inside.get(o) ?? [])].reverse()) {
      const want = ((b.x - o.x) / o.w) * o.str.length;
      const gap = [...str.matchAll(/\s+/g)].sort((p, q) => Math.abs(p.index - want) - Math.abs(q.index - want))[0];
      if (!gap) continue; // 끼울 빈칸이 없으면 괄호를 버린다
      const mark = b.str.trim();
      str = `${str.slice(0, gap.index)}${mark === "(" ? " (" : ") "}${str.slice(gap.index + gap[0].length)}`;
    }
    return str.trim();
  }).join(" ");
  return tidyName(text) ?? "";
}

/** 머리글 찾기: 한 덩어리(「부품번호」)거나, 낱말로 나뉜 것(「Part」「No.」)을 세 낱말까지 이어서 본다 */
function findHeader(all: PageText[], re: RegExp): PageText | undefined {
  for (const i of all) {
    if (!/^(부품|품번|PART|P\/)/i.test(i.str)) continue; // 머리글이 시작될 수 있는 낱말만
    let cur = i;
    for (let n = 0; n < 3; n++) {
      if (re.test(cur.str)) return cur;
      const next = nextWord(all, cur, i, 0.8);
      if (!next) break;
      cur = joinWords(cur, next);
    }
  }
  return undefined;
}

export function extractPageHotspots(items: PageText[], vw: number, vh: number, opts: { loose?: boolean } = {}): ExtractedHotspot[] {
  return extractPageTable(items, vw, vh, opts).hotspots;
}

export type PageTable = {
  hotspots: ExtractedHotspot[];
  columns?: ModelColumn[];
  /** 부품표 「번호」 → 부품번호 (같은 번호가 여러 줄이면 첫 줄) */
  refs: Map<string, string>;
  /** 부품표 왼쪽 끝(화면 좌표). 그림은 이보다 왼쪽에 있다 */
  tableLeft: number;
  /** 부품번호 글자 높이(화면 좌표) — 그림 번호 크기 짐작용 */
  textHeight: number;
  /** 그림에 글자로 박힌 번호가 있었는지 (없으면 그림 번호가 선으로 그려진 책) */
  textCallouts: number;
  /** 부품표 머리글(없으면 첫 부품번호) 윗끝(화면 좌표). 존디어처럼 그림이 표 위에 있을 때 그림 아래 끝 */
  tableTop: number;
  /** 맨 위 제목 줄들의 아래 끝(화면 좌표, 위쪽 15% 안의 글자만 봄). 없으면 0 */
  headTop: number;
};

export function extractPageTable(items: PageText[], vw: number, vh: number, opts: { loose?: boolean } = {}): PageTable {
  const trimmed = items.map((i) => ({ ...i, str: i.str.trim() })).filter((i) => i.str);
  // 타사 형식일 때만 조각난 낱말을 붙인다 (얀마 책은 지금까지와 똑같이 읽는다)
  const clean = opts.loose ? mergeKerning(trimmed) : trimmed;
  const header = findHeader(clean, HEADER_RE);
  const noHeader = header ? clean.filter((i) => NO_HEADER_RE.test(i.str) && sameRow(i, header) && i.x < header.x).sort((a, b) => b.x - a.x)[0] : undefined;

  const isCode = (i: PageText) => {
    const s = i.str.toUpperCase();
    if (YANMAR_CODE_RE.test(s)) return true;
    if (!opts.loose || !header || !LOOSE_CODE_RE.test(s)) return false;
    // 타사 형식은 「부품번호」 머리글 아래 같은 칸에 있는 것만 (가격·수량 오인 방지), 쪽 맨 아래 꼬리말(책 번호 PC12146 등)은 빼고
    return i.y > header.y && i.x > header.x - header.w * 1.5 && i.x < header.x + header.w * 2.5 && i.y + i.h / 2 < vh * FOOTER;
  };
  const table = header && noHeader ? yanmarTable(clean, header) : null;
  const codes = clean.filter(i => isCode(i) && (!table || (i.y > header!.y && Math.abs(i.x - header!.x) < header!.w * 1.5)));
  if (table) codes.sort((a, b) => a.y - b.y);
  const headTop = Math.max(0, ...clean.filter((i) => i.y + i.h < vh * 0.15).map((i) => i.y + i.h));
  if (codes.length === 0) return { hotspots: [], refs: new Map(), tableLeft: vw, textHeight: 0, textCallouts: 0, tableTop: vh, headTop };
  // 표 밖(그림 아래 문서번호 등)에 번호 형식 글자가 있어도 표 왼쪽 끝이 끌려가지 않게, 부품번호 칸에 모인 것만 본다
  const xs = codes.map((c) => c.x).sort((a, b) => a - b);
  const medX = xs[xs.length >> 1];
  const colXs = xs.filter((x) => Math.abs(x - medX) < vw * 0.08);
  const tableLeft = Math.min(...colXs, header?.x ?? Infinity, noHeader?.x ?? Infinity) - 4;

  const pad = 0.3;
  const out: ExtractedHotspot[] = [];
  const rowNo = new Map<string, string>(); // 번호 → 부품번호
  for (const [index, c] of codes.entries()) {
    const first = clean
      .filter((o) => o !== c && sameRow(o, c) && o.x >= c.x + c.w - 1 && !isCode(o) && !NUMERIC_RE.test(o.str))
      .sort((a, b) => a.x - b.x)[0];
    // 이름이 여러 낱말이면(「Valve」「Cover」) 이어 붙인다. 수량(숫자)·다른 부품번호·떨어진 칸에서 멈춘다
    const right = first && rowRun(clean, first, opts.loose || table ? 8 : 1, (o) => isCode(o) || NUMERIC_RE.test(o.str));
    const left = clean
      .filter((o) => o !== c && sameRow(o, c) && o.x + o.w <= c.x + 1 && (CALLOUT_RE.test(o.str) || (table && /^\d{1,3}[A-Z]$/.test(o.str))) && (!noHeader || Math.abs(o.x + o.w / 2 - (noHeader.x + noHeader.w / 2)) < Math.max(12, noHeader.w * 1.5)))
      .sort((a, b) => a.x - b.x)[0];
    if (left && !rowNo.has(left.str)) rowNo.set(left.str, c.str.toUpperCase());
    // 모델별 수량표가 있는 책은 번호 칸부터 표 끝까지 한 줄을 다 눌러지게 한다
    const from = table ? Math.min(left?.x ?? c.x, c.x) : c.x;
    const width = table ? Math.max(table.right, c.x + c.w) - from : c.w;
    out.push({
      ...(table && left ? { fitment: table.row(c, left.str, codes[index + 1]?.y ?? vh) } : {}),
      part_code: c.str.toUpperCase(),
      part_name: right ? tidyName(right.str) : null,
      callout_no: null,
      x: Math.max(0, pct(from, vw) - pad),
      y: Math.max(0, pct(c.y, vh) - pad),
      w: Math.min(100, pct(width, vw) + pad * 2),
      h: Math.min(100, pct(c.h, vh) + pad * 2),
    });
  }

  // 그림 쪽(부품표 왼쪽)에 글자로 박힌 번호가 있으면 그 번호도 눌러지게 한다
  // (그림 아래 「비고」 글에 나오는 「15 및 16은 세트로…」의 번호는 그림 번호가 아니다)
  let textCallouts = 0;
  const noteY = clean.find((i) => /^비고/.test(i.str) && i.x < tableLeft)?.y ?? Infinity;
  if (rowNo.size > 0) {
    for (const i of clean) {
      if (i.x + i.w >= tableLeft || i.y >= noteY || !CALLOUT_RE.test(i.str)) continue;
      const code = rowNo.get(i.str);
      if (!code) continue;
      const cx = i.x + i.w / 2, cy = i.y + i.h / 2, r = Math.max(i.w, i.h) / 2 + 2;
      out.push({
        part_code: code,
        part_name: null,
        callout_no: i.str,
        x: Math.max(0, pct(cx - r, vw)),
        y: Math.max(0, pct(cy - r, vh)),
        w: pct(r * 2, vw),
        h: pct(r * 2, vh),
      });
      textCallouts++;
    }
  }
  const heights = codes.map((c) => c.h).sort((a, b) => a - b);
  const tableTop = header ? header.y - header.h * 1.5 : Math.min(...codes.map((c) => c.y)) - 2;
  return { hotspots: out, columns: table?.columns, refs: rowNo, tableLeft, textHeight: heights[heights.length >> 1], textCallouts, tableTop, headTop };
}

export type Area = { x0: number; y0: number; x1: number; y1: number };

/**
 * 쪽에서 그림이 있는 곳(화면 좌표). 얀마처럼 부품표가 오른쪽이면 그 왼쪽 전부,
 * 존디어처럼 부품표가 왼쪽 끝부터 아래에 깔려 있으면 제목 줄 아래 ~ 부품표 위.
 */
export function drawingArea(t: Pick<PageTable, "tableLeft" | "tableTop" | "headTop">, vw: number, vh: number): Area {
  // 부품표 없는 그림 쪽(존디어에서 부품표가 다음 쪽인 경우): 제목 줄 아래 ~ 꼬리말 위
  if (t.tableLeft >= vw) return { x0: 0, y0: t.headTop > 0 && t.headTop < vh * 0.5 ? t.headTop + 2 : 0, x1: vw, y1: vh * FOOTER };
  if (t.tableLeft < vw * 0.3 && t.tableTop > vh * 0.2 && t.tableTop <= vh) {
    const y0 = t.headTop < t.tableTop - vh * 0.1 ? t.headTop + 2 : 0;
    return { x0: 0, y0, x1: vw, y1: t.tableTop };
  }
  return { x0: 0, y0: 0, x1: Math.min(vw, t.tableLeft), y1: vh };
}

/**
 * 「Fig.」 표시가 없는 책의 쪽 제목. 존디어는 왼쪽 위에 「1103 Valve Cover (Conversion Parts)」처럼 번호+이름이 있다
 * (오른쪽 위 「100 Engine …」은 묶음 이름이라 뺀다).
 */
export function leadTitle(items: PageText[], vw: number, vh: number): string | null {
  const clean = mergeKerning(items.map((i) => ({ ...i, str: i.str.trim() })).filter((i) => i.str));
  const starts = clean.filter((i) => i.y < vh * 0.15 && i.x < vw * 0.3).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const s of starts) {
    if (clean.some((o) => o !== s && sameRow(o, s) && o.x < s.x)) continue; // 줄의 첫 낱말만
    const run = rowRun(clean, s, 12, () => false, 1.5);
    // 「1103 Valve Cover」「16G3 Fuel Injection Pump」「28AL Exhaust Manifold」
    if (/^\d[0-9A-Z]{2,5}\s+[A-Za-z(]/.test(run.str)) return run.str.replace(/\s+/g, " ").slice(0, 120);
  }
  return null;
}

/** 그림 번호(일러스트 번호) 줄: 「ETN215801B A.1」「RE516523PCDG02 -UN-」「LVP2716 -UN-28MAR01」 — 제목이 아니다 */
const ILLUST_RE = /^[A-Z0-9_]*\d[A-Z0-9_]{5,}(\s+(A\.\d+|-UN-\S*))?$/;
/** 그림이 아닌 쪽의 제목: 메모 빈 쪽(MEMORANDA), 목차·색인, 비고 기호 설명 */
const NOT_FIGURE_RE = /^memoranda$|\b(pictorial|numerical|sectional|alphabetical|functional group)\b.*\bindex\b|^index\b|^codes used/i;

/**
 * 존디어 그림 쪽의 그림 이름. 쪽 위 왼쪽에 영어 이름 줄이 있고 바로 밑에 여러 나라 말 번역 줄이 이어진다
 * (「Inlet Valve / Priority 1, PFC-Hydraulics」「OIL COOLER」「HEADLIGHTS AND SIDE-LIGHTS」).
 * 부품표 머리글(Key Part No.)이 먼저 나오는 쪽(부품표가 이어지는 쪽)·오른쪽 묶음 이름·그림 번호 줄은 이름이 아니다.
 */
export function figureHeading(items: PageText[], vw: number, vh: number): string | null {
  const clean = mergeKerning(items.map((i) => ({ ...i, str: i.str.trim() })).filter((i) => i.str));
  const starts = clean
    .filter((i) => i.y >= vh * 0.04 && i.y < vh * 0.2 && i.x < vw * 0.2)
    .filter((s) => !clean.some((o) => o !== s && sameRow(o, s) && o.x < s.x))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  for (const s of starts) {
    const run = rowRun(clean, s, 30, () => false, 1.5);
    const str = run.str.replace(/\s+/g, " ").trim();
    if (/^(key|part)\b/i.test(str) || /\bpart\s*no\b/i.test(str)) return null; // 부품표가 먼저 시작하는 쪽
    if (!/[A-Za-z]{3}/.test(str) || ILLUST_RE.test(str)) continue;
    if (NOT_FIGURE_RE.test(str)) return null;
    // 번역 줄: 같은 왼쪽 끝에서 바로 아래 줄이 이어진다 (아무 글자나 이름으로 잡지 않게)
    const below = clean.some((o) => o !== s && Math.abs(o.x - s.x) < 4 && o.y > s.y + s.h * 0.5 && o.y < s.y + s.h * 2.5);
    if (below) return str.slice(0, 120);
  }
  return null;
}

/** 책 맨 뒤 부품번호 색인 쪽(「NUMERICAL INDEX」, 「… INDEX - CONTINUED」): 부품번호가 잔뜩 있어도 도면이 아니다 */
export function isIndexPage(items: PageText[], vh: number): boolean {
  const top = items.filter((i) => i.y < vh * 0.15).map((i) => i.str.trim()).join(" ").replace(/\s+/g, " ");
  return /\b(numerical|numeric|alphabetical) index\b/i.test(top);
}

/**
 * 존디어 책 표지(첫 쪽)의 기종과 책 번호: 「6090M Tractor … PC14290 (Sep-20)」「5220 and 5320 Tractors … PC9424 (Aug-04)」.
 * 파일 이름이 실제 책과 다를 수 있어서(「6090M,6120M」 파일이 6090M 한 기종 책) 등록 칸에 책에 적힌 기종을 먼저 채운다.
 */
export function jdCover(items: PageText[], vh: number): { models: string[]; edition: string } | null {
  const lines = new Map<number, PageText[]>();
  for (const i of mergeKerning(items.map((x) => ({ ...x, str: x.str.trim() })).filter((x) => x.str))) {
    const key = [...lines.keys()].find((k) => Math.abs(k - i.y) < Math.max(2.5, i.h * 0.6));
    lines.set(key ?? i.y, [...(lines.get(key ?? i.y) ?? []), i]);
  }
  const text = [...lines.entries()].sort((a, b) => a[0] - b[0])
    .map(([, row]) => row.sort((a, b) => a.x - b.x).map((i) => i.str.trim()).join(" ").replace(/\s+/g, " "));
  // 자간 때문에 「P ARTS CA T ALOG」처럼 쪼개진 글자도 있어서 띄어쓰기를 빼고 본다
  const catalogAt = text.findIndex((t) => /^partscatalog$/i.test(t.replace(/\s+/g, "")));
  const pc = text.join(" ").match(/\b(PC\d{4,6})\s*(\([A-Za-z]{3}-\d{2}\))?/);
  if (catalogAt < 1 || !pc || !/johndeere|deere&company/i.test(text.join("").replace(/\s+/g, ""))) return null;
  const head = text.slice(0, catalogAt).join(" ");
  if (!/tractors?\b/i.test(head) && !/\d{4}[A-Z]{0,2}\b/.test(head)) return null;
  const models = [...new Set((head.match(/\b\d{4}[A-Z]{0,2}\b/g) ?? []).map((m) => m.toUpperCase()))];
  if (!models.length) return null;
  const my = head.match(/\(MY\s*\d{2}\s*-\s*\)/i)?.[0].replace(/\s+/g, "");
  void vh;
  return { models, edition: [pc[1], my].filter(Boolean).join(" ") };
}

export type PdfPageReport = { page: number; textCount: number; yanmarCodes: number; looseCodes: number };

/** 왜 안 읽히는지 사람 말로: 스캔본 / 부품번호 형식 다름 / 정상 */
export function diagnosePdf(pages: PdfPageReport[]): { kind: "scan" | "format" | "ok" | "partial"; message: string; loosePages?: number } {
  const total = pages.length;
  const noText = pages.filter((p) => p.textCount < 5).length;
  const yanmar = pages.filter((p) => p.yanmarCodes >= 2).length;
  const loose = pages.filter((p) => p.yanmarCodes < 2 && p.looseCodes >= 2).length;
  if (total === 0) return { kind: "scan", message: "페이지가 없습니다." };
  if (noText >= total * 0.8) {
    return { kind: "scan", message: `${total}쪽 중 ${noText}쪽이 글자 없는 스캔본(사진)이라 부품번호를 읽을 수 없습니다. 그림으로만 등록되고, 번호는 「영역 편집」으로 직접 지정해야 합니다.` };
  }
  if (yanmar === 0 && loose > 0) {
    return { kind: "format", message: `얀마 번호 형식은 없지만 다른 회사 형식 부품번호가 ${loose}쪽에서 보입니다. 「타사 번호 형식도 읽기」로 등록합니다.`, loosePages: loose };
  }
  if (yanmar === 0) {
    return { kind: "format", message: "글자는 있지만 「부품번호」 머리글이나 번호 형식을 찾지 못했습니다. 그림으로만 등록하고 번호는 직접 지정해 주세요." };
  }
  if (noText > 0) return { kind: "partial", message: `부품표 ${yanmar + loose}쪽을 읽고, 글자 없는 ${noText}쪽은 그림으로만 등록합니다.` };
  return { kind: "ok", message: `부품표 ${yanmar + loose}쪽에서 부품번호를 읽습니다.` };
}

/**
 * 쪽 맨 아래 문서 번호(존디어 「ST617918(C.1)」). 그림 쪽과 그 부품표 쪽이 같은 번호를 달고 있어서,
 * 그림이 커서 부품표가 다음 쪽으로 넘어간 경우를 한 도면으로 묶는 데 쓴다. 없으면 null.
 */
export function pageDocId(items: PageText[], vh: number): string | null {
  const bottom = mergeKerning(items.map((i) => ({ ...i, str: i.str.trim() })).filter((i) => i.str && i.y + i.h / 2 >= vh * FOOTER));
  for (const i of bottom) {
    const m = i.str.match(/^([A-Z]{1,4}\d{4,}\([A-Z]{1,2}\.\d{1,2}\))$/);
    if (m) return m[1];
  }
  return null;
}

/** 꼬리말 위에서 글자가 끝나는 곳(화면 좌표). 부품표 쪽의 아래 빈칸을 잘라 내는 데 쓴다 */
export function contentBottom(items: PageText[], vh: number): number {
  let b = 0;
  for (const i of items) if (i.str.trim() && i.y + i.h / 2 < vh * FOOTER) b = Math.max(b, i.y + i.h);
  return b;
}

/** codes = 이 쪽 부품표에서 읽은 부품번호 수, spots = 그림 번호까지 합친 영역 수 */
export type PlanPage = { cover?: boolean; yanmarTable?: boolean; index?: boolean; n: number; codes: number; spots: number; title: string | null; docId: string | null; textCount: number };
/** 한 도면으로 올릴 쪽들 (보통 한 쪽, 존디어에서 그림 쪽 + 부품표 쪽이면 둘) */
export type PlannedFigure = { pages: number[]; titlePage: number | null; /** 쪽 아래 빈칸·꼬리말을 잘라 붙인다(존디어) */ crop: boolean };

/** 한 도면에 이어 붙이는 쪽 수 한도 (그림 1 + 부품표 2) */
export const MAX_STACK = 3;

/**
 * 어떤 쪽을 어떻게 도면으로 올릴지.
 * - 문서 번호가 없는 책(얀마 등): 지금처럼 부품 영역이 2개 이상인 쪽, (keepImages면) 글자 없는 스캔 쪽을 한 장씩.
 * - 문서 번호가 있는 책(존디어): 같은 번호가 이어지는 「제목 있는 그림 쪽 + 부품표 쪽」을 한 도면으로 묶는다(부품이 하나뿐이어도).
 *   번호 없는 부품표(맨 뒤 「Numerical Index」 같은 색인), 부품표가 하나도 없는 묶음(목차), 빈 쪽은 올리지 않는다.
 */
export function planFigures(pages: PlanPage[], opts: { keepImages: boolean }): PlannedFigure[] {
  // 모델별 표가 있는 얀마 책은 한 줄짜리 그림도 보존하고 표지·목차·부품번호 색인은 제외한다.
  if (pages.some(p => p.yanmarTable)) {
    return pages
      .filter(p => p.yanmarTable || (p.title && p.codes > 0 && /^fig/i.test(p.title))
        || (opts.keepImages && !p.cover && p.textCount < 5))
      .map(p => ({ pages: [p.n], titlePage: p.title ? p.n : null, crop: false }));
  }
  const tables = pages.filter((p) => p.codes >= 2);
  const withId = tables.filter((p) => p.docId).length;
  const docMode = withId >= 2 && withId >= tables.length * 0.5;
  // 문서 번호 없는 옛 존디어 책(2000년대): 「제목 있는 그림 쪽(부품 0) → 제목 없는 부품표 쪽」이 되풀이된다
  const drawPairs = pages.filter((p, i) => p.title && p.codes === 0 && !!pages[i + 1] && !pages[i + 1].title && pages[i + 1].codes > 0).length;
  const drawMode = !docMode && drawPairs >= 3 && drawPairs >= tables.length * 0.1;
  if (!docMode && !drawMode) {
    return pages
      .filter((p) => p.spots >= 2 || (opts.keepImages && p.textCount < 5))
      .map((p) => ({ pages: [p.n], titlePage: p.spots >= 2 ? p.n : null, crop: false }));
  }
  const out: PlannedFigure[] = [];
  let cur: PlanPage[] = [];
  const flush = () => {
    if (cur.some((p) => p.codes > 0)) {
      const titlePage = cur.find((p) => p.title)?.n ?? null;
      for (let i = 0; i < cur.length; i += MAX_STACK) out.push({ pages: cur.slice(i, i + MAX_STACK).map((p) => p.n), titlePage: i === 0 ? titlePage : null, crop: true });
    }
    cur = [];
  };
  const hasCodes = () => cur.some((q) => q.codes > 0);
  if (drawMode) {
    for (const p of pages) {
      if (p.index) { flush(); continue; }
      if (p.title) { flush(); cur.push(p); continue; } // 그림 쪽(제목)마다 새 도면
      if (p.codes > 0 && cur.length && cur[0].title) { cur.push(p); continue; } // 이어지는 부품표 쪽
      flush(); // 빈 쪽·메모 쪽, 그림에 딸리지 않은 표(맨 뒤 부품번호 색인)는 올리지 않는다
    }
    flush();
    return out;
  }
  pages.forEach((p, i) => {
    const next = pages[i + 1];
    // 이름을 못 읽은 그림 쪽: 같은 문서 번호의 부품표 쪽이 바로 이어지면 그 그림이다
    const drawing = p.codes === 0 && !p.title && !!p.docId && !!next && next.docId === p.docId && next.codes > 0 && !next.title;
    if (p.index || !p.docId || !(p.codes > 0 || p.title || drawing)) { if (hasCodes()) flush(); return; } // 빈 쪽·목차·색인
    if (cur.length && cur[0].docId !== p.docId) flush();
    // 같은 번호라도 부품표까지 나온 묶음 뒤에 그림 쪽이 또 오면 새 도면
    else if (cur.length && p.codes === 0 && hasCodes()) flush();
    cur.push(p);
  });
  flush();
  return out;
}

/** 쪽마다 잘라 쓴 부분(화면 좌표 y0~y1)을 위에서부터 이어 붙였을 때, 쪽 % 좌표 → 이어 붙인 그림 % 좌표 */
export function stackHotspot<T extends { x: number; y: number; w: number; h: number }>(
  h: T, seg: { vh: number; y0: number; offset: number }, total: number,
): T {
  const top = ((h.y / 100) * seg.vh - seg.y0 + seg.offset) / total;
  const height = ((h.h / 100) * seg.vh) / total;
  return { ...h, y: Math.round(top * 10000) / 100, h: Math.round(height * 10000) / 100 };
}

/** 이어 붙일 때 그 쪽에서 쓸 부분(화면 좌표 y). 자르지 않으면 쪽 전체, 자르면 꼬리말과 부품표 아래 빈칸을 뺀다 */
export function pageSlice(p: { vh: number; codes: number; bottom: number }, crop: boolean): { y0: number; y1: number } {
  if (!crop) return { y0: 0, y1: p.vh };
  const foot = p.vh * FOOTER;
  return { y0: 0, y1: p.codes > 0 && p.bottom > 0 ? Math.min(foot, p.bottom + p.vh * 0.015) : foot };
}

/** 도면 메모에 적는 쪽 표시: 한 쪽이면 「14」, 이은 도면이면 「14~15」 */
export function figureLabel(pages: number[]): string {
  return pages.length > 1 ? `${pages[0]}~${pages[pages.length - 1]}` : `${pages[0]}`;
}

/**
 * 같은 파일로 이미 올린 도면의 쪽 표시들. 등록 메모가 「파일이름 14~15쪽 …」이라서
 * 중간에 끊긴 뒤 같은 파일을 다시 올리면 이 쪽들은 건너뛰고 이어서 올린다.
 */
export function importedLabels(notes: (string | null | undefined)[], fileName: string): Set<string> {
  const out = new Set<string>();
  const head = `${fileName} `;
  for (const n of notes) {
    if (!n?.startsWith(head)) continue;
    const m = /^(\d+(?:~\d+)?)쪽/.exec(n.slice(head.length));
    if (m) out.add(m[1]);
  }
  return out;
}

/** 등록에 걸리는 대략의 시간(분): 쪽 글자 읽기 + 도면마다 그리기·저장 (+ 그림 번호 OCR) */
export function importMinutes(pages: number, figures: number, ocr: boolean): number {
  return Math.max(1, Math.ceil((pages * 0.05 + figures * (ocr ? 1.5 : 1)) / 60));
}
