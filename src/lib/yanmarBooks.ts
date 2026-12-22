import { canonicalModelName, planterModel } from "./diagramModelGroup";
import { bookMatchesMachine, machineModelChip } from "./repairDiagrams";
import type { ExtractedHotspot } from "./pdfDiagramExtract";
import type { Fitment } from "./yanmarCatalog";

/**
 * 얀마 부품책은 기종 이름이 아니라 책 번호(0CNP7-M04590)로 구분한다.
 * 표지에 찍힌 발행 연월은 PDF를 받은 달이라 같은 책도 받을 때마다 달라진다.
 */
export function bookNoOf(text?: string | null): string | null {
  return text?.toUpperCase().match(/(?<![0-9A-Z])0[A-Z0-9]{4}-[A-Z]\d{5}/)?.[0] ?? null;
}

export type ListedBook = { book_no: string; models: string[] };

/** 기종 이름처럼 보이는 낱말: YR6DA,D-KR · RYN-8D · FC420V-DG80 */
const MODEL_WORD = /^(?=.*\d)[A-Z]{2,4}\d?[A-Z0-9-]*(?:,[A-Z0-9-]+)*$/;

/**
 * 얀마 부품 검색 화면에서 복사한 글 → 책 번호와 기종들.
 * 기종들이 먼저 나오고 그 밑에 책 번호가 온다. (*)·WEB 표시는 버린다.
 */
export function parseYanmarList(text: string): ListedBook[] {
  const out = new Map<string, string[]>();
  let models: string[] = [];
  for (const raw of text.toUpperCase().replace(/\(\*\)/g, "").split(/[\n\t;]+|,\s+|\s{2,}|\s+(?=0[A-Z0-9]{4}-[A-Z]\d{5})/)) {
    const word = raw.trim().replace(/,$/, "");
    const no = bookNoOf(word);
    if (no) {
      out.set(no, [...new Set([...(out.get(no) ?? []), ...models])]);
      models = [];
    } else if (MODEL_WORD.test(word)) models.push(word);
  }
  return [...out].map(([book_no, m]) => ({ book_no, models: m }));
}

const region = (model: string) => model.match(/[-,]([A-Z]{2})$/)?.[1];
/** 다른 나라용 책 (「YR60D-IR」만 있고 KR이 없는 책)은 우리 기계 수에 넣지 않는다 */
export function isForeignBook(models: string[]) {
  const regions = models.map(region).filter(Boolean);
  return regions.length > 0 && !regions.includes("KR");
}
/** 목록의 기종 이름에서 나라 표시를 떼고 겹친 것을 하나로: 「YR6DA,D-KR」 → 「YR6DA,D」 */
export function plainModels(models: string[]): string[] {
  return [...new Set(models.map(m => m.replace(/[-,][A-Z]{2}$/, "")))];
}

/* ── 책 목록 ─────────────────────────────────────────────── */

export type MachineCount = { model: string; n: number };
/** 등록된 도면을 책 번호·기종·파일로 센 것 */
export type ShelfCount = { edition: string | null; model: string | null; file: string | null; n: number };
export type ShelfRow = {
  book_no: string;
  models: string[];
  foreign: boolean;
  /** 이 책으로 등록된 도면 수와 등록된 기종 이름 */
  sheets: number;
  name: string | null;
  machines: number;
  machineModels: string[];
  /** 책 번호 없이 같은 기종 이름으로 등록된 도면 수. 이 책일 수도, 다른 책일 수도 있어 PDF를 올려 봐야 안다 */
  unnumbered: number;
};

/** 이 기계가 볼 책: 맞는 책 가운데 사양이 가장 많이 맞는 것들 */
function bestBooks(books: ShelfRow[], machine: string): ShelfRow[] {
  const chips = new Map<string, ShelfRow[]>();
  for (const b of books) for (const m of b.models) {
    const p = planterModel(m);
    const key = p ? `${p.series}${p.flags}` : m;
    if (bookMatchesMachine(key, machine)) chips.set(key, [...(chips.get(key) ?? []), b]);
  }
  const best = machineModelChip([...chips.keys()], machine);
  return best ? chips.get(best)! : [];
}

const shelfNo = (s: ShelfCount) => bookNoOf(s.edition) ?? bookNoOf(s.file);

