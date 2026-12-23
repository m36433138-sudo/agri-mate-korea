/**
 * 부품 도면 목록 받기 규칙 (diagram_list RPC, 0123).
 * 서버는 되풀이되는 칸을 books에 한 번만 적고 나머지를 칸별 배열로 보낸다. 기기에는 이 모양 그대로 저장해 두고,
 * 다음부터는 저장해 둔 목록을 바로 보여 준 뒤 그 사이 바뀐 도면만 받아 합친다.
 */
export type DiagramListData = {
  /** 서버 시각 (ms). 다음에 이 시각 뒤로 바뀐 것만 받는다 */
  at: number;
  /** 서버의 전체 도면 수와 id 합 — 합친 목록이 맞는지 확인한다 */
  n: number;
  sum: number;
  /** [기종, 기계 종류, 사진/도면, 제조사, 판본, 시작 번호, 끝 번호] */
  books: (string | null)[][];
  id: string[];
  title: string[];
  path: string[];
  sort: number[];
  made: number[];
  book: number[];
};

export type ListedDiagram = {
  id: string; title: string; image_path: string; sort_order: number; created_at: string;
  model_name: string | null; machine_type: string | null; kind: "diagram" | "photo"; manufacturer: string | null;
  catalog_edition: string | null; serial_start: string | null; serial_end: string | null;
};

/** 바뀐 것만 받을 때 겹쳐 받는 시간: 받던 순간에 저장 중이던 도면을 놓치지 않게 */
const OVERLAP = 10 * 60_000;
export const sinceOf = (list: DiagramListData) => new Date(list.at - OVERLAP).toISOString();

const COLUMNS = ["id", "title", "path", "sort", "made", "book"] as const;

/** 기기에 저장된 것이 깨졌거나 예전 모양이면 쓰지 않는다 */
export function isDiagramList(v: unknown): v is DiagramListData {
  const l = v as DiagramListData | null;
  return !!l && typeof l.at === "number" && Array.isArray(l.books)
    && COLUMNS.every((c) => Array.isArray(l[c]) && l[c].length === l.id.length);
}

/** id 앞 8자리(32비트)의 합. SQL diagram_list의 sum과 같은 계산 */
export const idSum = (ids: string[]) => ids.reduce((s, id) => s + parseInt(id.slice(0, 8), 16), 0);

/** 가진 목록이 서버의 전체와 같은 도면들인지 */
export const isWhole = (l: DiagramListData) => l.id.length === l.n && idSum(l.id) === l.sum;

export function decodeDiagramList(l: DiagramListData): ListedDiagram[] {
  return l.id.map((id, i) => {
    const [model_name, machine_type, kind, manufacturer, catalog_edition, serial_start, serial_end] = l.books[l.book[i]];
    return {
      id, title: l.title[i], image_path: l.path[i], sort_order: l.sort[i], created_at: new Date(l.made[i]).toISOString(),
      model_name, machine_type, kind: kind as ListedDiagram["kind"], manufacturer, catalog_edition, serial_start, serial_end,
    };
  });
}

/**
 * 저장해 둔 목록에 그 사이 바뀐 도면(delta)을 합친다. 정렬은 서버와 같다(sort_order → 나중에 올린 것 → id).
 * 합친 결과가 서버의 전체와 다르면(지워진 도면이 있으면) null — 전체를 다시 받아야 한다.
 */
export function mergeDiagramList(base: DiagramListData, delta: DiagramListData): DiagramListData | null {
  const head = { at: delta.at, n: delta.n, sum: delta.sum };
  if (delta.id.length === 0) {
    const same = { ...base, ...head };
    return isWhole(same) ? same : null;
  }
  const books = base.books.slice();
  const bookAt = new Map(books.map((b, i) => [JSON.stringify(b), i]));
  const toBook = delta.books.map((b) => {
    const k = JSON.stringify(b);
    let i = bookAt.get(k);
    if (i === undefined) { i = books.push(b) - 1; bookAt.set(k, i); }
    return i;
  });
  const cols = { id: base.id.slice(), title: base.title.slice(), path: base.path.slice(), sort: base.sort.slice(), made: base.made.slice(), book: base.book.slice() };
  const rowAt = new Map(cols.id.map((id, i) => [id, i]));
  delta.id.forEach((id, j) => {
    const i = rowAt.get(id) ?? cols.id.length;
    cols.id[i] = id; cols.title[i] = delta.title[j]; cols.path[i] = delta.path[j];
    cols.sort[i] = delta.sort[j]; cols.made[i] = delta.made[j]; cols.book[i] = toBook[delta.book[j]];
  });
  const order = cols.id.map((_, i) => i).sort((a, b) =>
    cols.sort[a] - cols.sort[b] || cols.made[b] - cols.made[a] || (cols.id[a] < cols.id[b] ? -1 : 1));
  const pick = <T,>(v: T[]) => order.map((i) => v[i]);
  const merged: DiagramListData = {
    ...head, books, id: pick(cols.id), title: pick(cols.title), path: pick(cols.path),
    sort: pick(cols.sort), made: pick(cols.made), book: pick(cols.book),
  };
  return isWhole(merged) ? merged : null;
}

/** 저장해 둔 것과 새로 받은 것이 화면에 보이는 내용까지 같은지 (같으면 화면을 다시 그리지 않는다) */
export function sameDiagramList(a: DiagramListData, b: DiagramListData): boolean {
  if (a.id.length !== b.id.length) return false;
  const books = a.books === b.books || JSON.stringify(a.books) === JSON.stringify(b.books);
  return books && COLUMNS.every((c) => a[c] === b[c] || (a[c] as unknown[]).every((v, i) => v === b[c][i]));
}
