import type { Catalog } from "./diagramCatalog";
import { brandOf, canonicalModelName, categoryOf, DIAGRAM_BRANDS, DIAGRAM_CATEGORIES, modelsOf, planterModel, type DiagramCategory } from "./diagramModelGroup";

export type SeriesSheet = Catalog & {
  model_name: string | null;
  machine_type?: string | null;
  manufacturer?: string | null;
  sort_order: number;
  created_at: string;
};

/** 계열 안에서 고르는 모델 하나. 같은 모델의 책이 여러 권이면(존디어 6140M) 책마다 하나씩이고 edition이 있다 */
export type SeriesModel = { key: string; label: string; model: string; edition: string | null };

/** 이름이 거의 같은 기종 묶음: YR8D · YR8DA · YR8DAG → 「YR8D」 */
export type Series = {
  key: string;
  label: string;
  brand: string;
  categories: DiagramCategory[];
  /** modelsOf 이름들, 먼저 나온 책부터 */
  models: string[];
  /** 둘 이상일 때만 화면에 고르기 줄을 보인다 */
  choices: SeriesModel[];
};

/**
 * 기종 이름에서 뒤에 붙은 사양 글자를 뗀다: YR8DAG → YR8D, VP60SDX → VP60, YT5113AR → YT5113.
 * 숫자로 시작하는 존디어 이름은 끝 글자(6140M · 6140R)가 다른 기계라 그대로 둔다.
 */
export function seriesBase(model: string): string {
  const one = (name: string) => planterModel(name)?.series ?? name.match(/^([A-Z]{1,4}\d{1,5})[A-Z]{1,4}$/)?.[1] ?? name;
  return model.split(" / ").map(one).join(" / ");
}

/**
 * 책이 나온 차례를 책 번호로 안다: 0CNP6-M04321 → 0CNP7-M00500 → 0CNP7-M02480, PC4689 → PC14295.
 * 표지에 찍힌 달은 PDF를 내려받은 달이라 쓰지 않는다. 번호를 모르면 null.
 */
export function bookSeq(edition?: string | null): number | null {
  const yanmar = edition?.match(/0CNP(\d)-M(\d{5})/i);
  if (yanmar) return Number(yanmar[1]) * 100_000 + Number(yanmar[2]);
  const deere = edition?.match(/^PC\s?(\d+)/i);
  return deere ? Number(deere[1]) : null;
}

const shortEdition = (edition: string) => edition.match(/0CNP\d-(M\d{5})/i)?.[1] ?? edition;
const byName = (a: string, b: string) => a.localeCompare(b, "ko", { numeric: true });
const rank = (list: readonly string[], v: string) => { const i = list.indexOf(v); return i < 0 ? list.length : i; };
const seriesKey = (brand: string, model: string) => `${brand}|${seriesBase(model)}`;

/** 도면들을 계열로 묶는다. 제조사 → 분류 → 이름 순서(살포기처럼 100장이 안 되는 얇은 책은 뒤), 계열 안의 모델은 먼저 나온 책부터 */
export function buildSeries<T extends SeriesSheet>(sheets: readonly T[]): Series[] {
  type Draft = { brand: string; base: string; categories: Set<DiagramCategory>; editions: Map<string, Set<string>>; sheets: number };
  const drafts = new Map<string, Draft>();
  for (const d of sheets) {
    const brand = brandOf(d.manufacturer);
    for (const model of modelsOf(d.model_name)) {
      const key = seriesKey(brand, model);
      let s = drafts.get(key);
      if (!s) drafts.set(key, s = { brand, base: seriesBase(model), categories: new Set(), editions: new Map(), sheets: 0 });
      s.sheets++;
      s.categories.add(categoryOf(d.model_name, d.machine_type));
      let eds = s.editions.get(model);
      if (!eds) s.editions.set(model, eds = new Set());
      if (d.catalog_edition) eds.add(d.catalog_edition);
    }
  }
  const out = [...drafts].map(([key, s]): Series => {
    const seqs = new Map([...s.editions].map(([m, eds]) => {
      const known = [...eds].map(bookSeq).filter((n): n is number => n !== null);
      return [m, known.length ? Math.min(...known) : null];
    }));
    // 책 번호를 다 알 때만 번호로, 하나라도 모르면 짧은 이름(기본형)부터
    const numbered = [...seqs.values()].every((n) => n !== null);
    const models = [...s.editions.keys()].sort((a, b) =>
      (numbered ? seqs.get(a)! - seqs.get(b)! : 0) || a.length - b.length || byName(a, b));
    const choices = models.flatMap((model): SeriesModel[] => {
      const eds = [...s.editions.get(model)!].sort((a, b) => (bookSeq(a) ?? 0) - (bookSeq(b) ?? 0) || byName(a, b));
      if (eds.length < 2) return [{ key: model, label: model, model, edition: null }];
      return eds.map((edition) => ({ key: `${model}|${edition}`, label: `${model} · ${shortEdition(edition)}`, model, edition }));
    });
    return { key, label: models.length === 1 ? models[0] : s.base, brand: s.brand, categories: [...s.categories], models, choices };
  });
  const cat = (s: Series) => Math.min(...s.categories.map((c) => rank(DIAGRAM_CATEGORIES, c)));
  const thin = (s: Series) => Number(drafts.get(s.key)!.sheets < 100);
  return out.sort((a, b) => rank(DIAGRAM_BRANDS, a.brand) - rank(DIAGRAM_BRANDS, b.brand) || cat(a) - cat(b) || thin(a) - thin(b) || byName(a.label, b.label));
}