/** 책 번호 없이 등록된 도면을 기종 이름으로 묶은 것 (PDF를 다시 고르면 번호가 채워진다) */
export function unnumberedBooks(shelf: ShelfCount[]): { name: string; n: number }[] {
  const out = new Map<string, number>();
  for (const s of shelf) {
    const name = canonicalModelName(s.model);
    // 엑셀·사진으로 넣은 로터리표 같은 것은 책이 아니다
    if (name && !shelfNo(s) && !(s.file && !/\.pdf$/i.test(s.file))) out.set(name, (out.get(name) ?? 0) + s.n);
  }
  return [...out].map(([name, n]) => ({ name, n })).filter(x => x.n >= 10).sort((a, b) => a.name.localeCompare(b.name));
}

export function shelfRows(listed: ListedBook[], shelf: ShelfCount[], machines: MachineCount[]): ShelfRow[] {
  const rows = new Map<string, ShelfRow>();
  const row = (book_no: string) => {
    const r = rows.get(book_no) ?? { book_no, models: [], foreign: false, sheets: 0, name: null, machines: 0, machineModels: [], unnumbered: 0 };
    rows.set(book_no, r);
    return r;
  };
  for (const b of listed) Object.assign(row(b.book_no), { models: plainModels(b.models), foreign: isForeignBook(b.models) });
  for (const s of shelf) {
    const no = shelfNo(s);
    if (!no) continue;
    const r = row(no);
    r.sheets += s.n;
    r.name ??= canonicalModelName(s.model) || null;
    if (!r.models.length && r.name) r.models = r.name.split(" / ");
  }
  for (const s of shelf) if (!shelfNo(s)) {
    const names = new Set(canonicalModelName(s.model).split(" / "));
    for (const r of rows.values()) if (!r.sheets && r.models.some(m => names.has(m))) r.unnumbered += s.n;
  }
  const own = [...rows.values()].filter(r => !r.foreign);
  for (const m of machines) for (const b of bestBooks(own, m.model)) {
    b.machines += m.n;
    b.machineModels.push(m.model);
  }
  return [...rows.values()].sort((a, b) => b.machines - a.machines || a.book_no.localeCompare(b.book_no));
}

/** 등록된 책도, 번호를 아는 책도 없는 우리 기계 기종 (많은 순). 숫자 없는 이름(「트랙터」)은 뺀다 */
export function modelsWithoutBook(machines: MachineCount[], chips: string[], rows: ShelfRow[]): MachineCount[] {
  const known = rows.filter(r => !r.foreign);
  return machines
    .filter(m => /[A-Z]\d/.test(m.model.toUpperCase()) && !machineModelChip(chips, m.model) && !bestBooks(known, m.model).length)
    .sort((a, b) => b.n - a.n || a.model.localeCompare(b.model));
}

/* ── 등록된 책과 새로 읽은 책 맞추기 ─────────────────────── */

/** 규격 볼트·너트(26014-060162)는 어느 책에나 있어 같은 책인지 가리는 데 쓰지 않는다 */
const STANDARD_PART = /^2\d{4}-\d{6}$/;

/** 같은 책이 번호 없이 이미 등록돼 있는지 물어볼 쪽들: 책 전체에서 고르게, 부품이 넉넉한 쪽만 */
export function samplePages(figs: { label: string; codes: string[] }[], count = 12) {
  const rich = figs.map(f => ({ label: f.label, codes: [...new Set(f.codes.filter(c => !STANDARD_PART.test(c)))] })).filter(f => f.codes.length >= 5);
  if (rich.length <= count) return rich;
  return Array.from({ length: count }, (_, i) => rich[Math.floor((i * rich.length) / count)]);
}

export type BookMatch = { model_name: string | null; file_name: string; matched: number; seen: number };
/**
 * 물어본 쪽의 70% 넘게 같은 쪽 번호에서 부품이 같으면 같은 책이다.
 * 형제 책(YR6DA와 YR6DAG)은 같은 그림이 많아도 쪽 번호까지 같은 것은 절반이 안 된다.
 */
export function pickBookMatch(matches: BookMatch[], asked: number): BookMatch | null {
  const best = [...matches].sort((a, b) => b.matched - a.matched)[0];
  return best && asked >= 5 && best.matched >= asked * 0.7 ? best : null;
}

