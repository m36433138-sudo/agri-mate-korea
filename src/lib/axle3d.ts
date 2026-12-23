/**
 * 이앙기(YR8D) 앞차축 3D 모형의 부품·묶음·분해 순서.
 * 그림 자체는 public/models/front-axle.glb (scripts/models/front_axle.py가 만든다)이고, 여기 key가 그 안의 이름이다.
 * 좌표(mm): 왼쪽 다리 기준 x 뒤 · y 위 · z 바깥(바퀴 쪽). 오른쪽 다리는 z를 뒤집어 그린다.
 * 분해했을 때 늘어놓는 순서는 부품책의 선 순서 그대로다.
 */
export type Vec = [number, number, number];
export type Bounds = { min: Vec; max: Vec };
export type Side = "L" | "R";
export type AxleGroup = "47" | "50" | "49" | "51" | "63";

export const AXLE_MODEL = "YR8D";
export const SIDE_NAME: Record<Side, string> = { L: "왼쪽", R: "오른쪽" };

export type AxlePart = {
  key: string;
  group: AxleGroup;
  /** 도면의 번호 */
  no: string;
  code: string;
  name: string;
  /** 오른쪽 다리에서 다른 번호 */
  right?: { no?: string; code: string };
  /** 한쪽 다리에 들어가는 수 */
  qty: number;
  /** 크기의 근거: 부품 이름에 적힌 규격 / 도면·사진의 비율 */
  size: "규격" | "비율";
  note?: string;
  /** 번호 줄이 닿을 자리 (여러 개로 된 부품, 큰 주물) */
  tip?: Vec;
};

