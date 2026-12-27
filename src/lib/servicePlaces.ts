import { ALL_MACHINES, figIn, modelsOfBook, pieceOfFig, unitOfFig, wholeOf, type Machine } from "./machine3d";
import { modelsIn } from "./serviceNotes";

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
  return { places: [], models: modelsIn(d.model_name) };
}
