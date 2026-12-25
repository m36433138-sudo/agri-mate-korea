/**
 * 부품책을 보고 만든 3D 모형이 같이 쓰는 규칙: 부품·묶음의 모양, 분해 거리, 번호표 자리, 도면의 번호와 잇기.
 * 모형마다의 부품표는 axle3d.ts(앞차축) · planting3d.ts(식부부) · shafts3d.ts(구동축)에 있고, 목록은 models3d.ts가 모은다.
 * 좌표는 mm, 왼쪽 것 기준으로 x 뒤 · y 위 · z 바깥(왼쪽). 오른쪽은 z를 뒤집어 그린다.
 * 왼쪽과 오른쪽이 서로 다른 것인 모형(구동축)은 묶음의 fig를 한쪽만 적는다: 그 묶음의 부품은 그쪽 제자리에 한 번만 있고 뒤집지 않는다 (onlySide).
 * 이 파일들은 three.js를 부르지 않아서 어느 화면에서나 써도 된다.
 */
export type Vec = [number, number, number];
export type Bounds = { min: Vec; max: Vec };
export type Side = "L" | "R";

/** 3D 화면의 주소: 같은 모형을 다른 부품책으로 보는 모델(version)은 ?m=모델을 붙인다. 빈 것은 뺀다 */
export function hrefOf(x: { path: string; model: string; version?: boolean; m?: string }, at: Record<string, string | null | undefined> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ m: x.version ? x.m ?? x.model : null, ...at })) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${x.path}?${s}` : x.path;
}

export type Part3d = {
  /** 모형 파일 안의 이름 */
  key: string;
  group: string;
  /** 도면의 번호 */
  no: string;
  code: string;
  name: string;
  /** 오른쪽 것에서 다른 번호 */
  right?: { no?: string; code?: string };
  /** 들어가는 수 (무엇에 대한 수인지는 묶음의 per) */
  qty: number | null;
  /** 크기의 근거: 부품 이름에 적힌 규격 / 도면·사진의 비율 */
  size?: "규격" | "비율";
  note?: string;
  /** 번호 줄이 닿을 자리 (여러 개로 된 부품, 큰 주물) */
  tip?: Vec;
};

/** 한 줄로 늘어놓을 부품 (first가 맨 위 · 맨 바깥 · 맨 뒤) */
export type Line = { axis: "x" | "y" | "z"; order: string[]; gap: number; shift?: Vec; /** 번호를 놓을 쪽 */ side?: 1 | -1; sides?: Record<string, 1 | -1>; /** 이 부품 다음에 더 띄울 거리 */ room?: Record<string, number> };
export type GroupSpec = {
  key: string;
  name: string;
  hint: string;
  /** 쪽마다의 그림 번호. 한쪽에만 있는 묶음은 다른 쪽을 비워 둔다 */
  fig: Record<Side, string>;
  /** 부품 수를 셀 때의 말: 한쪽에 / 로터 하나에 */
  per: string;
  lines: Line[];
  /** 다른 부품에 붙어 다니다 조금만 더 빠지는 것 (볼트, 핀, O링) */
  with?: Record<string, { of: string; by: Vec; side?: 1 | -1 }>;
  /** 자리를 알려 주려고 흐리게 보이는 다른 묶음의 부품 */
  ghost: string[];
  /** 한쪽 전체를 볼 때 이름표가 가리키는 자리와 놓을 쪽 (오른쪽 것은 뒤집는다). 없으면 이름표를 놓지 않는다 */
  tag?: { tip: Vec; side: 1 | -1 };
  /** 양쪽이 같이 쓰는 묶음 (뒤집지 않는다) */
  shared?: boolean;
  /** 부품책이 오른쪽 것도 왼쪽 것과 같은 쪽에서 그렸다: 보는 방향을 뒤집지 않는다 */
  book?: boolean;
  /** book인 큰 주물 묶음: 오른쪽 것은 보이는 면이 앞뒤로 바뀌므로 번호 줄이 닿을 자리(tip)의 x를 뒤집는다 */
  tipBack?: boolean;
  /** 번호를 옆(x)에 세울지 위아래(y)에 놓을지. 없으면 첫 줄의 방향을 보고 정한다 */
  across?: "x" | "y";
  /** 오른쪽 것에서 번호를 반대쪽에 놓을 부품 (없으면 모두) */
  flipRight?: string[];
  /** 보는 방향 (카메라가 있는 쪽) */
  dir?: Vec;
};

export type Model3d = {
  id: string;
  path: string;
  file: string;
  /** 부품책의 기종 */
  model: string;
  /** 같은 모형을 다른 부품책의 번호로 보는 모델: 주소는 같고 ?m=모델이 붙는다 */
  version?: boolean;
  /** 이앙기 앞차축 */
  title: string;
  /** 앞차축 */
  short: string;
  /** 다리 / 로터 */
  sideWord: string;
  /** 양쪽이 서로 다른 것일 때의 이름 */
  sideNames?: Record<Side, string>;
  parts: Part3d[];
  groups: GroupSpec[];
  /** 겉을 싸고 있는 것: 「속 보기」에서 비쳐 보인다 */
  shells: string[];
  /** 한쪽 전체를 볼 때는 빼는 것 */
  offSide?: (mesh: string) => boolean;
  /** 한쪽을 놓는 자리: 가운데에서 z만큼, 높이 y를 축으로 tilt(도)만큼 기울인다 */
  mount: { z: number; y: number; tilt: number };
  /** 양쪽이 같이 쓰는 부품 */
  shared?: (mesh: string) => boolean;
  /** 같은 것이 한 벌 더 붙는 자리 (한쪽 전체를 볼 때만) */
  twins?: { is: (mesh: string) => boolean; by: Vec; /** z축으로 반 바퀴 */ turn?: boolean }[];
  sideDir: Vec;
  /** 한쪽 전체를 볼 때 이름표를 옆(x, 없으면 이쪽)에 놓을지 위아래(y)에 놓을지: 가로로 긴 모형은 위아래 */
  sideAcross?: "x" | "y";
  whole: {
    dir: Vec;
    /** 전체를 볼 때의 안내 */
    hint: string;
    /** 단추에 붙는 설명 */
    sideHint?: string;
    /** 한쪽으로 들어가는 이름표 자리 (왼쪽 기준. 오른쪽이 다른 것이면 right) */
    tag: { mesh: string; tip: Vec; right?: { mesh: string; tip: Vec } };
    /** 전체를 볼 때만 흐리게 보이는 것. 양쪽이 서로 다른 모형에서는 한쪽 전체를 볼 때도 자리를 알려 준다 */
    ghost?: string;
    /** 한 조를 여러 자리에 놓아 전체를 만든다: 놓을 z들과 겉에서 보이는 부품 */
    units?: { at: number[]; show: string[] };
    /** 모형은 단순하지만 진짜 도면으로 가는 곳 */
    zones?: Zone[];
    /** 전체를 처음 볼 때 꽉 차게 담을 범위. 없으면 흐린 몸통까지 모두 */
    frame?: Bounds;
    /** 이름표를 옆(x)이나 위아래(y)로 빼고 줄로 잇는다. 없으면 가리키는 자리에 바로 놓는다. 왼쪽 것은 왼쪽, 오른쪽 것은 오른쪽에 */
    across?: "x" | "y";
    /** 묶음을 열기 전에도 색을 칠하고 이름표를 붙여 바로 갈 수 있게 하는 부품 (side는 한쪽 전체를 볼 때 이름표를 놓을 쪽) */
    marks?: { key: string; text: string; side: 1 | -1 }[];
    /** 흐린 몸통에 적는 이름 */
    names?: { text: string; tip: Vec }[];
    /** 자주 찾는 부품으로 바로 가는 목록 */
    quick?: { title: string; keys: string[] };
  };
  /** 화면 아래 안내 */
  about: string;
};
export type Zone = { key: string; name: string; hint: string; figs: string[]; tip: Vec };

export const SIDE_NAME: Record<Side, string> = { L: "왼쪽", R: "오른쪽" };
export const sideName = (m: Model3d, s: Side): string => m.sideNames?.[s] ?? `${SIDE_NAME[s]} ${m.sideWord}`;
export const codeOf = (p: Part3d, side: Side): string => (side === "R" && p.right?.code) || p.code;
export const noOf = (p: Part3d, side: Side): string => (side === "R" && p.right?.no) || p.no;
export const partOfKey = (m: Model3d, key: string | null | undefined): Part3d | null => m.parts.find((p) => p.key === key) ?? null;
export const partsOfGroup = (m: Model3d, g: string): Part3d[] => m.parts.filter((p) => p.group === g);
export const groupOf = (m: Model3d, key: string | null | undefined): GroupSpec | null => m.groups.find((g) => g.key === key) ?? null;
/** 한쪽에만 있는 묶음이면 그쪽 */
export const onlySide = (g: GroupSpec | null | undefined): Side | null => (!g || (g.fig.L && g.fig.R) ? null : g.fig.L ? "L" : "R");
/** 그쪽에 있는 묶음들 */
export const groupsOn = (m: Model3d, side: Side): GroupSpec[] => m.groups.filter((g) => g.fig[side]);

/** 모형 안에서 여럿으로 나뉜 같은 부품: 이름 끝의 b·c·d는 같은 부품의 다른 자리 (47-6 · 47-6b) */
export const meshPart = (mesh: string): string => mesh.replace(/(\d)[bcd]$/, "$1");
/** 그 부품을 이루는 모형 조각의 이름들 */
export const meshesOf = (key: string, all: Iterable<string>): string[] => [...all].filter((n) => meshPart(n) === key);

const AXIS = { x: 0, y: 1, z: 2 } as const;
const shiftOf = (l: Line): Vec => l.shift ?? [0, 0, 0];

/** 다 분해했을 때 부품마다 옮길 거리: 한 줄로 놓되 서로 gap만큼 띄우고, 줄의 가운데는 조립했을 때의 가운데에 둔다 */
export function explodedOffsets(spec: GroupSpec, boxes: Record<string, Bounds>): Record<string, Vec> {
  const out: Record<string, Vec> = {};
  const mids = spec.lines.map((l) => {
    const i = AXIS[l.axis], own = l.order.filter((k) => boxes[k]);
    return (Math.min(...own.map((k) => boxes[k].min[i])) + Math.max(...own.map((k) => boxes[k].max[i]))) / 2;
  });
  spec.lines.forEach((l, n) => {
    const i = AXIS[l.axis], own = l.order.filter((k) => boxes[k]), s = shiftOf(l);
    const len = (k: string) => boxes[k].max[i] - boxes[k].min[i], room = (k: string) => l.gap + (l.room?.[k] ?? 0);
    let top = mids[n] + (own.reduce((a, k) => a + len(k), 0) + own.slice(0, -1).reduce((a, k) => a + room(k), 0)) / 2;
    for (const k of own) {
      const v: Vec = [...s];
      v[i] += top - boxes[k].max[i];
      out[k] = v;
      top -= len(k) + room(k);
    }
  });
  for (const [k, w] of Object.entries(spec.with ?? {})) {
    const base = out[w.of] ?? [0, 0, 0];
    out[k] = [base[0] + w.by[0], base[1] + w.by[1], base[2] + w.by[2]];
  }
  return out;
}

export type LabelIn = { key: string; /** 부품 위의 자리 */ x: number; y: number; /** 부품 가장자리까지 */ reach: number; side: 1 | -1 };
export type LabelOut = LabelIn & { lx: number; ly: number };
/**
 * 번호표 자리: 부품 옆(across=가로) 또는 위아래(across=세로)로 빼고, 같은 쪽끼리 겹치지 않게 벌린다.
 * 옆으로 뺄 때는 번호를 한 줄로 세워 읽기 쉽게 한다. 칸 밖(위쪽 단추 자리 top 포함)으로는 나가지 않는다. 양쪽 줄이 가운데에서 만나면 바깥으로 더 뺀다.
 */
export function placeLabels(items: readonly LabelIn[], view: { w: number; h: number; top?: number }, across: "x" | "y", size = 26): LabelOut[] {
  const main = across === "x" ? "y" : "x", top = view.top ?? 0;
  const [mainMax, acrossMax] = across === "x" ? [view.h, view.w] : [view.w, view.h];
  const half = size / 2, step = size + 3;
  const keep = (v: number, max: number) => Math.min(max - half - 2, Math.max(half + 2 + (max === view.h ? top : 0), v));
  const out: LabelOut[] = [];
  for (const side of [-1, 1] as const) {
    const own = items.filter((i) => i.side === side).sort((a, b) => a[main] - b[main]);
    if (!own.length) continue;
    const pos = own.map((i) => keep(i[main], mainMax));
    for (let i = 1; i < pos.length; i++) pos[i] = Math.max(pos[i], pos[i - 1] + step);
    // 끝에서 넘치면 뒤에서부터 다시 당긴다
    const end = mainMax - half - 2;
    if (pos[pos.length - 1] > end) {
      pos[pos.length - 1] = end;
      for (let i = pos.length - 2; i >= 0; i--) pos[i] = Math.min(pos[i], pos[i + 1] - step);
    }
    const column = side * Math.max(...items.map((i) => side * i[across] + i.reach + size * 0.8));
    own.forEach((i, n) => {
      const a = keep(across === "x" ? column : i[across] + side * (i.reach + size), acrossMax);
      out.push({ ...i, lx: across === "x" ? a : pos[n], ly: across === "x" ? pos[n] : a });
    });
  }
  const la = across === "x" ? "lx" : "ly", max = acrossMax;
  for (let turn = 0; turn < 4; turn++) {
    let hit = false;
    for (const a of out) for (const b of out) {
      if (a === b || a.side === b.side || Math.abs(a.lx - b.lx) >= step || Math.abs(a.ly - b.ly) >= step) continue;
      hit = true;
      const [lo, hi] = a.side < b.side ? [a, b] : [b, a], mid = (lo[la] + hi[la]) / 2;
      lo[la] = keep(mid - step / 2 - 1, max);
      hi[la] = keep(mid + step / 2 + 1, max);
    }
    if (!hit) break;
  }
  return out;
}

/** 번호표를 놓을 방향과 쪽: 세로로 늘어놓은 것은 옆에, 가로(비스듬히)로 늘어놓은 것은 위아래에 (쪽을 정하지 않은 줄은 번갈아) */
export function labelPlan(spec: GroupSpec, side: Side): { across: "x" | "y"; sideOf: Record<string, 1 | -1> } {
  const across = spec.across ?? (spec.lines[0].axis === "y" ? "x" : "y");
  const sideOf: Record<string, 1 | -1> = {};
  const flip = (k: string) => (side === "R" && !spec.shared && !onlySide(spec) && across === "x" && (!spec.flipRight || spec.flipRight.includes(k)) ? -1 : 1);
  for (const l of spec.lines) l.order.forEach((k, i) => { sideOf[k] = ((l.sides?.[k] ?? l.side ?? (across === "x" ? -1 : i % 2 ? -1 : 1)) * flip(k)) as 1 | -1; });
  for (const [k, w] of Object.entries(spec.with ?? {})) sideOf[k] = ((w.side ?? 1) * flip(k)) as 1 | -1;
  return { across, sideOf };
}

/**
 * 도면에서 누른 번호 → 모형의 부품. 한 도면을 여러 묶음으로 나눈 모형에서는 보고 있는 묶음(now)을 먼저 본다.
 * 같은 부품번호가 두 번 나오면(플랜지볼트 M8X25) 그림 번호로 가리고, 3-1 같은 새 번호는 3번 부품으로 본다.
 */
export function partOnSheet(m: Model3d, fig: string, side: Side, now: string | null, h: { part_code: string; callout_no?: string | null; no?: string | null }): Part3d | null {
  const no = h.no ?? h.callout_no ?? null, base = no?.replace(/-\d+$/, "");
  const own = m.parts.filter((p) => groupOf(m, p.group)?.fig[side] === fig).sort((a, b) => Number(b.group === now) - Number(a.group === now));
  const same = own.filter((p) => codeOf(p, side) === h.part_code);
  return same.find((p) => noOf(p, side) === no) ?? same[0] ?? (no && base !== no ? own.find((p) => noOf(p, side) === base) ?? null : null);
}