const SET = "새 번호는 케이스 4-1 · 앞차축 1-1 · 시일 3-1을 같이 바꿔야 해요";
export const AXLE_PARTS: AxlePart[] = [
  { key: "47-10", group: "47", no: "10", code: "1C7230-21950", name: "볼트 M12X25", qty: 1, size: "규격" },
  { key: "47-9", group: "47", no: "9", code: "1C7230-21900", right: { code: "1C7230-21910" }, name: "프레임조인트", qty: 1, size: "비율" },
  { key: "47-6", group: "47", no: "6", code: "1C7100-21500", name: "더스트시일 (기둥 55)", qty: 2, size: "비율" },
  { key: "47-20", group: "47", no: "20", code: "24550-055250", name: "부시 55X25", qty: 1, size: "규격" },
  { key: "47-5", group: "47", no: "5", code: "1C7100-21101-1", right: { code: "1C7100-21111-1" }, name: "너클아암", qty: 1, size: "비율", tip: [-26, 120, 55] },
  { key: "47-24", group: "47", no: "24", code: "26106-120352", name: "플랜지볼트 M12X35", qty: 4, size: "규격", tip: [48.6, 20, 25.3] },
  { key: "47-1", group: "47", no: "1", code: "1C7230-21030", name: "기어케이스커버", qty: 1, size: "비율", tip: [-20, 230, 19] },
  { key: "47-11", group: "47", no: "11", code: "22312-060120", name: "평행핀 M6X12", qty: 2, size: "규격", tip: [17, 288, 0] },
  { key: "47-23", group: "47", no: "23", code: "26106-080252", name: "플랜지볼트 M8X25", qty: 4, size: "규격", tip: [30, 187, 30] },
  { key: "47-16", group: "47", no: "16", code: "24321-000650", name: "O링 1AG65", qty: 1, size: "규격" },
  { key: "47-2", group: "47", no: "2", code: "1C7230-21040", name: "기어케이스조합", qty: 1, size: "비율", tip: [-20, 50, 20] },
  { key: "47-17", group: "47", no: "17", code: "24321-000800", name: "O링 1AG80", qty: 1, size: "규격" },
  { key: "47-12", group: "47", no: "12", code: "22312-080180", name: "평행핀 M8X16", qty: 1, size: "규격" },
  { key: "47-21", group: "47", no: "21", code: "26013-100352", name: "볼트 M10X35", qty: 4, size: "규격", tip: [40, 151, -212] },
  { key: "47-7", group: "47", no: "7", code: "1C7100-21510", name: "더스트시일 (기둥 50)", qty: 1, size: "비율" },
  { key: "47-8", group: "47", no: "8", code: "1C7100-21520", name: "그리스링", qty: 1, size: "비율" },
  { key: "47-19", group: "47", no: "19", code: "24550-050250", name: "부시 50X25", qty: 1, size: "규격" },
  { key: "47-13", group: "47", no: "13", code: "22312-100180", name: "평행핀 10X18", qty: 1, size: "규격" },
  { key: "47-3", group: "47", no: "3", code: "1C7230-21060", name: "프론트기어박스", qty: 1, size: "비율", tip: [-50, -90, 36] },
  { key: "47-15", group: "47", no: "15", code: "24311-000090", name: "O링 1AP9", qty: 3, size: "규격", tip: [32, -245, -31] },
  { key: "47-14", group: "47", no: "14", code: "23491-080002", name: "플러그 8", qty: 3, size: "규격", tip: [32, -245, -37] },
  { key: "47-18", group: "47", no: "18", code: "24321-001350", name: "O링 1AG135", qty: 1, size: "규격" },
  { key: "47-4", group: "47", no: "4", code: "1C723C-21070", name: "프론트베어링케이스", qty: 1, size: "비율", note: `4-1은 1C7500-21070. ${SET}` },
  { key: "47-22", group: "47", no: "22", code: "26106-080252", name: "플랜지볼트 M8X25", qty: 4, size: "규격", tip: [57, -154, 54] },

  { key: "50-5", group: "50", no: "5", code: "1C7230-22350", name: "서스펜션스프링 A (바깥)", qty: 1, size: "비율" },
  { key: "50-6", group: "50", no: "6", code: "1C7230-22360", name: "서스펜션스프링 B (가운데)", qty: 1, size: "비율" },
  { key: "50-7", group: "50", no: "7", code: "1C7230-22370", name: "서스펜션스프링 C (안쪽)", qty: 1, size: "비율" },
  { key: "50-4", group: "50", no: "4", code: "1C7100-22331", name: "베어링홀더", qty: 1, size: "비율" },
  { key: "50-13", group: "50", no: "13", code: "24520-511020", name: "쓰러스트베어링 51102", qty: 1, size: "규격" },
  { key: "50-12", group: "50", no: "12", code: "24165-000302", name: "스냅링 30", qty: 1, size: "규격" },
  { key: "50-9", group: "50", no: "9", code: "22252-000451", name: "스냅링 45", qty: 1, size: "규격" },
  { key: "50-11", group: "50", no: "11", code: "24104-060074", name: "볼베어링 6007UU", qty: 1, size: "규격" },
  { key: "50-2", group: "50", no: "2", code: "1C7230-22310", name: "프론트베벨기어 19T", qty: 1, size: "비율" },
  { key: "50-1", group: "50", no: "1", code: "1C7160-22300", name: "앞구동축", qty: 1, size: "비율" },
  { key: "50-10", group: "50", no: "10", code: "22252-000521", name: "스냅링 52", qty: 1, size: "규격" },
  { key: "50-8", group: "50", no: "8", code: "1E8450-59060", name: "베어링 5205RS", qty: 1, size: "규격" },
  { key: "50-3", group: "50", no: "3", code: "1C7230-22320", name: "프론트베벨기어 14T", qty: 1, size: "비율" },

  { key: "49-1", group: "49", no: "1", code: "1C7230-22230", name: "프론트베벨기어 15T", qty: 1, size: "비율" },
  { key: "49-4", group: "49", no: "4", code: "24104-062064", name: "볼베어링 6206UU", qty: 1, size: "규격" },
  { key: "49-2", group: "49", no: "2", code: "1C7230-22380", name: "칼러 57X61X195", qty: 1, size: "규격" },
  { key: "49-3", group: "49", no: "3", code: "22252-000621", name: "스냅링 62", qty: 1, size: "규격" },
  { key: "30-2", group: "49", no: "Fig.30", code: "1C7230-14001", right: { code: "1C7230-14011" }, name: "전방디퍼런셜축", qty: 1, size: "비율", note: "번호는 Fig.30 전방디퍼런셜 도면에 있어요" },

  { key: "51-1", group: "51", no: "1", code: "1C7230-22400", name: "앞차축", qty: 1, size: "비율", note: `1-1은 1C7230-22401. ${SET}` },
  { key: "51-3", group: "51", no: "3", code: "1E8420-55430", name: "오일시일 40X62X14", qty: 1, size: "규격", note: `3-1은 1C7500-23480 (40X68X15). ${SET}` },
  { key: "51-7", group: "51", no: "7", code: "24104-062074", name: "볼베어링 6207UU", qty: 1, size: "규격" },
  { key: "51-5", group: "51", no: "5", code: "22252-000721", name: "스냅링 72", qty: 1, size: "규격" },
  { key: "51-4", group: "51", no: "4", code: "22207-035230", name: "링 35X2.3", qty: 1, size: "규격" },
  { key: "51-2", group: "51", no: "2", code: "1C7230-22450", name: "베벨기어 38T", qty: 1, size: "비율" },
  { key: "51-6", group: "51", no: "6", code: "24104-062044", name: "볼베어링 6204UU", qty: 1, size: "규격" },

  { key: "63-2", group: "63", no: "2", code: "26013-120252", name: "볼트 M12X25", qty: 6, size: "규격", tip: [43.3, -180, 100] },
  { key: "63-1", group: "63", no: "1", code: "1C731C-24500", name: "전륜휠 650X95", qty: 1, size: "규격", tip: [-190, 20, 105] },
];

