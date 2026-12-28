/**
 * 지식베이스 책: 쪽 글자 다듬기, 예전에 나눠 올린 파일을 한 권으로 맞추기, 펼친 쪽 계산, 답변 속 자료 표시.
 * 화면·업로드에서 쓰는 계산만 모아 두고 시험한다 (그리기는 knowledgePdf.ts, 올리기는 knowledgeUpload.ts).
 */

export type BookDoc = {
  id: string;
  title: string;
  format: "file" | "book";
  status: string;
  error_message: string | null;
  mime_type: string | null;
  file_path: string;
  file_size: number | null;
  page_count: number | null;
  cover_path: string | null;
  chunk_count: number | null;
  source_name: string | null;
  made_from: string[] | null;
  uploaded_by: string | null;
  created_at: string;
  pages_up: number;
  pages_todo: number;
  pages_failed: number;
  pages_unindexed: number;
  refused: boolean;
};

export type TocItem = { title: string; page: number; depth: number };

export const BOOK_BUCKET = "knowledge-docs";
/** 저장하는 쪽 그림의 긴 변. 배선도·작은 글씨를 키워도 읽히는 크기 */
export const PAGE_LONG_EDGE = 2000;
export const PAGE_THUMB_WIDTH = 320;
/** 쪽 글자 수(띄어쓰기 빼고)가 이보다 적으면 그림뿐인 쪽으로 보고 AI가 읽는다 */
export const MIN_TEXT = 80;
/** 쪽 그림 한 장을 AI가 읽는 대략 값 (원) */
export const READ_KRW = 1.5;

const pad = (n: number) => String(n).padStart(4, "0");
export const pagePath = (docId: string, n: number, ext: string) => `books/${docId}/p${pad(n)}.${ext}`;
export const pageThumbPath = (docId: string, n: number) => `books/${docId}/t${pad(n)}.jpg`;
/** 흐린 배선도·회로도를 선명하게 다시 그린 그림 */
export const cleanPagePath = (docId: string, n: number) => `books/${docId}/c${pad(n)}.webp`;

/** 이 쪽에 보일 그림 주소: 선명하게 다시 그린 것이 먼저, 「원본」이거나 그 그림을 못 받으면 스캔한 그대로 */
export function pickPicture(p: { image_path: string; clean_path: string | null }, urls: ReadonlyMap<string, string>, original = false): string | undefined {
  return (!original && p.clean_path ? urls.get(p.clean_path) : undefined) ?? urls.get(p.image_path);
}

/** PDF 글자 조각 → 줄이 있는 글. DB가 못 받는 글자(널·짝 잃은 글자)는 뺀다 */
export function joinPageText(items: { str?: string; hasEOL?: boolean }[]): string {
  const raw = items.map((it) => (it.str ?? "") + (it.hasEOL ? "\n" : "")).join("");
  return raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, " ")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "$1")
    .replace(/[ \t\u00A0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 20000);
}

const letters = (s: string) => s.replace(/\s+/g, "");

/** 글꼴 정보가 깨져 뜻 없는 글자로 나오는 쪽 (개인 영역 글자·�가 많다) */
export function isGarbled(text: string): boolean {
  const t = letters(text);
  if (t.length < 20) return false;
  const bad = (t.match(/[\uE000-\uF8FF\uFFFD]/g) ?? []).length;
  return bad / t.length > 0.1;
}

export type PageRead = { content: string; content_from: "none" | "pdf"; read_state: "todo" | "done" | "blank" };

/** 쪽을 올릴 때: 글자가 충분하면 그대로 쓰고, 그림뿐이거나 글자가 깨졌으면 AI가 읽을 쪽으로 둔다 */
export function classifyPage(text: string, ink: number): PageRead {
  const garbled = isGarbled(text);
  const content = garbled ? "" : text;
  const n = letters(content).length;
  if (n >= MIN_TEXT) return { content, content_from: "pdf", read_state: "done" };
  if (n === 0 && ink < 0.0005) return { content: "", content_from: "none", read_state: "blank" };
  return { content, content_from: n ? "pdf" : "none", read_state: "todo" };
}

/** RGBA 점들 가운데 흰색이 아닌 점의 비율 (0–1) */
export function inkRatio(data: ArrayLike<number>): number {
  let dark = 0;
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) if (data[i] < 225 || data[i + 1] < 225 || data[i + 2] < 225) dark++;
  return n ? dark / n : 0;
}

