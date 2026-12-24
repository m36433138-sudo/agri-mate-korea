import { AXLE } from "./axle3d";
import { codeOf, partsOfGroup, type Model3d, type Side } from "./model3d";
import { PLANTING } from "./planting3d";

/** 볼 수 있는 3D 모형들 */
export const MODELS_3D: Model3d[] = [AXLE, PLANTING];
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
