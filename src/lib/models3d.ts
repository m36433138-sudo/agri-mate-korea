import { AXLE } from "./axle3d";
import { figLabel } from "./diagramBook";
import { MACHINES, YR6D, YR8D, inMachineBook, machineOf, machinePath, type Machine } from "./machine3d";
import { codeOf, partsOfGroup, type Model3d, type Side } from "./model3d";
import { PLANTING } from "./planting3d";
import { SHAFTS } from "./shafts3d";
import { AXLE_6, PLANTING_6, SHAFTS_6 } from "./yr6d3d";

/** 하나씩 떼어 볼 수 있는 자세한 3D 모형들 */
export const MODELS_3D: Model3d[] = [AXLE, PLANTING, SHAFTS, AXLE_6, PLANTING_6, SHAFTS_6];
/** 「3D로 찾기」에 나오는 것: 기종마다 기계 한 대가 먼저 */
export const SHOWN_3D: { id: string; path: string; model: string; label?: string; title: string; short: string }[] = MACHINES.flatMap((m) => [m, ...MODELS_3D.filter((x) => x.model === m.model)]);
/** 모델을 고르기 전 ⋯ 메뉴에 나오는 것: 기계마다 한 대씩과, 두 기종이 거의 같은 자세한 모형은 한 벌만 */
export const MENU_3D: typeof SHOWN_3D = [...MACHINES, ...MODELS_3D.filter((x) => x.model === YR8D.model)];
const NO_DETAILS: Record<string, Model3d> = {};
/** 전체 모형의 묶음 → 자세한 모형 */
const DETAILS: Record<string, Record<string, Model3d>> = {
  [YR8D.id]: { front: AXLE, rotor: PLANTING, rshaft: SHAFTS, ptoshaft: SHAFTS },
  [YR6D.id]: { front: AXLE_6, rotor: PLANTING_6, rshaft: SHAFTS_6, ptoshaft: SHAFTS_6 },
};
export const detailsOf = (m: Machine): Record<string, Model3d> => DETAILS[m.id] ?? NO_DETAILS;
export const model3dOf = (id: string): Model3d => MODELS_3D.find((m) => m.id === id) ?? AXLE;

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
    return `${m.path}?side=${side}${group ? `&g=${group}` : ""}${part ? `&p=${part.key}` : ""}`;
  }
  return null;
}

/** 이 도면을 3D로 볼 자리: 자세한 모형이 있으면 그 부품으로, 없으면 기계 전체에서 그 부위로. 이앙기의 옛 엔진 책(책 번호 없음)은 엔진 자리로 간다 */
export function placePath(d: { title: string; model_name: string | null; catalog_edition?: string | null }, code?: string | null): string | null {
  const m = machineOf(d.model_name), no = figLabel(d.title, d.model_name).no;
  if (!m) return null;
  if (inMachineBook(m, d)) return modelPath(m.model, no, code) ?? machinePath(m, no, code);
  return d.catalog_edition || !("edition" in m.book) ? null : `${m.path}?a=engine&u=engine`;
}
