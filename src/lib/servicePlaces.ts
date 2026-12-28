import { ALL_MACHINES, areaOf, figIn, modelsOfBook, pieceOfFig, unitOf, unitOfFig, wholeOf, type Area, type Machine } from "./machine3d";
import { NOTE_BOOKS, modelsIn, type ServiceNote } from "./serviceNotes";
import { yt470Spot } from "./yt470Places";

/** 정비 자료의 자리 이름을 쓰는 전체 3D: 콤바인(YH6115 계열)과 트랙터(YT490 계열). 다른 기계는 배치가 달라 쓰지 않는다 */
const NOTE_MACHINES = ["yh6115all", "yt490"];
type Titled = { title: string; model_name?: string | null; catalog_edition?: string | null; image_path?: string | null };
export type NotePlace = { places: string[]; models: string[] };
const NOWHERE: NotePlace = { places: [], models: [] };

/** 이 기계의 그림들이 있는 자리 (예취부만 그린 모형이면 전체에서의 자리로) */
export function placesOfFigs(m: Machine, figs: readonly string[]): NotePlace {
  const whole = m.only ? wholeOf(m) : m;
  if (!whole || !NOTE_MACHINES.includes(whole.id)) return NOWHERE;
  const out = new Set<string>();
  for (const fig of figs) {
    const unit = unitOfFig(whole, fig), piece = pieceOfFig(unit, fig);
    if (unit) out.add(unit.key);
    if (unit && piece) out.add(`${unit.key}:${piece}`);
  }
  return { places: [...out], models: modelsIn(whole.model) };
}

/** 부품책 도면 한 장이 있는 자리. 3D 표가 없는 기종은 빈 자리 (부품번호로만 찾는다) */
export function placesOfSheet(d: Titled): NotePlace {
  const name = (d.model_name ?? "").trim().toUpperCase();
  for (const m of ALL_MACHINES) {
    if (!NOTE_MACHINES.includes(m.id) || !modelsOfBook(m).includes(name)) continue;
    const fig = figIn(m, d), at = fig ? placesOfFigs(m, [fig]) : NOWHERE;
    if (at.places.length) return at;
  }
  return { places: placesOfYt470(d), models: modelsIn(d.model_name) };
}

/** YT470·463은 3D가 따로 없지만 짜임이 YT490과 같아 그 자리 이름을 쓴다. 모델은 YT470 그대로라 YT490 책의 자료가 자리만으로 섞이지 않는다 */
function placesOfYt470(d: Titled): string[] {
  const spot = yt470Spot(d);
  if (!spot) return [];
  return spot.startsWith("=") ? [spot.slice(1)] : placesOfFigs(machineOfNote("yt490"), [spot]).places;
}

/** 정비 책의 자리 이름이 어느 3D 표의 것인지 (콤바인 책은 모두 YH6115 표, 트랙터 책은 YT490 표의 이름을 쓴다) */
const machineOfNote = (book: string): Machine => ALL_MACHINES.find((m) => m.id === (book.startsWith("yt") ? "yt490" : "yh6115all"))!;

/** 이 책의 자료들이 있는 부위 (기계의 부위 차례로) */
export function areasOfNotes(book: string, notes: readonly Pick<ServiceNote, "places">[]): { area: Area; n: number }[] {
  const m = machineOfNote(book), count = new Map<string, number>();
  for (const n of notes) for (const a of areaKeys(m, n)) count.set(a, (count.get(a) ?? 0) + 1);
  return m.areas.flatMap((area) => (count.has(area.key) ? [{ area, n: count.get(area.key)! }] : []));
}
const areaKeys = (m: Machine, n: Pick<ServiceNote, "places">): Set<string> => new Set(n.places.flatMap((p) => areaOf(m, unitOf(m, p.split(":")[0])?.area)?.key ?? []));
export const inArea = (book: string, n: Pick<ServiceNote, "places">, area: string): boolean => areaKeys(machineOfNote(book), n).has(area);

/** 부위 그림을 가져올 기계: 그 책의 모델을 그린 것 (겉모습이 다르다). 없으면 자리 이름을 쓰는 기계 */
export function boardMachine(book: string): Machine {
  const base = machineOfNote(book), models = (NOTE_BOOKS[book]?.models ?? "").split("·");
  return ALL_MACHINES.find((m) => m.id === base.id && modelsIn(m.model).some((x) => models.includes(x))) ?? base;
}

/** 한 부위의 자료를 묶음(퓨즈, 릴레이, 센서 …)마다 모은다. 여러 묶음에 걸친 것은 처음 적힌 묶음에 한 번만 */
export function byUnit<T>(book: string, area: string, items: readonly T[], placesOf: (x: T) => readonly string[]): { name: string; items: T[] }[] {
  const m = machineOfNote(book), out = new Map<string, T[]>();
  for (const x of items) {
    const unit = placesOf(x).map((p) => unitOf(m, p.split(":")[0])).find((u) => u?.area === area);
    if (unit) out.set(unit.key, [...(out.get(unit.key) ?? []), x]);
  }
  return m.units.flatMap((u) => (out.has(u.key) ? [{ name: u.name, items: out.get(u.key)! }] : []));
}

/** 자리 → 그 자리가 그려진 도면들. 한 책의 도면 수백 장을 한 번만 훑는다 */
export function sheetIndex<T extends Titled>(sheets: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const d of sheets) for (const p of placesOfSheet(d).places) out.set(p, [...(out.get(p) ?? []), d]);
  return out;
}
/** 이 자료의 도면: 그 조각이 그려진 도면이 있으면 그것만, 없으면 묶음의 도면 */
export function sheetsOfNote<T extends Titled>(n: Pick<ServiceNote, "places">, index: ReadonlyMap<string, T[]>): T[] {
  const of = (list: string[]) => [...new Set(list.flatMap((p) => index.get(p) ?? []))];
  const exact = of(n.places.filter((p) => p.includes(":")));
  return exact.length ? exact : of(n.places);
}