/** 같은 모델로 책이 두 권 이상이라 카드에 책 번호를 보여야 하는 도면을 가린다 (존디어 6140M) */
export function severalBooks(series: readonly Series[]): (d: SeriesSheet) => boolean {
  const names = new Set(series.flatMap((s) => s.choices.filter((c) => c.edition).map((c) => `${s.brand}|${c.model}`)));
  return (d) => names.size > 0 && modelsOf(d.model_name).some((m) => names.has(`${brandOf(d.manufacturer)}|${m}`));
}

/** 이 도면이 고른 계열(과 모델)에 드는지 */
export function inSeries(d: SeriesSheet, series: Series, choice?: SeriesModel | null): boolean {
  if (brandOf(d.manufacturer) !== series.brand) return false;
  const models = modelsOf(d.model_name);
  if (choice) return models.includes(choice.model) && (choice.edition === null || d.catalog_edition === choice.edition);
  return models.some((m) => series.models.includes(m));
}

/**
 * 한 기종으로 등록된 도면을 원래 파일(본체·엔진·커터)끼리 나눈다. 목록 순서(sort_order = PDF 쪽)로 들어온다.
 * 쪽 번호가 겹치지 않으면 나눌 것이 없다. 겹치면 올린 차례로 훑어 쪽 번호가 되돌아가는 곳이 다음 파일이다.
 * 빠진 쪽만 나중에 더 올린 것은 그 쪽이 비어 있는 책에 넣는다. 큰 책(본체)이 앞.
 */
export function splitFiles<T extends { sort_order: number; created_at: string }>(rows: readonly T[]): T[][] {
  if (!rows.some((r, i) => i > 0 && rows[i - 1].sort_order === r.sort_order)) return rows.length ? [[...rows]] : [];
  const made = [...rows].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.sort_order - b.sort_order));
  const runs: T[][] = [];
  for (const r of made) {
    const run = runs[runs.length - 1];
    if (run && r.sort_order > run[run.length - 1].sort_order) run.push(r); else runs.push([r]);
  }
  const files: { rows: T[]; pages: Set<number>; from: number; to: number }[] = [];
  for (const run of runs.sort((a, b) => b.length - a.length)) {
    const from = run[0].sort_order, to = run[run.length - 1].sort_order;
    const home = files.find((f) => from >= f.from && to <= f.to && run.every((r) => !f.pages.has(r.sort_order)));
    if (home) { home.rows.push(...run); run.forEach((r) => home.pages.add(r.sort_order)); }
    else files.push({ rows: [...run], pages: new Set(run.map((r) => r.sort_order)), from, to });
  }
  return files.map((f) => f.rows.sort((a, b) => a.sort_order - b.sort_order)).sort((a, b) => b.length - a.length);
}

/**
 * 목록 순서: 계열 → 먼저 나온 모델 → 그 모델의 책(본체 먼저, 엔진·커터 같은 얇은 책은 뒤) → PDF 쪽.
 * 여러 계열이 함께 쓰는 책(YH470·570·5101 커터)은 그 계열들의 자기 책 뒤에 둔다. 기종이 없는 낱장은 맨 뒤.
 */
export function inBookOrder<T extends SeriesSheet>(sheets: readonly T[], series: readonly Series[]): T[] {
  const place = new Map<string, [number, number]>();
  series.forEach((s, i) => s.models.forEach((m, k) => place.set(`${s.brand}|${m}`, [i, k])));
  const buckets = new Map<string, T[]>();
  for (const d of sheets) {
    const key = `${brandOf(d.manufacturer)}|${canonicalModelName(d.model_name)}|${d.catalog_edition ?? ""}`;
    const b = buckets.get(key);
    if (b) b.push(d); else buckets.set(key, [d]);
  }
  const books = [...buckets.values()].flatMap((rows) => {
    const d = rows[0], brand = brandOf(d.manufacturer), models = modelsOf(d.model_name);
    const spots = models.map((m) => place.get(`${brand}|${m}`)).filter((p): p is [number, number] => !!p);
    const shared = new Set(spots.map((p) => p[0])).size > 1;
    const at = spots.length ? Math.max(...spots.map((p) => p[0])) : series.length;
    const model = shared ? 999 : Math.min(...spots.map((p) => p[1]), 999);
    return splitFiles(rows).map((file) => ({ file, at, model, name: canonicalModelName(d.model_name), seq: bookSeq(d.catalog_edition) ?? 0 }));
  });
  // 같은 모델의 책 가운데 가장 두꺼운 것의 1/3보다 얇으면 엔진·커터 책으로 본다
  const thick = new Map<string, number>();
  for (const b of books) thick.set(`${b.at}|${b.model}`, Math.max(thick.get(`${b.at}|${b.model}`) ?? 0, b.file.length));
  const thin = (b: (typeof books)[number]) => Number(b.file.length * 3 < thick.get(`${b.at}|${b.model}`)!);
  return books
    .sort((a, b) => a.at - b.at || a.model - b.model || thin(a) - thin(b) || a.seq - b.seq || b.file.length - a.file.length || byName(a.name, b.name))
    .flatMap((b) => b.file);
}

/** 기계에 맞춰 고른 모델 이름(modelsOf)이 든 계열과 그 모델 */
export function findModel(series: readonly Series[], model: string | null): { series: Series; choice: SeriesModel | null } | null {
  const s = model ? series.find((x) => x.models.includes(model)) : undefined;
  if (!s) return null;
  const own = s.choices.filter((c) => c.model === model);
  return { series: s, choice: s.choices.length > 1 && own.length === 1 ? own[0] : null };
}