export const partOfKey = (key: string | null | undefined): AxlePart | null => AXLE_PARTS.find((p) => p.key === key) ?? null;
export const codeOf = (p: AxlePart, side: Side): string => (side === "R" && p.right ? p.right.code : p.code);
export const partsOfGroup = (g: AxleGroup): AxlePart[] => AXLE_PARTS.filter((p) => p.group === g);

/** 한 줄로 늘어놓을 부품 (first가 맨 위 또는 맨 바깥) */
type Line = { axis: "y" | "z"; order: string[]; gap: number; shift?: Vec; /** 번호를 놓을 쪽 */ side?: 1 | -1 };
export type GroupSpec = {
  key: AxleGroup;
  name: string;
  hint: string;
  fig: Record<Side, string>;
  lines: Line[];
  /** 다른 부품에 붙어 다니다 조금만 더 빠지는 것 (볼트, 핀, O링) */
  with?: Record<string, { of: string; by: Vec }>;
  /** 자리를 알려 주려고 흐리게 보이는 다른 묶음의 부품 */
  ghost: string[];
  /** 모형 위에 놓는 이름표 자리 */
  tip: Vec;
};

export const AXLE_GROUPS: GroupSpec[] = [
  {
    key: "47", name: "기둥 · 케이스", hint: "너클아암, 기어케이스, 기어박스, 부시, 시일", fig: { L: "47", R: "48" },
    lines: [{ axis: "y", gap: 16, order: ["47-10", "47-9", "47-6", "47-20", "47-5", "47-6b", "47-1", "47-16", "47-2", "47-7", "47-8", "47-19", "47-3"] }],
    with: {
      "47-24": { of: "47-5", by: [0, 46, 0] }, "47-11": { of: "47-1", by: [0, 26, 0] }, "47-23": { of: "47-1", by: [0, 40, 0] },
      "47-17": { of: "47-2", by: [0, 0, -30] }, "47-12": { of: "47-2", by: [0, 0, -44] }, "47-21": { of: "47-2", by: [0, 0, 50] },
      "47-13": { of: "47-3", by: [0, 34, 0] }, "47-18": { of: "47-3", by: [0, 0, 50] }, "47-4": { of: "47-3", by: [0, 0, 110] }, "47-22": { of: "47-3", by: [0, 0, 175] },
      "47-15": { of: "47-3", by: [0, 0, -18] }, "47-14": { of: "47-3", by: [0, 0, -46] },
    },
    ghost: [], tip: [-26, 120, 58],
  },
  {
    key: "50", name: "스프링 · 구동축", hint: "서스펜션 스프링, 앞구동축, 베벨기어, 베어링", fig: { L: "50", R: "50" },
    lines: [
      { axis: "y", gap: 14, side: 1, shift: [70, 0, -70], order: ["47-1", "50-5", "50-6", "50-7", "50-4", "50-13", "50-12", "50-9", "50-11", "50-2", "47-2"] },
      { axis: "y", gap: 22, side: -1, shift: [-105, 0, 105], order: ["50-1", "50-10", "50-8", "47-3", "50-3"] },
    ],
    ghost: ["47-1", "47-2", "47-3"], tip: [0, 262, 22],
  },
  {
    key: "49", name: "안쪽 기어 · 축", hint: "미션에서 오는 축, 베벨기어, 베어링, 칼러", fig: { L: "49", R: "49" },
    lines: [{ axis: "z", gap: 22, order: ["47-2", "49-1", "49-4", "49-2", "49-3", "30-2"] }],
    ghost: ["47-2"], tip: [0, 145, -170],
  },
  {
    key: "51", name: "바퀴 축", hint: "앞차축, 오일시일, 베어링, 큰 베벨기어", fig: { L: "51", R: "51" },
    lines: [{ axis: "z", gap: 24, order: ["51-1", "51-3", "47-4", "51-7", "51-5", "51-4", "51-2", "51-6", "47-3"] }],
    ghost: ["47-4", "47-3"], tip: [0, -205, 100],
  },
  {
    key: "63", name: "앞바퀴", hint: "전륜휠과 볼트 6개", fig: { L: "63", R: "63" },
    lines: [{ axis: "z", gap: 90, order: ["63-2", "63-1", "51-1"] }],
    ghost: ["51-1"], tip: [0, 90, 130],
  },
];
export const groupOf = (key: string | null | undefined): GroupSpec | null => AXLE_GROUPS.find((g) => g.key === key) ?? null;

