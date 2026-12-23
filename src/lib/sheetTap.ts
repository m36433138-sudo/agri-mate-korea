import type { Box, Size } from "./photoMatch";

/**
 * 도면에서 누른 번호 고르기.
 * 휴대폰에서 도면 번호는 10px 안팎이고 옆 번호와 붙어 있어서, 손가락이 조금만 빗나가도 옆 부품이 열렸다.
 * 그래서 상자 위가 아니어도 가장 가까운 번호를 고르고, 둘 이상이 비슷하게 가까우면 고르지 않고 모두 돌려준다(화면이 물어본다).
 */
export type TapSpot = Box & {
  id: string;
  part_code: string;
  part_name?: string | null;
  callout_no?: string | null;
  target_diagram_id?: string | null;
  fitment?: { no?: string | null } | null;
};

/** 손가락·마우스가 닿는다고 보는 거리와, 「비슷하게 가깝다」고 보는 차이 (px) */
const FINGER = { reach: 24, tie: 10 }, MOUSE = { reach: 6, tie: 0 };
const MOST = 6;

export const spotNo = (h: TapSpot): string | null => h.fitment?.no ?? h.callout_no ?? null;
/** 부품표의 줄 (그림 번호도, 다른 도면으로 가는 칸도 아닌 것) */
export const inTable = (h: TapSpot) => !h.callout_no && !h.target_diagram_id;
const same = (a: TapSpot, b: TapSpot) => (a.target_diagram_id || b.target_diagram_id
  ? a.target_diagram_id === b.target_diagram_id
  : a.part_code === b.part_code && spotNo(a) === spotNo(b));

/** 누른 자리(p, %)의 부품. 하나면 바로 열고, 여럿이면 물어볼 후보(번호 순), 없으면 빈 배열. shown = 지금 보이는 그림 크기(px) */
export function tapSpots<T extends TapSpot>(spots: readonly T[], p: { x: number; y: number }, shown: Size, finger: boolean): T[] {
  const { reach, tie } = finger ? FINGER : MOUSE;
  const near = spots.map((h) => {
    const [x, y, w, k] = [Number(h.x), Number(h.y), Number(h.w), Number(h.h)];
    const d = Math.hypot((Math.max(x - p.x, 0, p.x - x - w) / 100) * shown.w, (Math.max(y - p.y, 0, p.y - y - k) / 100) * shown.h);
    return { h, d, size: w * k };
  }).filter((n) => n.d <= reach).sort((a, b) => a.d - b.d || a.size - b.size);
  if (!near.length) return [];
  const [first] = near;
  const out = [first.h];
  for (const n of near.slice(1)) {
    if (out.length === MOST || n.d - first.d > tie) break;
    // 작은 상자를 품은 큰 상자(사진의 「도면으로 이동」 칸 등)는 후보가 아니다
    if (first.d === 0 && n.d === 0 && n.size > first.size * 4) continue;
    if (!out.some((h) => same(h, n.h))) out.push(n.h);
  }
  // 부품표 줄은 위에서부터, 그림 번호는 번호 순
  const rank = (h: T) => { const [a, b = "0"] = (spotNo(h) ?? "").split("-"); const n = parseInt(a, 10); return Number.isNaN(n) ? 1e6 : n * 100 + (parseInt(b, 10) || 0); };
  return out.every(inTable) ? out.sort((a, b) => Number(a.y) - Number(b.y)) : out.sort((a, b) => rank(a) - rank(b));
}

/** 후보 번호들이 손가락으로 누를 만한 크기(want px)로 보이게 당길 자리(%). pane = 도면 칸, shown = 지금 보이는 그림 크기(px) */
export function closeUp(spots: readonly Box[], pane: Size, shown: Size, want = 38, fill = 0.62): Box {
  const x0 = Math.min(...spots.map((b) => Number(b.x))), y0 = Math.min(...spots.map((b) => Number(b.y)));
  const x1 = Math.max(...spots.map((b) => Number(b.x) + Number(b.w))), y1 = Math.max(...spots.map((b) => Number(b.y) + Number(b.h)));
  const smallest = Math.max(0.1, Math.min(...spots.map((b) => (Math.min(Number(b.w) * shown.w, Number(b.h) * shown.h) / 100))));
  const k = Math.max(1, want / smallest); // 지금보다 몇 배
  const w = Math.max((x1 - x0) * 1.3, ((pane.w * fill) / (shown.w * k)) * 100), h = Math.max((y1 - y0) * 1.3, ((pane.h * fill) / (shown.h * k)) * 100);
  return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h };
}

/**
 * 도면 칸의 높이(px)와 처음 보여 줄 자리(%, 이 너비가 칸에 꽉 차게).
 * 휴대폰에서 얀마 책(가로 쪽: 왼쪽 그림, 오른쪽 부품표)은 그림 쪽 절반부터 크게 보여 준다.
 */
export function sheetFrame(ratio: number, w: number, winH: number, o: { photo: boolean; wide: boolean }): { height: number; home: Box } {
  const all = { x: 0, y: 0, w: 100, h: 100 };
  const full = w / ratio;
  if (w >= 640) return { height: Math.min(full, Math.max(winH * 0.82, w / 1.3)), home: all };
  if (o.photo) return { height: Math.min(full, winH * 0.7), home: all };
  if (ratio > 1.15 && !o.wide) return { height: Math.min(full * 2, winH * 0.62), home: { ...all, w: 50 } };
  return { height: Math.min(full, winH * 0.64), home: all };
}
