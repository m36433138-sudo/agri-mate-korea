import { AXLE } from "./axle3d";
import { jdSecOf } from "./jdParts";
import { jd3dPath } from "./jdSections";
import { ALL_MACHINES, MACHINES, YR8D, closeUpOf, figIn, isEngineSheet, machinePath, modelsOfBook, type Machine, type Unit } from "./machine3d";
import { codeOf, hrefOf, partsOfGroup, type Model3d, type Side } from "./model3d";
import { PLANTER_VERSIONS } from "./planterVersions3d";
import { PLANTING } from "./planting3d";
import { SHAFTS } from "./shafts3d";
import { AXLE_6, PLANTING_6, SHAFTS_6 } from "./yr6d3d";

/** 하나씩 떼어 볼 수 있는 자세한 3D 모형들: 모형마다 하나씩, 그다음은 같은 모형을 다른 부품책으로 보는 모델들 */
export const MODELS_3D: Model3d[] = [AXLE, PLANTING, SHAFTS, AXLE_6, PLANTING_6, SHAFTS_6, ...PLANTER_VERSIONS];
type Shown = { id: string; path: string; model: string; version?: boolean; label?: string; title: string; short: string };
/** 「3D로 찾기」에 나오는 것: 기종마다 기계 한 대가 먼저. 같은 모형은 한 번만 나오고 모델은 3D 화면에서 고른다 */
export const SHOWN_3D: Shown[] = MACHINES.flatMap((m) => [m, ...MODELS_3D.filter((x) => x.model === m.model)]);
/** 고른 묶음(YR8D 계열 · YR08 …)의 모델들로 볼 수 있는 것: 모형마다 하나씩, 그 묶음에 있는 첫 모델로 */
export const shown3dOf = (models: readonly string[]): Shown[] =>
  SHOWN_3D.flatMap((s) => [...ALL_MACHINES, ...MODELS_3D].find((x) => x.id === s.id && models.includes(x.model)) ?? []);
/** 모델을 고르기 전 ⋯ 메뉴에 나오는 것: 기계마다 한 대씩과, 두 기종이 거의 같은 자세한 모형은 한 벌만 */
export const MENU_3D: Shown[] = [...MACHINES, ...MODELS_3D.filter((x) => x.model === YR8D.model)];
/** 목록에서 고른 모델(YR8DAG)의 책으로 여는 주소. 그 모델 것이 없으면 모형의 바탕 모델로 연다 */
export const openPath = (shown: Shown, model?: string | null): string =>
  hrefOf([...ALL_MACHINES, ...MODELS_3D].find((x) => x.id === shown.id && x.model === model) ?? shown);

/** 전체 모형의 묶음 → 자세한 모형 */
const PLACES: Record<string, string> = { front: "axle", rotor: "planting", rshaft: "shafts", ptoshaft: "shafts" };
export const detailsOf = (m: Machine): Record<string, Model3d> => Object.fromEntries(Object.entries(PLACES).flatMap(([unit, id]) => {
  const x = MODELS_3D.find((d) => d.model === m.model && d.id.startsWith(id));
  return x ? [[unit, x]] : [];
}));
/** 화면 주소의 모형. model은 같은 모형을 볼 부품책 (주소의 ?m=) */
export const model3dOf = (id: string, model?: string | null): Model3d => MODELS_3D.find((m) => m.id === id && m.model === model) ?? MODELS_3D.find((m) => m.id === id) ?? AXLE;

/**
 * 이 도면(기종 + 그림 번호)이 3D로 있으면 그 자리로 가는 주소. 오른쪽 것만 나오는 도면이면 오른쪽을 연다.
 * 한 도면을 여러 묶음으로 나눈 모형은 고른 부품이 든 묶음을 열고, 고른 것이 없으면 묶음을 고르는 자리로 간다.
 */
export function modelPath(model: string | null | undefined, fig: string | null | undefined, code?: string | null): string | null {
  if (!fig) return null;
  const name = (model ?? "").trim().toUpperCase();
  for (const m of MODELS_3D) {
    if (m.model !== name) continue;
    const side = (["L", "R"] as const).find((s: Side) => m.groups.some((g) => g.fig[s] === fig));
    if (!side) continue;
    const own = m.groups.filter((g) => g.fig[side] === fig);
    const part = code ? own.flatMap((g) => partsOfGroup(m, g.key)).find((p) => codeOf(p, side) === code) : undefined;
    const group = part?.group ?? (own.length === 1 ? own[0].key : null);
    return hrefOf(m, { side, g: group, p: part?.key });
  }
  return null;
}

/** 전체에서 고른 자리를 더 자세히 볼 주소: 하나씩 떼어 보는 모형이나, 그 부위만 따로 그린 모형(콤바인 예취부)의 같은 그림 */
export function closerPath(m: Machine, unit: Unit, fig: string | null, code?: string | null): string | null {
  const detail = detailsOf(m)[unit.key], close = closeUpOf(m, unit.area);
  return modelPath(m.model, fig, code) ?? (detail ? hrefOf(detail) : close && (machinePath(close, fig, code) ?? hrefOf(close)));
}

/** 이 도면을 3D로 볼 자리: 자세한 모형이 있으면 그 부품으로, 없으면 기계 전체에서 그 부위로 (콤바인 예취부는 예취부 3D 먼저). 이앙기의 옛 엔진 책(책 번호 없음)은 엔진 자리로 간다 */
export function placePath(d: { title: string; model_name: string | null; catalog_edition?: string | null; image_path?: string | null }, code?: string | null): string | null {
  const name = (d.model_name ?? "").trim().toUpperCase(), all = ALL_MACHINES.filter((m) => modelsOfBook(m).includes(name));
  for (const m of [...all.filter((x) => x.only), ...all.filter((x) => !x.only)]) {
    const fig = figIn(m, d), path = fig && (modelPath(m.model, fig, code) ?? machinePath(m, fig, code));
    if (path) return path;
  }
  const old = all.find((m) => m.model === name && isEngineSheet(m, d));
  if (old) return hrefOf(old, { a: "engine", u: "engine" });
  // 존디어 책은 쪽으로 나눈 묶음과 제목으로 가린 부품의 자리로
  const sheet = { ...d, catalog_edition: d.catalog_edition ?? null, image_path: d.image_path ?? "" }, sec = jdSecOf(sheet);
  return sec ? jd3dPath(sheet, sec) : null;
}