/** 겉을 싸고 있는 것: 「속 보기」에서 비쳐 보인다 */
export const SHELLS = ["47-1", "47-2", "47-3", "47-4", "47-5", "47-9", "49-2"];
/** 모형 안에서 둘로 나뉜 같은 부품 (위·아래 더스트시일) */
export const meshPart = (mesh: string): string => (mesh === "47-6b" ? "47-6" : mesh);
export const meshesOf = (key: string): string[] => (key === "47-6" ? ["47-6", "47-6b"] : [key]);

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
    const len = (k: string) => boxes[k].max[i] - boxes[k].min[i];
    let top = mids[n] + (own.reduce((a, k) => a + len(k), 0) + l.gap * (own.length - 1)) / 2;
    for (const k of own) {
      const v: Vec = [...s];
      v[i] += top - boxes[k].max[i];
      out[k] = v;
      top -= len(k) + l.gap;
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

/** 번호표를 놓을 방향과 쪽: 세로로 늘어놓은 것은 옆에, 가로(비스듬히)로 늘어놓은 것은 위아래 번갈아 */
export function labelPlan(spec: GroupSpec, side: Side): { across: "x" | "y"; sideOf: Record<string, 1 | -1> } {
  const across = spec.lines[0].axis === "y" ? "x" : "y";
  const sideOf: Record<string, 1 | -1> = {};
  const flip = side === "R" && spec.key !== "49" && spec.key !== "51" && spec.key !== "63" ? -1 : 1;
  for (const l of spec.lines) l.order.forEach((k, i) => { sideOf[k] = ((across === "x" ? (l.side ?? -1) * flip : i % 2 ? -1 : 1) as 1 | -1); });
  for (const k of Object.keys(spec.with ?? {})) sideOf[k] = flip as 1 | -1;
  return { across, sideOf };
}

/** 도면에서 누른 번호 → 모형의 부품. 같은 번호가 두 번 나오면(플랜지볼트 M8X25) 그림 번호로 가린다 */
export function partOnSheet(g: AxleGroup, side: Side, h: { part_code: string; callout_no?: string | null; no?: string | null }): AxlePart | null {
  const no = h.no ?? h.callout_no ?? null;
  const same = partsOfGroup(g).filter((p) => codeOf(p, side) === h.part_code);
  const base = no?.replace(/-1$/, "");
  return same.find((p) => p.no === no) ?? same[0] ?? (no && base !== no ? partsOfGroup(g).find((p) => p.no === base) ?? null : null);
}

export const AXLE_PATH = "/diagrams/axle3d";
/** 이 도면(기종 + 그림 번호)이 3D로 있으면 그 자리로 가는 주소 */
export function axlePath(model: string | null | undefined, fig: string | null | undefined, code?: string | null): string | null {
  if ((model ?? "").trim().toUpperCase() !== AXLE_MODEL || !fig) return null;
  const side: Side = fig === "48" ? "R" : "L", g = AXLE_GROUPS.find((x) => x.fig[side] === fig);
  if (!g) return null;
  const part = code ? partsOfGroup(g.key).find((p) => codeOf(p, side) === code) : null;
  return `${AXLE_PATH}?side=${side}&g=${g.key}${part ? `&p=${part.key}` : ""}`;
}
