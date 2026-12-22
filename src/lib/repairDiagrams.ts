import { modelsOf, matchesModel, planterModel } from "./diagramModelGroup";

export type RepairDiagramCandidate = {
  diagramId: string;
  title: string;
  model: string | null;
  codes: string[];
  sameModel: boolean;
};

const bare = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");

/** 기계 모델(예: YH7140)이 도면 책(예: 「YH6140 / YH7140」)에 들어가는지 */
export function bookMatchesMachine(bookModel: string | null, machineModel: string | null): boolean {
  const m = bare(machineModel);
  if (!m || !bookModel) return false;
  const names = [bookModel, ...modelsOf(bookModel)].flatMap((n) => n.split(/[/,]/)).map(bare).filter(Boolean);
  // 「YH7140DXK」처럼 뒤에 사양이 붙어도 책 기종(YH7140)으로 시작하면 같은 기종
  return names.some(n => matchesModel(n, m));
}

/**
 * 수리에 들어간 부품번호가 나오는 도면 후보: 같은 기종 책 먼저, 그다음 많이 겹치는 도면 순.
 */
export function rankRepairDiagrams(
  hits: { diagram_id: string; part_code: string }[],
  diagrams: Map<string, { id: string; title: string; model_name: string | null }>,
  machineModel: string | null,
): RepairDiagramCandidate[] {
  const byDiagram = new Map<string, Set<string>>();
  for (const h of hits) {
    if (!diagrams.has(h.diagram_id)) continue;
    const set = byDiagram.get(h.diagram_id) ?? new Set<string>();
    set.add(h.part_code);
    byDiagram.set(h.diagram_id, set);
  }
  const out: RepairDiagramCandidate[] = [];
  for (const [id, codes] of byDiagram) {
    const d = diagrams.get(id)!;
    out.push({ diagramId: id, title: d.title, model: d.model_name, codes: [...codes].sort(), sameModel: bookMatchesMachine(d.model_name, machineModel) });
  }
  out.sort((a, b) => Number(b.sameModel) - Number(a.sameModel) || b.codes.length - a.codes.length || a.title.localeCompare(b.title, "ko"));
  return out;
}

const flagsOf = (chip: string) => Math.max(0, ...chip.split(/[/,]/).map(n => planterModel(n)?.flags.length ?? 0));

/**
 * 도면 고르기 창의 기종 버튼 중 수리 기계와 같은 기종을 고른다.
 * 「YH7140DXK」면 「YH6140 / YH7140」 버튼처럼 가장 짧은(가장 딱 맞는) 버튼을 우선한다.
 * 이앙기는 사양 글자가 많이 맞는 책(YR6DZAG → YR6DAG)이 먼저다.
 */
export function machineModelChip(chips: string[], machineModel: string | null): string | null {
  const hits = chips.filter((c) => bookMatchesMachine(c, machineModel));
  if (hits.length === 0) return null;
  return [...hits].sort((a, b) => flagsOf(b) - flagsOf(a) || a.length - b.length)[0];
}

/** 사양 글자(A·G·R)를 뗀 계열 이름: YR6DZA-F → YR6D, YT5113A → YT5113. 얀마 이앙기·트랙터만 */
function seriesOf(name: string): string | null {
  return planterModel(name)?.series ?? bare(name).match(/^((?:YT|EG)\d+)(?:AR|A|R)?/)?.[1] ?? null;
}

export type SeriesBooks = {
  /** 처음 열 버튼 */
  chip: string | null;
  /** 이 기계 사양과 똑같은 책이 있는지. 없으면 비슷한 책이라 부품이 다를 수 있다 */
  exact: boolean;
  /** 같은 계열의 다른 책들 */
  near: string[];
};

/**
 * 기계에 맞는 책과, 같은 계열의 다른 사양 책들. 딱 맞는 책이 없으면 가까운 책을 고르되 exact=false로 알린다
 * (YR6D 책이 없을 때 YR6DA, YT5113A 책이 없을 때 YT5113).
 */
export function seriesBooks(chips: string[], machineModel: string | null): SeriesBooks {
  const fit = machineModelChip(chips, machineModel);
  const series = machineModel ? seriesOf(machineModel) : null;
  if (!series) return { chip: fit, exact: !!fit, near: [] };
  const names = (c: string) => c.split(/[/,]/).map(n => n.trim());
  const same = chips.filter(c => names(c).some(n => seriesOf(n) === series))
    .sort((a, b) => flagsOf(a) - flagsOf(b) || a.length - b.length || a.localeCompare(b));
  const chip = fit ?? same[0] ?? null;
  const own = planterModel(machineModel!);
  const exact = !!fit && (!own || names(fit).some(n => planterModel(n)?.flags === own.flags && planterModel(n)?.series === own.series));
  return { chip, exact, near: same.filter(c => c !== chip) };
}