export function bookTitle(fileName: string): string {
  return fileName.replace(/\.(pdf|jpe?g|png|webp|heic)$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || "이름 없는 책";
}

/** 쪽 그림 크기: 긴 변을 PAGE_LONG_EDGE 로. 아주 길쭉한 쪽도 캔버스 한계(약 1,600만 점)를 넘지 않는다 */
export function pageScale(w: number, h: number, longEdge = PAGE_LONG_EDGE): number {
  const s = longEdge / Math.max(w, h);
  return Math.min(s, Math.sqrt(16_000_000 / (w * h)));
}

// ── 예전에 25쪽씩 나눠 올린 파일 ──

export type OldPart = { id: string; path: string; mime: string | null; from: number; to: number | null; size: number };
export type OldGroup = { title: string; parts: OldPart[]; ids: string[] };

/** 「정비서 (p.26-50).pdf」 → 정비서, 26–50쪽. 나눈 표시가 없으면 1쪽부터 통째 */
export function parsePart(title: string): { base: string; from: number; to: number | null } {
  const m = /^(.*?)\s*\(\s*p\.?\s*(\d+)\s*[-–~]\s*(\d+)\s*\)\s*(\.[a-z0-9]+)?$/i.exec(title.trim());
  if (!m) return { base: bookTitle(title), from: 1, to: null };
  return { base: bookTitle(m[1]), from: Number(m[2]), to: Number(m[3]) };
}

/** 예전 파일들을 책 단위로 묶는다. 이미 책으로 만든 파일은 뺀다. 같은 쪽을 여러 번 올렸으면 새 파일이 이긴다 */
export function groupOldFiles(docs: BookDoc[]): OldGroup[] {
  const made = madeFrom(docs);
  const map = new Map<string, OldGroup>();
  const files = docs.filter((d) => d.format === "file" && !made.has(d.id)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const d of files) {
    const p = parsePart(d.title);
    // 나눈 파일끼리만 이름으로 묶는다. 통째 파일은 이름이 같아도 따로 둔다
    const key = p.to == null ? `one:${d.id}` : `part:${p.base.toLowerCase()}`;
    const g = map.get(key) ?? { title: p.base, parts: [], ids: [] };
    g.parts.push({ id: d.id, path: d.file_path, mime: d.mime_type, from: p.from, to: p.to, size: d.file_size ?? 0 });
    g.ids.push(d.id);
    map.set(key, g);
  }
  return [...map.values()];
}

/** 다 만들어진 책이 대신하는 예전 파일들 */
export function madeFrom(docs: BookDoc[]): Set<string> {
  return new Set(docs.filter((d) => d.format === "book" && d.status === "ready").flatMap((d) => d.made_from ?? []));
}

export type PageRef = { page: number; part: number; local: number };

/**
 * 나눈 파일들의 실제 쪽수로 책 쪽 차례를 만든다. parts 는 새 파일이 앞. 같은 쪽은 앞 파일 것을 쓴다.
 * 빠진 쪽이 있으면 번호를 당기고 missing 으로 알려 준다.
 */
export function mergeParts(parts: { from: number; pages: number }[]): { pages: PageRef[]; missing: number[] } {
  const by = new Map<number, PageRef>();
  parts.forEach((p, part) => {
    for (let i = 0; i < p.pages; i++) if (!by.has(p.from + i)) by.set(p.from + i, { page: p.from + i, part, local: i + 1 });
  });
  const nums = [...by.keys()].sort((a, b) => a - b);
  const missing: number[] = [];
  for (let n = 1; n < (nums.at(-1) ?? 0); n++) if (!by.has(n)) missing.push(n);
  return { pages: nums.map((n, i) => ({ ...by.get(n)!, page: i + 1 })), missing };
}

/** 1–9쪽, 12쪽 */
export function rangesText(pages: number[]): string {
  const out: string[] = [];
  const s = [...pages].sort((a, b) => a - b);
  for (let i = 0; i < s.length; i++) {
    const a = s[i];
    while (i + 1 < s.length && s[i + 1] === s[i] + 1) i++;
    out.push(a === s[i] ? `${a}쪽` : `${a}–${s[i]}쪽`);
  }
  return out.join(", ");
}

/** 아직 안 올라간 쪽 번호 */
export function missingPages(count: number, have: Iterable<number>): number[] {
  const set = new Set(have);
  const out: number[] = [];
  for (let n = 1; n <= count; n++) if (!set.has(n)) out.push(n);
  return out;
}

/** 같은 파일을 다시 고르면 이어 올린다: 이름과 크기가 같은 책 */
export function sameSource(docs: BookDoc[], name: string, size: number): BookDoc | null {
  const same = docs.filter((d) => d.format === "book" && d.source_name === name && Number(d.file_size) === size);
  return same.find((d) => d.status !== "ready") ?? same[0] ?? null;
}

/** 남은 시간. 지금까지 걸린 시간으로 셈한다 */
export function etaText(done: number, total: number, elapsedMs: number): string | null {
  if (done < 3 || done >= total) return null;
  const sec = (elapsedMs / done) * (total - done) / 1000;
  return sec < 60 ? "1분 안쪽 남음" : `약 ${Math.ceil(sec / 60)}분 남음`;
}

// ── 책 넘기기 ──

/** 펼친 쪽: 한 쪽 보기면 [n], 두 쪽 보기면 표지는 오른쪽에 혼자, 그다음부터 2–3, 4–5 … */
export function spreadAt(page: number, count: number, double: boolean): [number | null, number | null] {
  const p = Math.min(Math.max(1, page), Math.max(1, count));
  if (!double) return [null, p];
  if (p === 1) return [null, 1];
  const left = p % 2 === 0 ? p : p - 1;
  return [left, left + 1 <= count ? left + 1 : null];
}

/** 책 전체의 쪽 모양 (가로÷세로의 가운데 값). 가로 쪽이 섞여 있어도 펼침 모양이 바뀌지 않게 책마다 하나로 정한다 */
export function bookRatio(sizes: { w: number; h: number }[]): number {
  const r = sizes.filter((s) => s.w > 0 && s.h > 0).map((s) => s.w / s.h).sort((a, b) => a - b);
  return r.length ? r[Math.floor((r.length - 1) / 2)] : 0.707;
}

/** 다음·이전으로 넘겼을 때 첫 쪽. 더 없으면 null */
export function turnTo(page: number, count: number, double: boolean, dir: 1 | -1): number | null {
  const [l, r] = spreadAt(page, count, double);
  if (dir === 1) { const n = (r ?? l ?? 0) + 1; return n <= count ? n : null; }
  const n = (l ?? r ?? 1) - 1;
  if (n < 1) return null;
  return double && n > 1 ? n - (n % 2) : n;
}

/** 「12쪽」 또는 「12–13쪽」 */
export function spreadLabel([l, r]: [number | null, number | null]): string {
  return l && r ? `${l}–${r}` : String(l ?? r ?? "");
}

/** 지금 쪽이 든 목차 줄 */
export function tocIndexAt(toc: TocItem[], page: number): number {
  let at = -1;
  toc.forEach((t, i) => { if (t.page <= page && (at < 0 || t.page >= toc[at].page)) at = i; });
  return at;
}

export function cleanToc(v: unknown, count: number): TocItem[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((t) => t && typeof t.title === "string" && t.title.trim() && Number.isInteger(t.page) && t.page >= 1 && t.page <= count)
    .map((t) => ({ title: t.title.trim().slice(0, 200), page: t.page, depth: Math.min(Math.max(Number(t.depth) || 0, 0), 4) }))
    .slice(0, 2000);
}

// ── AI 답변 속 자료 표시 ──

export type AnswerSource = { n: number; id: string; title: string; page: number | null };

export const bookLink = (id: string, page?: number | null) => `/knowledge?d=${id}${page ? `&p=${page}` : ""}`;

/** 답변의 「[자료 2]」「[자료 1, 3]」를 눌러 볼 수 있는 조각으로 나눈다. 모르는 번호는 글자 그대로 */
export function splitCites(text: string, sources: AnswerSource[] | undefined): (string | AnswerSource)[] {
  if (!sources?.length) return [text];
  const out: (string | AnswerSource)[] = [];
  let last = 0;
  for (const m of text.matchAll(/\[자료\s*(\d+(?:\s*[,·]\s*(?:자료\s*)?\d+)*)[^\]\n]{0,120}\]/g)) {
    const hit = (m[1].match(/\d+/g) ?? []).map((n) => sources.find((s) => s.n === Number(n))).filter((s): s is AnswerSource => !!s);
    if (!hit.length) continue;
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push(...hit);
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** 찾은 글에서 찾는 낱말 자리 (띄어쓰기 무시). [시작, 끝) 목록 */
export function markWords(text: string, query: string): [number, number][] {
  const pos: number[] = [];
  let flat = "";
  for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i])) { pos.push(i); flat += text[i].toLowerCase(); }
  const spans: [number, number][] = [];
  for (const w of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    for (let at = flat.indexOf(w); at >= 0; at = flat.indexOf(w, at + w.length)) spans.push([pos[at], pos[at + w.length - 1] + 1]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const s of spans) { const p = out.at(-1); if (p && s[0] <= p[1]) p[1] = Math.max(p[1], s[1]); else out.push([...s]); }
  return out;
}