export type SavedSpot = { id: string; part_code: string; part_name: string | null; x: number; y: number; w: number; h: number; hasFit: boolean };
export type SavedSheet = { id: string; title: string; model_name: string | null; label: string | null; catalog_edition: string | null; spots: SavedSpot[] };
export type NewSheet = { label: string; title: string; spots: ExtractedHotspot[] };
type Pos = { x: number; y: number; w: number; h: number };
export type FillSpot = { id: string; part_name?: string; fitment?: Fitment } & Partial<Pos>;
export type FillItem = { id: string; title?: string; spots: FillSpot[]; add: ExtractedHotspot[] };
export type FillPlan = {
  items: FillItem[];
  /** 등록된 도면에 없는 쪽 — 이어서 올릴 것 */
  missing: string[];
  names: number; quantities: number; moved: number; added: number; titles: number;
};

const FIG_TITLE = /^fig\.?\s*\d+/i;
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

/**
 * 이미 등록된 도면에 채울 것만 고른다. 그림과 그림 속 번호, 직원이 적은 값은 그대로 두고
 * 비어 있는 부품 이름·기종별 수량, 표 칸에서 벗어난 줄의 자리, 자동으로 붙은 도면 이름만 다룬다.
 */
export function fillPlan(figs: NewSheet[], saved: SavedSheet[], rename?: string | null): FillPlan {
  const byLabel = new Map(saved.map(s => [s.label, s]));
  const plan: FillPlan = { items: [], missing: [], names: 0, quantities: 0, moved: 0, added: 0, titles: 0 };
  const done = new Set<string>();
  const relabel = (title: string, from: string | null) => rename && from && title.endsWith(`(${from})`) ? `${title.slice(0, -from.length - 2)}(${rename})` : title;
  for (const f of figs) {
    const sheet = byLabel.get(f.label);
    if (!sheet) { plan.missing.push(f.label); continue; }
    done.add(sheet.id);
    const rows = f.spots.filter(s => !s.callout_no);
    const left = new Set(sheet.spots);
    const pairs = new Map<ExtractedHotspot, SavedSpot>();
    // 같은 품번이 한 쪽에 여러 줄일 수 있다: 같은 높이의 줄을 먼저 짝짓고, 자리가 어긋난 줄은 남은 것끼리 차례로
    for (const near of [true, false]) for (const r of rows) {
      if (pairs.has(r)) continue;
      const hit = [...left].filter(s => s.part_code === r.part_code && (!near || Math.abs(s.y - r.y) < 0.9))
        .sort((a, b) => Math.abs(a.y - r.y) - Math.abs(b.y - r.y) || a.x - b.x)[0];
      if (hit) { pairs.set(r, hit); left.delete(hit); }
    }
    const good = [...pairs].filter(([r, s]) => Math.abs(s.y - r.y) < 0.9).map(([, s]) => s);
    const x = good.length ? median(good.map(s => s.x)) : null;
    const w = good.length ? median(good.map(s => s.w)) : null;
    const item: FillItem = { id: sheet.id, spots: [], add: [] };
    for (const r of rows) {
      const s = pairs.get(r);
      const pos = { x: x ?? r.x, y: r.y, w: w ?? r.w, h: r.h };
      if (!s) { item.add.push({ ...r, ...pos }); plan.added++; continue; }
      const spot: FillSpot = { id: s.id };
      if (!s.part_name && r.part_name) { spot.part_name = r.part_name; plan.names++; }
      if (!s.hasFit && r.fitment) { spot.fitment = r.fitment; plan.quantities++; }
      if (Math.abs(s.y - r.y) >= 0.9) { Object.assign(spot, pos); plan.moved++; }
      if (Object.keys(spot).length > 1) item.spots.push(spot);
    }
    const auto = FIG_TITLE.test(sheet.title) && !!sheet.model_name && sheet.title.endsWith(`(${sheet.model_name})`);
    const title = auto && FIG_TITLE.test(f.title) ? `${f.title} (${rename || sheet.model_name})` : relabel(sheet.title, sheet.model_name);
    if (title !== sheet.title) { item.title = title; plan.titles++; }
    plan.items.push(item);
  }
  // 색인 쪽처럼 새로 읽을 때 도면으로 치지 않는 쪽도 책 번호(와 고친 기종 이름)는 같이 단다
  for (const s of saved) if (!done.has(s.id)) {
    const title = relabel(s.title, s.model_name);
    plan.items.push({ id: s.id, ...(title !== s.title ? { title } : {}), spots: [], add: [] });
  }
  return plan;
}

/** 도면 메모 「YR6D.pdf 12쪽 자동 등록」 → 파일 이름과 쪽 표시 */
export function sheetSource(notes?: string | null): { file: string; label: string } | null {
  const m = notes?.match(/^(.+) (\d+(?:~\d+)?)쪽/);
  return m ? { file: m[1], label: m[2] } : null;
}
