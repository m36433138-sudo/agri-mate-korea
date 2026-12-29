import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { AW465, AW473, AW573, AW6114, AW7114, YH470, YH5101, YH570, YH6115, YH6140, YH7115, YH7140 } from "./combine3d";
import { BOTH_6114, HEAD_6114, ONLY_6, ONLY_7, WHOLE_6114 } from "./combineAw";
import { WHOLE_465, WHOLE_473, WHOLE_573 } from "./combineOld";
import { NAMES_470, PAGES_470, WHOLE_470, WHOLE_5101, WHOLE_570 } from "./combineSmall";
import { AW465_ALL, AW473_ALL, AW573_ALL, AW6114_ALL, WHOLE_FIGS, YH470_ALL, YH5101_ALL, YH570_ALL, YH6115_ALL, YH6140_ALL, smallCounts } from "./combineWhole3d";
import { ALL_MACHINES, MACHINES, VP60, VP60DX, VP60SDX, VP80DX, YR60D, YR06, YR08, YR6D, YR6DAG, YR8D, YR8DA, YR8DAG, areaOf, closeUpOf, figIn, figName, figText, inMachineBook, isEngineSheet, leadOf, isInner, isLid, isOwn, isTwin, modelsOfBook, machinePath, placeChips, splitChips, placesOf, seeThrough, shareOf, specOf, titleIn, unitOf, wholeOf, unitOfFig, unitOfMesh, unitsOf, versionsOf, type Machine, nearOf, otherOf, pieceOfFig, pieceOfMesh, piecesOf, sheetModelsOf } from "./machine3d";
import { isMachineAt } from "./modelFiles";
import { YH1150 } from "./yh1150";
import { YH700M } from "./yh700m";
import { SRF6000 } from "./srf6000";
import { WLZ6100 } from "./wlz6100";
import { YT488, YT490, YT5113AR } from "./yt490";
import { YM359 } from "./ym359";
import { MENU_3D, MODELS_3D, closerPath, SHOWN_3D, detailsOf, model3dOf, modelPath, openPath, placePath, shown3dOf } from "./models3d";

/** 모형 파일의 조각 이름 (GLB 머리말만 읽는다) */
const meshes = (m: Machine) => {
  const b = gunzipSync(readFileSync(`.${m.file}`));
  const doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as { nodes: { name?: string; mesh?: number }[] };
  return doc.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name!);
};
const sorted = (a: Iterable<string>) => [...a].sort();

const run = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** 부품책에서 이 기계에 들어가야 하는 그림 번호: 콤바인 예취부는 예취부의 것만 (5조·4조의 27 · 31 · 42번은 탈곡깊이조절 구동이라 전체에만 있다) */
const FIGS: Record<string, number[]> = { YR8D: run(1, 246), YR8DA: run(1, 251), YR8DAG: run(1, 250), YR08: run(1, 295), YR6D: run(1, 229), YR6DA: run(1, 211), YR6DAG: run(1, 209), YR06: run(1, 278), VP60: run(1, 232).filter((n) => n !== 177), VP60DX: run(1, 201).filter((n) => n !== 181), VP60SDX: run(1, 196).filter((n) => n !== 177), YR60D: run(1, 197), VP80DX: run(1, 217).filter((n) => n !== 195), "YH6115 / YH7115": [...run(14, 126), 207, 208, 320, 328, 366, 367, 372, 373], "YH6140 / YH7140": [...run(15, 128), 209, 210, 310, 317, 356, 357], YH5101: [...run(15, 83).filter((n) => n !== 27), 164, 165, 267, 275, 353], "YH470 / YH570": [...run(14, 128).filter((n) => n !== 31 && n !== 42), 209, 210, 319, 327, 395, 396], "AW6114 / AW7114": [...run(13, 124), 204, 205, 314, 321, 355, 356, 357, 358, 365], "AW465 / AW573": [...run(16, 107), 189, 292, 302, 303, 306], AW473: [...run(14, 58), 139, 248, 249, 259, 260, 262] };
/** 예취부는 한 책에 6조와 7조가 같이 있다. 책의 수량 칸(A = 6조, B = 7조)에서 한쪽에만 수량이 있는 그림 */
const spread = (s: string) => s.split(" ").flatMap((x) => { const [a, b] = x.split("-").map(Number); return run(a, b ?? a); });
const ONLY = { six: spread("14 15 18-27 40-42 46 57 61 62 65 69 73 75 78 80 82 84 87 89 91 93 95 97 98 100 102 104 107 111 113 115 117 124 372"), seven: spread("16 17 28-37 43-45 47 52 58 63 64 66 70 74 76 77 79 81 83 85 86 90 92 94 96 99 101 103 105 106 108-110 112 114 116 118 125 366 367 373") };
const head = (m: Machine) => m.id === "yh6115";
/** 콤바인 전체는 여러 책을 다 쓴다: 본체 번호 그대로, 엔진 E · 커터 K · 어태치먼트 A */
const whole = (m: Machine) => m.id === "yh6115all", named = (p: string, n: number) => run(1, n).map((i) => `${p}${i}`);
const byNo = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
/** YH1150은 책의 일부만 등록되어 있다 (운영 도면 190장의 번호). 엔진 E, 스프레더 S */
const YH1150_FIGS = [...spread("9 12 18-130 152-168 198 203 208 224-244").map(String), ...named("E", 21), ...named("S", 13)];
/** 5조 · 4조와 앞선 계열 AW6114: YH5101은 184번만 등록되어 있지 않고, YH470 · YH570 책은 빠진 그림이 없다 */
const WHOLE_SMALL: Record<string, string[]> = { YH5101: [...named("", 353).filter((f) => f !== "184"), ...named("E", 21), ...named("K", 15)], "YH470 / YH570": [...named("", 396), ...named("E", 18), ...named("K", 15)], "AW6114 / AW7114": [...named("", 366), ...named("E", 19), ...named("K", 19)], "AW465 / AW573": [...named("", 356), ...named("E", 20), ...named("K", 17)], AW473: [...named("", 297), ...named("E", 20), ...named("K", 17)] };
/** 한 책에 두 기종이 있어서 둘을 합쳐야 책의 그림이 다 나오는 것 */
const paired = (m: Machine) => /^(YH470|AW465) /.test(m.model) || (head(m) && /^(YH6140|AW6114)/.test(m.model));
const small = (m: Machine) => /^(YH5101|YH470|AW4)/.test(m.model), old = (m: Machine) => m.model.startsWith("AW");
/** 작업기처럼 도면이 몇 장 안 되는 책: 큰 도면 한 장을 여러 묶음이 나눠 쓰고, 묶음마다 제 부품번호를 갖는다 */
const split = (m: Machine) => m.units.every((u) => u.parts);
/** 트랙터: YT490 책 350장, AR 책 364장, YT488 책 271장 가운데 도면이 등록된 것과 엔진 책 24장 */
const TRACTOR: Record<string, string[]> = { [YT490.model]: spread("1-112 114-144 146 148-150 152 157-160 162-262 264-350").map(String), [YT5113AR.model]: spread("1-241 243-364").map(String), YT488: spread("1-193 195-271").map(String) };
/** 신모델에 다는 묘매트살포기 책(19장): 6조와 8조가 같이 쓰는 그림 6장에 각자의 것 7장 */
const SPRAY: Record<string, string[]> = { YR08: [...spread("2-5 7 9 11 12 14-17 19").map((f) => `P${f}`), ...spread("1-15").map((f) => `Q${f}`)], YR06: [...spread("1 3-6 8 10 12 13 15-18").map((f) => `P${f}`), ...spread("1-15").map((f) => `Q${f}`)] };
const figsOf = (m: Machine): string[] => (fresh(m) ? [...FIGS[m.model].map(String), ...named("E", 14), ...SPRAY[m.model]].sort(byNo) : m.id === "yt490" ? [...TRACTOR[m.model], ...named("E", 24)].sort(byNo) : m === YM359 ? [...named("", 235), ...named("E", 19)].sort(byNo) : m === SRF6000 ? named("", 7) : m === WLZ6100 ? named("", 28) : whole(m) && (small(m) || old(m)) ? [...WHOLE_SMALL[m.model]].sort(byNo) : m === YH1150 ? [...YH1150_FIGS].sort(byNo) : m === YH700M ? [...named("", 224), ...named("E", 18)].sort(byNo) : m === YH6115_ALL ? [...named("", 373), ...named("E", 21), ...named("K", 15), ...named("A", 7)] : m === YH6140_ALL ? [...named("", 358), ...named("K", 15), ...named("T", 36)] : m === YH6115 ? FIGS[m.model].filter((f) => !ONLY.seven.includes(f)).map(String) : m === YH7115 ? FIGS[m.model].filter((f) => !ONLY.six.includes(f)).map(String) : FIGS[m.model].map(String)).sort(byNo);
/** 조각 이름의 바탕이 되는 책 */
const BASE: Record<string, Machine> = { yr8d: YR8D, yr6d: YR8D };
/** VP60 계열과 그 8조: VP60 · DX · SDX는 한 모형에 세 모델의 조각을 다 그려 두고, 그 책에 없는 것은 화면이 뺀다 */
const vp = (m: Machine) => m.id === "vp60" || m === VP80DX;
const ROTORS: Record<string, number> = { yr8d: 4, yr6d: 3, vp60: 3, vp80: 4, yh6115: 0, yh6115all: 0, yh1150: 0, yh700m: 0, yt490: 0, ym359: 0, srf6000: 0, wlz6100: 0 };

/** 트랙터 한 모형에는 세 책의 조각이 다 있다: 그 책에 도면이 하나도 없는 묶음은 화면에서 빠진다 */
const NOT_IN: Record<string, string[]> = { [YT490.label]: ["assist", "reverser"], [YT5113AR.label]: ["reverser"], YT488: ["assist", "crawler", "daxle", "dframe", "dstep", "ihmt"] };

/** 신모델: 겉모습이 달라 모형 파일이 따로다. 한 책에 일반형과 G형, 따로 다는 시비기가 같이 들어 있다 */
const fresh = (m: Machine) => m === YR08 || m === YR06;

describe.each(ALL_MACHINES.map((m) => [m.label, m] as const))("기계 부위표 %s", (_, m) => {
  it("모형의 조각과 묶음이 하나도 어긋나지 않는다", () => {
    const drawn = sorted(new Set(meshes(m).map(unitOfMesh)));
    expect(drawn).toEqual(sorted(new Set(ALL_MACHINES.filter((v) => v.file === m.file).flatMap((v) => v.units.map((u) => u.key)))));
    // 모형에 있는데 이 모델에는 없는 것은 자율주행 장치와 VP60의 와이어 레버뿐이다
    const auto = !!areaOf(m, "auto");
    expect(auto).toBe(m.model.endsWith("G") || fresh(m));
    expect(drawn.filter((k) => !unitOf(m, k))).toEqual(m.id === "yt490" ? NOT_IN[m.label] : [VP60DX, VP60SDX].includes(m) ? ["vlevers"] : auto || /^(yh|ym|srf|wlz)/.test(m.id) || vp(m) ? [] : ["antenna", "autobox"]);
    expect(meshes(m).filter((n) => /^rotor_102(-|$)/.test(n))).toHaveLength(ROTORS[m.id]);
  });
  it("도면마다 제 조각이 있다: 그림을 고르면 그 조각만 색으로 보인다", () => {
    const drawn = new Set(meshes(m).map((n) => n.replace(/-\d+$/, "")));
    for (const u of m.units) {
      const pieces = Object.entries(u.pieces ?? {});
      // 도면이 여러 벌인 묶음은 도면마다 모형이 나뉘어 있어야 한다. 한 벌뿐이면 묶음 전체가 그 조각이다
      if (vp(m) ? !drawn.has(u.key) : Object.keys(unitOf(BASE[m.id] ?? m, u.key)?.pieces ?? {}).length > 1) expect(pieces.filter(([p]) => !drawn.has(`${u.key}_${p}`)).map(([p]) => `${u.key}_${p}`)).toEqual([]);
      const own = pieces.flatMap(([, f]) => f);
      // AW473의 오거 연결케이스와 주유장치는 한 도면이 두 조각이다
      const one = m === AW473_ALL && ["augerjoint", "oiler"].includes(u.key);
      expect(new Set(own).size).toBe(own.length - (one ? 1 : 0));
      expect(own.filter((f) => !u.figs.includes(f))).toEqual([]);
      for (const [p, figs] of pieces) for (const f of figs) if (!one || p === pieces.find(([, x]) => x.includes(f))![0]) expect(pieceOfFig(u, f)).toBe(p);
      expect((u.inner ?? []).filter((p) => !(unitOf(BASE[m.id] ?? m, u.key)!.pieces ?? {})[p])).toEqual([]);
    }
    // 모형의 조각 이름은 모두 바탕 책(YR8D, YH6115)의 그림이거나 이 책에만 있는 그림이다. 엔진 책이 없는 YH6140은 엔진 부품을 엔진 한 묶음으로 둔다
    const books = m.id === "yt490" ? [YT490, YT5113AR, YT488] : m === VP80DX ? [m] : vp(m) ? [VP60, VP60DX, VP60SDX, YR60D] : m.file === YH570_ALL.file || m.file === YH470_ALL.file ? [YH5101_ALL, YH570_ALL, YH470_ALL, YH6115_ALL] : [YR8D, YH6115_ALL, m];
    expect([...drawn].filter((n) => pieceOfMesh(n) && !books.some((b) => unitOf(b, unitOfMesh(n))?.pieces?.[pieceOfMesh(n)!]) && !(m === YH6140_ALL && /^engine_E\d+$/.test(n)))).toEqual([]);
    expect(m.units.filter((u) => u.within && !unitOf(m, u.within))).toEqual([]);
  });
  it("붙어 있는 부품의 도면은 이 책의 다른 묶음 도면이다", () => {
    for (const [k, v] of Object.entries(m.near ?? {})) for (const n of [k, ...v.split(" ")]) expect(ALL_MACHINES.some((x) => unitOf(x, unitOfMesh(n))) ? "" : n).toBe("");
    for (const u of m.units) for (const p of [null, ...Object.keys(u.pieces ?? {})]) {
      const got = nearOf(m, u, p);
      expect(got.length).toBeLessThanOrEqual(8);
      expect(got.filter((x) => x.unit.key === u.key || !x.unit.figs.includes(x.fig))).toEqual([]);
      expect(new Set(got.map((x) => x.fig)).size).toBe(got.length);
    }
  });
  it("부품책의 그림은 모두 한 곳에만 있다", () => {
    // DA · DAG 책은 컨트롤러가 프레임 도면에 같이 있다: 그 도면은 프레임으로 간다
    const ctl = unitOf(m, "controller"), shared = !!ctl && ctl.figs.every((f) => unitOf(m, "frame")!.figs.includes(f));
    if (ctl) expect(shared).toBe(!!m.version && !vp(m));
    if (shared) expect(ctl!.figs.map((f) => unitOfFig(m, f)?.key)).toEqual(["frame"]);
    // 일자와 T자처럼 한 도면을 같이 쓰는 묶음은 부품번호로 가린다: 겹친 그림은 한 번만 센다
    const twins = m.units.filter((u) => u.parts), codes = twins.flatMap((u) => u.parts!);
    // 도면을 나눠 쓰는 책에서는 같은 볼트 번호가 여러 묶음에 쓰인다. 묶음의 맨 앞 부품번호만은 그 묶음을 가리킨다
    if (split(m)) for (const u of twins) { expect(new Set(u.parts).size).toBe(u.parts!.length); for (const f of u.figs) expect(shareOf(m, u, f)).toBe(m.units.some((v) => v !== u && v.figs.includes(f)) ? u.parts : null); }
    else expect(new Set(codes).size).toBe(codes.length);
    if (!split(m)) for (const u of twins) for (const c of u.parts!) for (const f of u.figs) expect(unitOfFig(m, f, [c])?.key).toBe(u.key);
    const once = twins.filter((u) => twins.some((v) => v !== u && m.units.indexOf(v) > m.units.indexOf(u) && u.figs.every((f) => v.figs.includes(f))));
    const all = [...m.units.filter((u) => (!shared || u !== ctl) && (split(m) || !once.includes(u))).flatMap((u) => u.figs), ...m.others.flatMap((o) => o.figs)].sort(byNo);
    const figs = split(m) ? [...new Set(all)] : all;
    // 한 책에 두 기종이 있는 것은 아래 「6조와 7조」, 「5조와 4조」 시험에서 둘을 합쳐 본다
    if (paired(m)) expect(figs.filter((f) => !figsOf(m).includes(f))).toEqual([]);
    else expect(figs).toEqual(figsOf(m));
    // 사양별 도면은 이 책의 도면이고, 한 도면은 한 사양에만 있다
    const special = (m.specs ?? []).flatMap((s) => s.figs);
    expect(!!m.specs).toBe(fresh(m) || whole(m) || small(m) || m === VP60 || m === YH1150 || m === SRF6000 || m === WLZ6100 || m === YT490 || m === YT5113AR);
    expect(new Set(special).size).toBe(special.length);
    expect(special.filter((f) => !figsOf(m).includes(f))).toEqual([]);
  });
  it("묶음마다 부위가 있고, 부위의 이름표는 그 부위의 묶음을 가리킨다", () => {
    expect(new Set(m.units.map((u) => u.key)).size).toBe(m.units.length);
    expect(m.units.filter((u) => !areaOf(m, u.area))).toEqual([]);
    for (const a of m.areas) expect(unitOf(m, a.tag)?.area).toBe(a.key);
    expect(m.areas.filter((a) => !unitsOf(m, a.key).length)).toEqual([]);
    expect([...m.around, ...m.areas.flatMap((a) => a.around ?? []), ...Object.keys(detailsOf(m))].filter((k) => !unitOf(m, k))).toEqual([]);
  });
  it("자세한 모형의 도면은 그 모형으로 가는 묶음에 있다 (바퀴는 앞바퀴, 구동축 양 끝은 미션·뒤차축·P.T.O. 케이스 묶음)", () => {
    const details = detailsOf(m), more: Record<string, string[]> = { [details.front?.id]: ["fwheel"], [details.rshaft?.id]: ["mission", "rear", "pto"] };
    const own = MODELS_3D.filter((x) => x.model === m.model);
    expect(sorted(new Set(Object.values(details).map((x) => x.id)))).toEqual(sorted(own.map((x) => x.id)));
    for (const x of own) {
      const keys = [...Object.keys(details).filter((k) => details[k] === x), ...(more[x.id] ?? [])];
      for (const f of x.groups.flatMap((g) => Object.values(g.fig)).filter(Boolean)) expect(keys).toContain(unitOfFig(m, f)?.key);
    }
  });
});

describe("이앙기 전체 보기", () => {
  it("횡이송 나사와 종이송축은 센터케이스 옆 한 묶음이고 식부부에 있다", () => {
    for (const m of ALL_MACHINES.filter((x) => x.areas.some((a) => a.key === "leveler"))) {
      const u = unitOf(m, "lateral");
      expect(u?.area, m.model).toBe("planting");
      expect(Object.keys(u?.pieces ?? {}).sort(), m.model).toEqual(["108", "109", "110"]);
    }
  });

  it("같은 것이 여럿이면 하나로 본다", () => expect(unitOfMesh("rotor-3")).toBe("rotor"));
  it("「3D로 찾기」에는 기종마다 기계 한 대가 먼저 나온다. ⋯ 메뉴에서는 자세한 모형을 한 벌만 보인다", () => {
    expect(SHOWN_3D.map((m) => m.id)).toEqual(["yr8d", "axle", "planting", "shafts", "yr6d", "axle6", "planting6", "shafts6", "vp60", "vp80", "yh6115all", "yh6115", "yh1150", "yh700m", "yt490", "ym359", "srf6000", "wlz6100"]);
    expect(MENU_3D.map((m) => m.id)).toEqual(["yr8d", "yr6d", "vp60", "vp80", "yh6115all", "yh6115", "yh1150", "yh700m", "yt490", "ym359", "srf6000", "wlz6100", "axle", "planting", "shafts"]);
    // 미리 받는 그리는 코드도 화면과 같은 것이어야 한다
    expect(MACHINES.filter((m) => !isMachineAt(`${m.path}?m=x`)).map((m) => m.id)).toEqual([]);
    expect(MODELS_3D.filter((m) => isMachineAt(m.path)).map((m) => m.id)).toEqual([]);
  });
  it("같은 모형을 쓰는 모델은 나온 순서대로 고르고, 앞의 것이 바탕 모델이다", () => {
    expect(MACHINES.map((m) => versionsOf(m, ALL_MACHINES).map((v) => v.model))).toEqual([["YR8D", "YR8DA", "YR8DAG", "YR08"], ["YR6D", "YR6DA", "YR6DAG", "YR06"], ["VP60", "VP60DX", "VP60SDX", "YR60D"], ["VP80DX"], ["YH6115 / YH7115", "YH6140 / YH7140", "YH5101", "YH470 / YH570", "YH470 / YH570", "AW6114 / AW7114", "AW465 / AW573", "AW465 / AW573", "AW473"], ["YH6115 / YH7115", "YH6115 / YH7115", "YH6140 / YH7140", "YH6140 / YH7140", "YH5101", "YH470 / YH570", "YH470 / YH570", "AW6114 / AW7114", "AW6114 / AW7114", "AW465 / AW573", "AW465 / AW573", "AW473"], ["YH1150"], ["YH700M"], ["YT490 / YT5101 / YT5113", "YT490AR / YT5101AR / YT5113AR", "YT488"], ["YM359"], ["SRF5000 / SRF6000 / SRF7000"], ["WLZ5700NX / WLZ6100NX / WLZ6500NW"]]);
    // 주소의 ?m= 값은 서로 달라야 한다
    for (const m of MACHINES) { const at = versionsOf(m, ALL_MACHINES).map((v) => v.m ?? v.model); expect(new Set(at).size).toBe(at.length); }
    for (const x of MODELS_3D.filter((m) => !m.version)) expect(versionsOf(x, MODELS_3D).map((v) => v.model)).toEqual([x.model, `${x.model}A`, `${x.model}AG`, x.model.replace(/(\d)D$/, "0$1")]);
  });
  it("목록에서 고른 모델의 책으로 연다. 그 모델 것이 없으면 바탕 모델이다", () => {
    expect(SHOWN_3D.slice(0, 2).map((m) => openPath(m, "YR8DAG"))).toEqual(["/diagrams/yr8d3d?m=YR8DAG", "/diagrams/axle3d?m=YR8DAG"]);
    expect(openPath(SHOWN_3D[0])).toBe("/diagrams/yr8d3d");
    expect(openPath(SHOWN_3D[0], "YR60D")).toBe("/diagrams/yr8d3d");
    expect(model3dOf("axle", "YR8DA").model).toBe("YR8DA");
    expect(model3dOf("axle6", "YR06").model).toBe("YR06");
    expect(model3dOf("axle", "없는 모델").model).toBe("YR8D");
  });
  it("부품 도면에서 고른 묶음에 그 묶음의 모델로 볼 수 있는 3D가 나온다", () => {
    const paths = (...models: string[]) => shown3dOf(models).map((x) => openPath(x));
    expect(paths("YR8D", "YR8DA", "YR8DAG")).toEqual(["/diagrams/yr8d3d", "/diagrams/axle3d", "/diagrams/planting3d", "/diagrams/shafts3d"]);
    expect(paths("YR08")).toEqual(["/diagrams/yr8d3d?m=YR08", "/diagrams/axle3d?m=YR08", "/diagrams/planting3d?m=YR08", "/diagrams/shafts3d?m=YR08"]);
    expect(paths("YR06")[0]).toBe("/diagrams/yr6d3d?m=YR06");
    expect(paths("YH6140 / YH7140", "YH6140/7140").map((x) => x.split("?")[0])).toEqual(["/diagrams/yh6115-3d", "/diagrams/yh6115-head3d"]);
    expect(paths("YH1150")).toEqual(["/diagrams/yh1150-3d"]);
    expect(paths("YH700M")).toEqual(["/diagrams/yh700m-3d"]);
    expect(paths("YT490 / YT5101 / YT5113")).toEqual(["/diagrams/yt490-3d"]);
    expect(paths("YT488")).toEqual(["/diagrams/yt490-3d?m=YT488"]);
    expect(paths("YM359")).toEqual(["/diagrams/ym359-3d"]);
    expect(paths("SRF5000 / SRF6000 / SRF7000")).toEqual(["/diagrams/srf6000-3d"]);
    expect(paths("WLZ5700NX / WLZ6100NX / WLZ6500NW")).toEqual(["/diagrams/wlz6100-3d"]);
    expect(paths("YH5101")).toEqual(["/diagrams/yh6115-3d?m=YH5101", "/diagrams/yh6115-head3d?m=YH5101"]);
    expect(paths("YH470 / YH570")).toEqual(["/diagrams/yh6115-3d?m=YH570", "/diagrams/yh6115-head3d?m=YH570"]);
    expect(paths("AW6114 / AW7114")).toEqual(["/diagrams/yh6115-3d?m=AW6114", "/diagrams/yh6115-head3d?m=AW6114"]);
    expect(paths("AW465 / AW573")).toEqual(["/diagrams/yh6115-3d?m=AW573", "/diagrams/yh6115-head3d?m=AW573"]);
    expect(paths("AW473")).toEqual(["/diagrams/yh6115-3d?m=AW473", "/diagrams/yh6115-head3d?m=AW473"]);
    expect(paths("VP60", "VP60DX", "VP60SDX")).toEqual(["/diagrams/vp60-3d"]);
    expect(paths("VP60SDX")).toEqual(["/diagrams/vp60-3d?m=VP60SDX"]);
    expect(paths("YR60D")).toEqual(["/diagrams/vp60-3d?m=YR60D"]);
    expect(paths("VP80DX")).toEqual(["/diagrams/vp80-3d"]);
    expect(shown3dOf(["AW695"])).toEqual([]);
  });
  it("신모델 도면의 「3D로 보기」는 신모델로 연다", () => {
    const at = (title: string, code?: string) => placePath({ title: `${title} (YR08)`, model_name: "YR08", catalog_edition: "0CNP7-M04580KO · Nov., 2026" }, code);
    expect(at("Fig.119. 아암")).toBe("/diagrams/yr8d3d?m=YR08&a=body&u=display&f=119");
    expect(at("Fig.138. 식부암조합 좌 (", "1C7890-66160")).toBe("/diagrams/planting3d?m=YR08&side=L&g=111a&p=111-33");
    expect(at("Fig.244. 명판")).toBeNull();
  });
  it("신모델은 G형 도면과 따로 다는 시비기 도면을 알려 준다", () => {
    const name = (fig: string) => specOf(YR08, fig)?.name ?? null;
    expect(["80", "81", "214", "246", "288", "138"].map(name)).toEqual(["일반형", "G형", null, "FT08", "RYN-8D", null]);
    expect(unitOfFig(YR08, "118")?.key).toBe("display");
    expect(specOf(YR8D, "80")).toBeNull();
    expect([specOf(YH6115_ALL, "29")?.name, specOf(YH6115_ALL, "19"), specOf(YH6140_ALL, "61")?.name, specOf(YH7115, "29")]).toEqual(["7조", null, "7조", null]);
  });
  it("가려진 것을 고르면 나머지를 흐리게 한다. 덮개를 벗겨 보고 있을 때는 그대로 둔다", () => {
    expect(seeThrough(YR8D, false, "mission")).toBe(true);
    expect(seeThrough(YR8D, true, "mission")).toBe(false);
    expect(seeThrough(YR8D, false, "fwheel")).toBe(false);
    expect(seeThrough(YR8D, false, null)).toBe(false);
  });
});

describe("도면 → 3D 자리", () => {
  const d = (no: number, edition: string | null = "0CNP6-M04321KO · Aug., 2026", model = "YR8D") => ({ title: `Fig.${no}. 이름 (${model})`, model_name: model, catalog_edition: edition });
  const d6 = (no: number, edition: string | null = "0CNP6-M04331KO · Aug., 2026") => d(no, edition, "YR6D");
  it("자세한 모형이 있으면 그 부품으로, 없으면 기계 전체의 그 부위로 간다", () => {
    expect(placePath(d(50), "1E8450-59060")).toBe("/diagrams/axle3d?side=L&g=50&p=50-8");
    expect(placePath(d(8), "1C7100-04351")).toBe("/diagrams/yr8d3d?a=lift&u=liftcyl&f=8&p=1C7100-04351");
    expect(placePath(d(20))).toBe("/diagrams/yr8d3d?a=engine&u=belt&f=20");
    expect(placePath(d(214))).toBe("/diagrams/yr8d3d?a=planting&u=rotor&f=214");
  });
  it("YR6D 도면은 YR6D 이앙기로 간다: 같은 그림 번호라도 책이 다르면 다른 곳이다", () => {
    expect(placePath(d6(49), "1E8450-59060")).toBe("/diagrams/yr6d-axle3d?side=L&g=50&p=50-8");
    expect(placePath(d6(50))).toBe("/diagrams/yr6d-axle3d?side=L&g=51");
    expect(placePath(d6(72))).toBe("/diagrams/yr6d3d?a=body&u=panel&f=72");
    expect(placePath(d(72))).toBe("/diagrams/yr8d3d?a=body&u=bonnet&f=72");
    expect(placePath(d6(76))).toBe("/diagrams/yr6d3d?a=deck&u=sidestep&f=76");
  });
  it("DA · DAG 도면은 같은 모형을 그 책으로 연다: 그림 번호가 달라도 같은 자리다", () => {
    const g = (no: number) => d(no, "0CNP7-M02480KO · Nov., 2026", "YR8DAG");
    expect(placePath(g(53), "1E8450-59060")).toBe("/diagrams/axle3d?m=YR8DAG&side=L&g=50&p=50-8");
    expect(placePath(g(121), "1C723C-66771")).toBe("/diagrams/planting3d?m=YR8DAG&side=L&g=111a&p=111-42");
    expect(placePath(g(22))).toBe("/diagrams/yr8d3d?m=YR8DAG&a=auto&u=antenna&f=22");
    expect(placePath(g(71))).toBe("/diagrams/yr8d3d?m=YR8DAG&a=frame&u=frame&f=71");
    expect(placePath(d(101, "0CNP7-M02470KO · Nov., 2026", "YR6DAG"))).toBe("/diagrams/yr6d3d?m=YR6DAG&a=auto&u=autobox&f=101");
    // 직진(D) 사양 안테나는 YR8DA 모형에 없다
    expect(placePath(d(21, "0CNP7-M00500KO · Nov., 2026", "YR8DA"))).toBeNull();
    expect([YR8D, YR8DA, YR8DAG, YR6DAG].map((m) => unitOf(m, "liftcyl")!.figs)).toEqual([["8", "9"], ["8", "9"], ["8", "9"], ["8", "9"]]);
    // 책 번호가 없는 옛 엔진 책은 YR8D와 YR6D에만 있다
    expect(placePath(d(4, null, "YR8DAG"))).toBe("/diagrams/yr8d3d?m=YR8DAG&a=engine&u=engine");
  });
  it("명판·키트처럼 자리가 없는 도면과 다른 책의 도면은 보내지 않는다", () => {
    expect(placePath(d(173))).toBeNull();
    expect(placePath(d6(165))).toBeNull();
    expect(placePath(d6(8, "0CNP6-M04321KO"))).toBeNull();
    expect(placePath(d(8, "0CNP7-M04590", "YR60D"))).toBeNull();
    expect(machinePath(YR8D, null)).toBeNull();
  });
  it("그림 번호가 겹치는 옛 엔진 책은 소음기(4번)가 아니라 엔진으로 간다", () => {
    expect(inMachineBook(YR8D, d(4, null))).toBe(false);
    expect(placePath({ title: "Fig 4 . (YR8D)", model_name: "YR8D", catalog_edition: null })).toBe("/diagrams/yr8d3d?a=engine&u=engine");
    expect(placePath({ title: "Fig 4 . (YR6D)", model_name: "YR6D", catalog_edition: null })).toBe("/diagrams/yr6d3d?a=engine&u=engine");
  });
  it("콤바인 일자와 T자는 같은 도면이라 부품번호로 가린다: 섞여 있거나 다른 부품이면 앞의 것", () => {
    const at = (codes: string[]) => placesOf(YH6115, [{ fig: "19", codes, n: codes.length }])[0].unit?.name;
    expect(at(["1E6A80-11201"])).toBe("일자");
    expect(at(["1E6C70-11210", "1E6C70-11211"])).toBe("T자");
    expect(at(["1E6A80-11201", "1E6C70-11210"])).toBe(unitOfFig(YH6115, "19")?.name);
    expect(at(["1E6A80-11250"])).toBe(unitOfFig(YH6115, "19")?.name);
    expect(placesOf(YH6115, [{ fig: "19", codes: ["1E6C70-11210"], n: 1 }, { fig: "19", codes: ["1E6C70-11211"], n: 1 }])[0].unit?.name).toBe("T자");
    const d = { title: "YH6115·YH7115 본체 Fig.19 6 조구동케이스 (2)", model_name: "YH6115 / YH7115", catalog_edition: null };
    expect(placePath(d, "1E6A80-11201")).toContain("u=icase");
    expect(placePath(d, "1E6C70-11210")).toContain("u=tcase");
  });
  it("콤바인은 예취부 도면이면 예취부 3D로, 나머지는 전체로 간다: 한 기종명에 책이 여러 권이라 제목의 책 이름으로 가린다", () => {
    const c = (t: string) => ({ title: `YH6115·YH7115 ${t}`, model_name: "YH6115 / YH7115", catalog_edition: null });
    expect(placePath(c("본체 Fig.57 수확프레임"), "1E6C70-16500")).toBe("/diagrams/yh6115-head3d?a=frame&u=frame&f=57&p=1E6C70-16500");
    expect(placePath(c("본체 Fig.58 수확프레임"))).toBe("/diagrams/yh6115-head3d?m=YH7115&a=frame&u=frame&f=58");
    expect(placePath(c("본체 Fig.162 탈곡통"), "1E8230-39001")).toBe("/diagrams/yh6115-3d?a=thresh&u=drum&f=162&p=1E8230-39001");
    // 번호가 같은 다른 책의 도면은 제 책 자리로
    expect(["엔진", "커터", "어태치먼트", "본체"].map((b) => placePath(c(`${b} Fig.5 이름`)))).toEqual(["a=engine&u=engparts&f=E5", "a=straw&u=cutter&f=K5", "a=straw&u=binder&f=A5", "a=engine&u=fuel&f=5"].map((q) => `/diagrams/yh6115-3d?${q}`));
    expect(placePath(c("본체 Fig.363 명판안전 ( )(1)"))).toBeNull();
  });
  it("YH6140은 같은 자리를 제 부품책의 번호로 연다. 제목에 책 이름이 없고, 끌어모음 구동케이스는 따로 없다", () => {
    const c = (fig: string) => ({ title: `YH6140 / YH7140 Fig.${fig}. 이름`, model_name: "YH6140 / YH7140", catalog_edition: null });
    const at = (query: string) => `/diagrams/yh6115-head3d?m=${encodeURIComponent("YH6140 / YH7140").replace(/%20/g, "+")}&${query}`;
    expect(placePath(c("20"), "1E6E10-11210")).toBe(at("a=drive&u=tcase&f=20&p=1E6E10-11210"));
    // 7조에만 쓰는 도면은 7조 모형으로
    expect(placePath(c("30"), "1E6A80-11201")).toBe("/diagrams/yh6115-head3d?m=YH7140&a=drive&u=icase&f=30&p=1E6A80-11201");
    const all = (query: string) => at(query).replace("-head3d", "-3d");
    expect([placePath(c("1")), placePath(c("164"))]).toEqual([all("a=engine&u=engine&f=1"), all("a=thresh&u=drum&f=164")]);
    // 커터 책은 기종명이 다르게 등록되어 있고 제목에 이름이 없다
    const k = (title: string) => ({ title: `${title} (YH6140/7140)`, model_name: "YH6140/7140", catalog_edition: null });
    expect(placePath(k("Fig.5. 커터"))).toBe(all("a=straw&u=cutter&f=K5"));
    expect([titleIn(YH6140_ALL, k("Fig.5. 커터")), titleIn(YH6140_ALL, k("Fig.3. ("))]).toEqual(["변속축", "저속축"]);
    expect(figIn(YH6140_ALL, k("0CNP7-M01460_ko p.19"))).toBeNull();
    // 같은 묶음, 같은 부위: 끌어모음 구동케이스만 빠진다
    expect(YH6115.units.map((x) => x.key).filter((k) => !unitOf(YH6140, k))).toEqual(["rakecase"]);
    expect(YH6140.file).not.toBe(YH6115.file);
    // 두 책의 T자는 부품번호가 다르다
    expect(unitOf(YH6140, "tcase")!.parts![0]).not.toBe(unitOf(YH6115, "tcase")!.parts![0]);
  });
  it("예취부 6조와 7조: 두 기계를 합치면 책의 예취부 그림이 다 있고, 한쪽에만 있는 그림은 그쪽 모형으로 연다", () => {
    for (const [six, seven, both] of [[YH6115, YH7115, "38 39 48-51 53-56 59 60 67 68 71 72 88 119-123 126 207 208 320 328"], [YH6140, YH7140, null]] as const) {
      const all = (m: Machine) => [...m.units.flatMap((u) => u.figs), ...m.others.flatMap((o) => o.figs)], a = new Set(all(six)), b = new Set(all(seven));
      expect(sorted(new Set([...a, ...b]))).toEqual(sorted(FIGS[six.model].map(String)));
      if (both) expect(sorted([...a].filter((f) => b.has(f)))).toEqual(sorted(spread(both).map(String)));
      for (const [m, o] of [[six, seven], [seven, six]]) for (const f of all(o).filter((x) => unitOfFig(o, x) && !unitOfFig(m, x))) {
        expect(otherOf(m, f)).toBe(o);
        expect(machinePath(m, f)).toBe(machinePath(o, f));
        expect(machinePath(m, f)).toContain(o.m ? `m=${o.m}&` : o.version ? "m=YH6140+" : "head3d?a=");
      }
      // 레이크인케이스는 6조만, 일자는 같은 부품, T자는 다른 부품이다
      expect(six.units.map((x) => x.key).filter((k) => !unitOf(seven, k))).toEqual(six === YH6115 ? ["rakecase"] : []);
      expect(unitOf(seven, "icase")!.parts).toEqual(unitOf(six, "icase")!.parts);
      expect(unitOf(seven, "tcase")!.parts!.some((p) => unitOf(six, "tcase")!.parts!.includes(p))).toBe(false);
    }
    // 두 기종의 7조는 T자까지 같은 부품이라 모형 파일이 하나다
    expect([YH7140.file, unitOf(YH7140, "tcase")!.parts]).toEqual([YH7115.file, unitOf(YH7115, "tcase")!.parts]);
    expect(otherOf(YH6115, "57")).toBeNull();
    expect(otherOf(YH6115, "162")).toBeNull();
  });
  it("YR6D에서 번호가 다른 부품은 YR6D 번호로 찾는다", () => {
    expect(modelPath("YR6D", "53", "1C7130-23150-2")).toBe("/diagrams/yr6d-shafts3d?side=L&g=54&p=54-1");
    expect(modelPath("YR6D", "66", "1C7230-27500")).toBe("/diagrams/yr6d-shafts3d?side=R&g=67&p=67-2");
    expect(modelPath("YR6D", "66", "1C7240-27500")).toBe("/diagrams/yr6d-shafts3d?side=R&g=67");
  });
});

describe("VP60 계열: 책 번호가 없고 제목의 번호가 틀린 책", () => {
  /** 그 책을 올린 동안의 어느 시각 + 쪽 */
  const page = (m: Machine, no: number, title = `Fig 192 의 기체명판 (${m.model})`) => ({ title, model_name: m.model, catalog_edition: null, image_path: `pdf-import/${(m.book as { sheets: { from: number } }).sheets.from + no}-${no}-ab.webp` });
  it("그림 번호를 제목이 아니라 PDF의 쪽으로 안다: 두 쪽으로 나뉜 그림도 같은 번호다", () => {
    expect(figIn(VP60SDX, page(VP60SDX, 8, "Fig.1. 유압 (VP60SDX)"))).toBe("1");
    expect(figIn(VP60SDX, page(VP60SDX, 211))).toBe("196");
    expect([figIn(VP60DX, page(VP60DX, 8)), figIn(VP60DX, page(VP60DX, 216))]).toEqual(["1", "200"]);
    expect([figIn(VP60, page(VP60, 9)), figIn(VP60, page(VP60, 10)), figIn(VP60, page(VP60, 256))]).toEqual(["1", "197", "228"]);
    // 모든 쪽을 합치면 그 책의 그림이 빠짐없이 나온다
    for (const m of [VP60, VP60DX, VP60SDX, YR60D, VP80DX]) expect(sorted(new Set(run(1, 300).map((n) => figIn(m, page(m, n))).filter(Boolean) as string[]))).toEqual(sorted(figsOf(m)));
  });
  it("차례·색인 쪽과 다른 때 올린 것은 제목을 믿지 않는다", () => {
    expect(figIn(VP60SDX, page(VP60SDX, 7))).toBeNull();
    expect(figIn(VP60SDX, page(VP60SDX, 212, "VP60SDX p.212 (VP60SDX)"))).toBeNull();
    expect(placePath(page(VP60SDX, 212, "Fig 192 은 (VP60SDX)"))).toBeNull();
    expect(figIn(VP60SDX, { ...page(VP60SDX, 8), image_path: "photos/x.jpg" })).toBeNull();
    expect(figIn(VP60DX, page(VP60SDX, 8))).toBeNull();
  });
  it("화면에는 책에서 읽은 이름을 적는다", () => {
    for (const m of [VP60, VP60DX, VP60SDX, YR60D, VP80DX]) expect(figsOf(m).filter((f) => !m.names?.[f])).toEqual([]);
    expect(titleIn(VP60SDX, page(VP60SDX, 178))).toBe(VP60SDX.names![figIn(VP60SDX, page(VP60SDX, 178))!]);
  });
  it("도면 → 3D: 시비기 도면은 맞는 자리로, 엔진 책은 엔진으로 간다", () => {
    const at = run(8, 211).find((n) => figIn(VP60SDX, page(VP60SDX, n)) === "167")!;
    expect(placePath(page(VP60SDX, at))).toBe("/diagrams/vp60-3d?m=VP60SDX&a=fert&u=fdrive&f=167");
    const engine = { title: "Fig 4 . (VP60SDX)", model_name: "VP60SDX", catalog_edition: null, image_path: "pdf-import/1794723710000-4-ab.webp" };
    expect(figIn(VP60SDX, engine)).toBeNull();
    expect([VP60, VP60DX, VP60SDX, YR8D].map((m) => isEngineSheet(m, engine))).toEqual([false, true, true, false]);
    expect(placePath(engine)).toBe("/diagrams/vp60-3d?m=VP60SDX&a=engine&u=engine");
    expect(modelsOfBook(VP60DX)).toEqual(["VP60DX", "VP60SDX"]);
    // 같은 엔진 책이 VP80DX로도 등록되어 있다: 서로 섞이지 않는다
    const engine8 = { ...engine, title: "Fig 13 . (VP80DX)", model_name: "VP80DX", image_path: "pdf-import/1794723731500-5-ab.webp" };
    expect([VP60SDX, VP80DX, YR60D].map((m) => [isEngineSheet(m, engine), isEngineSheet(m, engine8)])).toEqual([[true, false], [false, true], [false, false]]);
    expect(placePath(engine8)).toBe("/diagrams/vp80-3d?a=engine&u=engine");
    expect(modelsOfBook(VP80DX)).toEqual(["VP80DX"]);
  });
  it("YR60D는 이름은 YR이지만 속이 VP60이고, VP80DX는 8조다: 책의 쪽으로 자리를 찾는다", () => {
    const nth = (m: Machine, fig: string) => page(m, run(8, 260).find((n) => figIn(m, page(m, n)) === fig)!);
    expect(placePath(nth(YR60D, "70"))).toBe("/diagrams/vp60-3d?m=YR60D&a=body&u=bonnet&f=70");
    expect(placePath(nth(YR60D, "94"))).toBe("/diagrams/vp60-3d?m=YR60D&a=body&u=vlevers&f=94");
    expect([titleIn(YR60D, nth(YR60D, "114")), titleIn(VP80DX, nth(VP80DX, "80"))]).toEqual([YR60D.names!["114"], "보조파이프(F사양제외)"]);
    expect(placePath(nth(VP80DX, "128"))).toBe("/diagrams/vp80-3d?a=table&u=table&f=128");
    expect(placePath(nth(VP80DX, "170"))).toBeNull();
  });
  it("VP60은 시비기와 본체의 일련번호마다 도면이 다르다", () => {
    expect(["224", "56", "229", "192"].map((f) => specOf(VP60, f)?.name)).toEqual(["FH00511~", "~H00784", "H00785~", undefined]);
  });
  it("밸브와 유니트클러치는 모델마다 다르다", () => {
    expect(unitOf(VP60, "valve")!.figs).toContain("9");
    expect(unitOf(VP60, "clutch")!.pieces).toHaveProperty("v143");
    expect(unitOf(VP60SDX, "clutch")!.pieces).toHaveProperty("163");
    expect([VP60, VP60DX, VP60SDX].map((m) => !!unitOf(m, "vlevers"))).toEqual([true, false, false]);
  });
});

describe("콤바인 전체 보기", () => {
  it("두 책의 조각을 같은 차례로 적는다", () => {
    const n = (s: string) => s.trim().split(/\s+/).length;
    // 엔진은 빌려 보는 트랙터 책이 더 잘게 나뉘어 있다
    expect(Object.entries(WHOLE_FIGS).filter(([, [a, b]]) => n(a) !== n(b)).map(([k, [a, b]]) => [k, n(b) - n(a), /(^| )T\d/.test(b)])).toEqual([["engine", 8, true], ["engparts", 10, true]]);
  });
  it("YH6140의 엔진은 트랙터 YT6135의 엔진 책을 빌려 본다: 트랙터 도면에서 콤바인으로 이어지지는 않는다", () => {
    const t = (title: string) => ({ title: `YT6135 / YT6145 ${title}`, model_name: "YT6135 / YT6145", catalog_edition: null }), egr = t("엔진 Fig.18. EGR 밸브");
    expect([egr, t("엔진 Fig.20. ATD 유닛 (2)"), t("Fig.18. 전장품"), t("앞모습")].map((d) => figIn(YH6140_ALL, d))).toEqual(["T18", "T20", null, null]);
    expect([titleIn(YH6140_ALL, egr), figName("T18"), figText("T18")]).toEqual(["EGR 밸브", "트랙터 엔진 Fig.18", "엔진 18"]);
    expect([unitOfFig(YH6140_ALL, "T18"), unitOfFig(YH6140_ALL, "T9"), unitOfFig(YH6140_ALL, "T20")].map((u) => u?.key)).toEqual(["engparts", "engine", "exhaust"]);
    expect([specOf(YH6140_ALL, "T18")?.name, specOf(YH6140_ALL, "1")]).toEqual(["트랙터", null]);
    // 같은 부분은 YH6115의 조각 이름을 써서 정비 자료의 자리가 맞고, YH6115에 없는 것은 제 이름을 쓴다
    expect([pieceOfFig(unitOf(YH6140_ALL, "engine"), "T3"), pieceOfFig(unitOf(YH6140_ALL, "engine"), "T10")]).toEqual(["E3", "bT10"]);
    expect([placePath(egr), modelsOfBook(YH6140_ALL).includes(egr.model_name), sheetModelsOf(YH6140_ALL).includes(egr.model_name), sheetModelsOf(YH6115_ALL)]).toEqual([null, false, true, ["YH6115 / YH7115"]]);
  });
  it("예취부는 예취부 3D로 이어지고, 예취부 3D에서는 전체로 돌아온다", () => {
    expect([closeUpOf(YH6115_ALL, "head"), closeUpOf(YH6140_ALL, "head"), closeUpOf(YH6115_ALL, "engine"), closeUpOf(YR8D, "front"), wholeOf(YH6140), wholeOf(YH6140_ALL)]).toEqual([YH6115, YH6140, null, null, YH6140_ALL, null]);
    expect(closerPath(YH6115_ALL, unitOf(YH6115_ALL, "hframe")!, "57", null)).toBe("/diagrams/yh6115-head3d?a=frame&u=frame&f=57");
    expect(closerPath(YH6115_ALL, unitOf(YH6115_ALL, "hframe")!, "58", null)).toBe("/diagrams/yh6115-head3d?m=YH7115&a=frame&u=frame&f=58");
    expect(wholeOf(YH7115)).toBe(YH6115_ALL);
    expect(closerPath(YH6115_ALL, unitOf(YH6115_ALL, "drum")!, "162", null)).toBeNull();
    // 예취부 3D의 도면은 모두 전체의 예취부에도 있다
    for (const [a, b] of [[YH6115, YH6115_ALL], [YH7115, YH6115_ALL], [YH6140, YH6140_ALL], [YH7140, YH6140_ALL]]) expect(a.units.flatMap((u) => u.figs).filter((f) => unitOfFig(b, f)?.area !== "head")).toEqual([]);
  });
  it("화면에는 책 이름을 풀어 적는다", () => {
    expect([figText("E8"), figName("K5"), figName("162"), figText("162")]).toEqual(["엔진 8", "커터 Fig.5", "Fig.162", "162"]);
    const t = (title: string) => titleIn(YH6115_ALL, { title: `YH6115·YH7115 ${title}`, model_name: "YH6115 / YH7115" });
    expect([t("엔진 Fig.8 터빈"), t("본체 Fig.130 하부본체"), t("본체 Fig.19 6 조구동케이스 (2)")]).toEqual(["터빈", "하부본체", "6조 구동케이스 (2)"]);
  });
});

describe("5조 · 4조 콤바인 YH5101 · YH570 · YH470", () => {
  const all = (m: Machine) => [...m.units.flatMap((u) => u.figs), ...m.others.flatMap((o) => o.figs)];
  const d = (title: string, model = "YH470 / YH570", image_path = "") => ({ title: `${model} ${title}`, model_name: model, catalog_edition: null, image_path });
  it("전체의 조각은 6조와 같은 차례로 적는다", () => {
    for (const c of [WHOLE_5101, WHOLE_570, WHOLE_470]) expect(smallCounts(c).filter(([, a, b]) => a !== b)).toEqual([]);
  });
  it("YH570과 YH470을 합치면 책의 그림이 다 있고, 한쪽에만 있는 그림은 그쪽 모형으로 연다", () => {
    for (const [five, four] of [[YH570, YH470], [YH570_ALL, YH470_ALL]]) {
      expect(sorted(new Set([...all(five), ...all(four)]))).toEqual(sorted(figsOf(five)));
      for (const [m, o] of [[five, four], [four, five]]) for (const f of all(o).filter((x) => unitOfFig(o, x) && !unitOfFig(m, x))) {
        expect(otherOf(m, f)).toBe(o);
        expect(machinePath(m, f)).toContain(`m=${o.m}&`);
      }
    }
  });
  it("도면은 제 기종의 모형으로 열리고, 전체와 예취부는 같은 기종끼리 이어진다", () => {
    const at = (title: string, code?: string) => placePath(d(title), code);
    expect(at("Fig.71. 수확프레임")).toBe("/diagrams/yh6115-head3d?m=YH570&a=frame&u=frame&f=71");
    expect(at("Fig.70. 수확프레임")).toBe("/diagrams/yh6115-head3d?m=YH470&a=frame&u=frame&f=70");
    expect(at("Fig.24. 0CNP6-M03672", "1E6B90-11210")).toBe("/diagrams/yh6115-head3d?m=YH470&a=drive&u=tcase&f=24&p=1E6B90-11210");
    expect(at("Fig.163. 탈곡통")).toBe("/diagrams/yh6115-3d?m=YH570&a=thresh&u=drum&f=163");
    expect(at("엔진 Fig.13. 연료분사밸브")).toBe("/diagrams/yh6115-3d?m=YH570&a=engine&u=engparts&f=E13");
    expect(placePath(d("커터 Fig.5. 변속축", "YH470 / YH570 / YH5101"))).toBe("/diagrams/yh6115-3d?m=YH5101&a=straw&u=cutter&f=K5");
    expect(placePath(d("Fig.46. 수확프레임", "YH5101"))).toBe("/diagrams/yh6115-head3d?m=YH5101&a=frame&u=frame&f=46");
    for (const [h, w] of [[YH5101, YH5101_ALL], [YH570, YH570_ALL], [YH470, YH470_ALL]]) {
      expect([closeUpOf(w, "head"), wholeOf(h)]).toEqual([h, w]);
      expect(h.units.flatMap((u) => u.figs).filter((f) => unitOfFig(w, f)?.area !== "head")).toEqual([]);
    }
  });
  it("각주의 번호로 등록된 두 장은 책에 인쇄된 번호로 찾아간다", () => {
    const [[a], [b]] = Object.entries(PAGES_470), on = (path: string) => figIn(YH470_ALL, d("Fig.394. (1)", undefined, path));
    expect([on(a), on(b), on("yh470-570/parts-p429.jpg")]).toEqual(["358", "360", "394"]);
    expect(placePath(d("Fig.394. (1)", undefined, a))).toBe("/diagrams/yh6115-3d?m=YH470&a=elec&u=oiler&f=358");
    expect(placePath(d("Fig.394. (1)", undefined, b))).toBe("/diagrams/yh6115-3d?m=YH570&a=elec&u=oiler&f=360");
  });
  it("이름은 책에 인쇄된 대로, 사양은 캐빈과 KR · AKR로 가린다", () => {
    expect(Object.keys(NAMES_470).filter((f) => !figsOf(YH570_ALL).includes(f))).toEqual([]);
    expect([NAMES_470["22"], NAMES_470["42"], NAMES_470["63"], NAMES_470["240"], NAMES_470["372"], NAMES_470["138"]]).toEqual(["4조 드라이브케이스 (1)", "5조 드라이브케이스 (11)", "인기케이스 (중-좌)", "카운터케이스 (9)", "주행구동축 (3번)", "상단몸체 (후면) (1)"]);
    expect(titleIn(YH5101, d("Fig.19. 5 드라이브케이스(3)", "YH5101"))).toMatch(/^5조 드라이브케이스 ?\(3\)$/);
    expect(titleIn(YH5101_ALL, d("엔진 Fig.17. 발전기", "YH5101"))).toBe("발전기");
    expect(titleIn(YH5101_ALL, d("커터 Fig.5. 변속축", "YH470 / YH570 / YH5101"))).toBe("변속축");
    expect(["310", "166", "328", "245"].map((f) => specOf(YH5101_ALL, f)?.name)).toEqual(["캐빈 없음", "KR", "AKR", undefined]);
    expect(["14", "219", "372", "394"].map((f) => specOf(YH470_ALL, f)?.name)).toEqual(["캐빈 없음", "KR", "AKR", undefined]);
  });
  it("4조에는 가운데 반송과 끌어모음 구동이 없고, 일자는 세 기종이 같은 부품이다", () => {
    expect(YH5101.units.map((u) => u.key).filter((k) => !unitOf(YH470, k))).toEqual(["rakedrive", "starcr", "framecr", "lowc", "upc"]);
    expect(YH570.units.map((u) => u.key)).toEqual(YH5101.units.map((u) => u.key));
    expect([YH570, YH470].map((m) => unitOf(m, "icase")!.parts)).toEqual([unitOf(YH5101, "icase")!.parts, unitOf(YH5101, "icase")!.parts]);
    expect(unitOf(YH470, "tcase")!.parts).not.toEqual(unitOf(YH570, "tcase")!.parts);
  });
});

describe("앞선 계열 5조 · 4조 콤바인 AW573 · AW465 · AW473", () => {
  const all = (m: Machine) => [...m.units.flatMap((u) => u.figs), ...m.others.flatMap((o) => o.figs)];
  const d = (title: string, model = "AW465 / AW573") => ({ title: `${model} ${title}`, model_name: model, catalog_edition: null, image_path: "" });
  it("전체의 조각은 6조와 같은 차례로 적는다", () => {
    for (const c of [WHOLE_573, WHOLE_465, WHOLE_473]) expect(smallCounts(c).filter(([, a, b]) => a !== b)).toEqual([]);
    expect(Object.keys(WHOLE_473)).toEqual(Object.keys(WHOLE_573));
  });
  it("AW573과 AW465를 합치면 책의 그림이 다 있고, 한쪽에만 있는 그림은 그쪽 모형으로 연다", () => {
    for (const [five, four] of [[AW573, AW465], [AW573_ALL, AW465_ALL]]) {
      expect(sorted(new Set([...all(five), ...all(four)]))).toEqual(sorted(figsOf(five)));
      for (const [m, o] of [[five, four], [four, five]]) for (const f of all(o).filter((x) => unitOfFig(o, x) && !unitOfFig(m, x))) {
        expect(otherOf(m, f)).toBe(o);
        expect(machinePath(m, f)).toContain(`m=${o.label}&`);
      }
    }
  });
  it("도면은 제 기종의 모형으로 열리고, 전체와 예취부는 같은 기종끼리 이어진다", () => {
    const at = (title: string, code?: string) => placePath(d(title), code);
    expect(at("Fig.46. 예취프레임")).toBe("/diagrams/yh6115-head3d?m=AW573&a=frame&u=frame&f=46");
    expect(at("Fig.47. 예취프레임")).toBe("/diagrams/yh6115-head3d?m=AW465&a=frame&u=frame&f=47");
    expect(at("Fig.19. 축케이스(2차)", "1E9560-11260")).toBe("/diagrams/yh6115-head3d?m=AW573&a=drive&u=tcase&f=19&p=1E9560-11260");
    expect(at("Fig.141. 탈곡입력케이스")).toBe("/diagrams/yh6115-3d?m=AW573&a=counter&u=counter&f=141");
    expect(at("Fig.332. 곡물탱크")).toBe("/diagrams/yh6115-3d?m=AW465&a=tank&u=tank&f=332");
    expect(at("엔진 Fig.10. 유압펌프")).toBe("/diagrams/yh6115-3d?m=AW573&a=engine&u=engparts&f=E10");
    expect(placePath(d("커터 Fig.6. 확산축", "AW465 / AW473 / AW573"))).toBe("/diagrams/yh6115-3d?m=AW573&a=straw&u=cutter&f=K6");
    expect(placePath(d("Fig.31. 수확프레임", "AW473"))).toBe("/diagrams/yh6115-head3d?m=AW473&a=frame&u=frame&f=31");
    // 제목에 「엔진」이 든 본체 도면은 엔진 책으로 읽지 않는다
    expect(["Fig.1. 엔진관련", "Fig.213. 엔진실커버", "엔진 Fig.13. 냉각수시스템"].map((t) => figIn(AW473_ALL, d(t, "AW473")))).toEqual(["1", "213", "E13"]);
    for (const [h, w] of [[AW573, AW573_ALL], [AW465, AW465_ALL], [AW473, AW473_ALL]]) {
      expect([closeUpOf(w, "head"), wholeOf(h)]).toEqual([h, w]);
      expect(h.units.flatMap((u) => u.figs).filter((f) => unitOfFig(w, f)?.area !== "head")).toEqual([]);
    }
  });
  it("캐빈이 있고 없는 도면을 가리고, 이 기계들에만 있는 조각이 제 도면을 연다", () => {
    expect(["214", "263", "44", "106", "250"].map((f) => specOf(AW465_ALL, f)?.name)).toEqual(["캐빈 없음", "캐빈", "캐빈 없음", "캐빈", undefined]);
    expect(["181", "180", "29", "30", "204"].map((f) => specOf(AW473_ALL, f)?.name)).toEqual(["캐빈 없음", "캐빈", "캐빈 없음", "캐빈", undefined]);
    expect(["210", "206", "192", "143", "216", "E10", "284", "283", "296"].map((f) => pieceOfFig(unitOfFig(AW573_ALL, f), f))).toEqual(["v210", "v206", "v192", "v143", "v216", "vE10", "v282", "v283", "v296"]);
    expect(nearOf(AW473_ALL, unitOf(AW473_ALL, "cutter"), "wK16").map((x) => x.fig)).toEqual(["K8", "K11"]);
  });
  it("4조에는 가운데 픽업케이스와 가운데 반송이 없고, 일자와 T자는 AW465와 AW473이 같은 부품이다", () => {
    expect(AW573.units.map((u) => u.key).filter((k) => !unitOf(AW465, k))).toEqual(["pickc", "crankr", "rcase", "lowdrive", "starcr", "lowc", "upc", "guidec", "holdguide"]);
    expect(AW473.units.map((u) => u.key)).toEqual(AW465.units.map((u) => u.key));
    for (const k of ["icase", "tcase"]) { expect(unitOf(AW473, k)!.parts).toEqual(unitOf(AW465, k)!.parts); expect(unitOf(AW573, k)!.parts).not.toEqual(unitOf(AW465, k)!.parts); }
  });
});

describe("앞선 계열 콤바인 AW6114 · AW7114", () => {
  const all = (m: Machine) => [...m.units.flatMap((u) => u.figs), ...m.others.flatMap((o) => o.figs)], at = (title: string, code?: string) => placePath(d(title), code);
  const d = (title: string) => ({ title: `AW6114 / AW7114 ${title}`, model_name: "AW6114 / AW7114", catalog_edition: null, image_path: "" });
  it("전체의 조각은 YH6115와 같은 차례로 적고, 이 기계에만 있는 확산장치는 제 이름을 붙인다", () => {
    expect(smallCounts(WHOLE_6114).filter(([, a, b]) => a !== b)).toEqual([]);
    expect(unitOfFig(AW6114_ALL, "K16")).toMatchObject({ key: "cutter", name: "커터 · 확산장치" });
    expect(["K15", "K18"].map((f) => pieceOfFig(unitOfFig(AW6114_ALL, f), f))).toEqual(["wK15", "wK18"]);
    expect(nearOf(AW6114_ALL, unitOf(AW6114_ALL, "cutter"), "wK16").map((x) => x.fig)).toEqual(["K18", "K9"]);
  });
  it("6조와 7조를 합치면 책의 예취부 그림이 다 있고, 둘이 같이 쓰는 것은 앞부분을 뺀 나머지다", () => {
    expect(sorted(new Set([...all(AW6114), ...all(AW7114)]))).toEqual(sorted(figsOf(AW6114)));
    const both = all(AW6114).filter((f) => all(AW7114).includes(f));
    expect(BOTH_6114.split(" ").filter((f) => !both.includes(f))).toEqual([]);
    expect(Object.keys(HEAD_6114).filter((k) => !unitOf(AW6114, k) || !unitOf(AW7114, k))).toEqual([]);
    for (const [m, o] of [[AW6114, AW7114], [AW7114, AW6114]]) for (const f of all(o).filter((x) => unitOfFig(o, x) && !unitOfFig(m, x))) expect(otherOf(m, f)).toBe(o);
    for (const h of [AW6114, AW7114]) expect(h.units.flatMap((u) => u.figs).filter((f) => unitOfFig(AW6114_ALL, f)?.area !== "head")).toEqual([]);
    expect(["lamps", "sidebox", "rakecase", "link"].filter((k) => unitOf(AW6114, k))).toEqual([]);
  });
  it("도면은 제 조수의 모형으로 열리고, 한 도면에 같이 있는 일자와 T자는 부품번호로 가린다", () => {
    expect(at("Fig.54. 예취프레임")).toBe("/diagrams/yh6115-head3d?m=AW6114&a=frame&u=frame&f=54");
    expect(at("Fig.55. 예취프레임")).toBe("/diagrams/yh6115-head3d?m=AW7114&a=frame&u=frame&f=55");
    expect(at("Fig.14. 6 조구동케이스(3)", "1E6A80-11210")).toBe("/diagrams/yh6115-head3d?m=AW6114&a=drive&u=tcase&f=14&p=1E6A80-11210");
    expect(at("Fig.24. 7 조구동케이스(3)", "1E6A86-11212")).toBe("/diagrams/yh6115-head3d?m=AW7114&a=drive&u=tcase&f=24&p=1E6A86-11212");
    expect(at("Fig.24. 7 조구동케이스(3)", "1E6A80-11201")).toBe("/diagrams/yh6115-head3d?m=AW7114&a=drive&u=icase&f=24&p=1E6A80-11201");
    expect(at("Fig.293. 캐빈")).toBe("/diagrams/yh6115-3d?m=AW6114&a=cab&u=roof&f=293");
    expect(at("엔진 Fig.5. 이름")).toBe("/diagrams/yh6115-3d?m=AW6114&a=engine&u=engparts&f=E5");
    expect(at("커터 Fig.16. 확산축")).toBe("/diagrams/yh6115-3d?m=AW6114&a=straw&u=cutter&f=K16");
    expect([closeUpOf(AW6114_ALL, "head"), wholeOf(AW6114), wholeOf(AW7114)]).toEqual([AW6114, AW6114_ALL, AW6114_ALL]);
  });
  it("한쪽에만 쓰는 도면에는 6조 · 7조를 적는다", () => {
    expect(["149", "150", "54", "55", "14", "24", "160", "K16"].map((f) => specOf(AW6114_ALL, f)?.name)).toEqual(["6조", "7조", "6조", "7조", "6조", "7조", undefined, undefined]);
    expect([ONLY_6, ONLY_7].map((x) => x.split(" ").length)).toEqual([16, 16]);
  });
});

describe("보통형 콤바인 YH1150", () => {
  const t = (title: string) => ({ title, model_name: "YH1150", catalog_edition: null, notes: null, image_path: "" });
  it("한 기종명에 든 세 책을 제목으로 가린다: 본체는 번호 그대로, 엔진 E, 스프레더 S", () => {
    expect(["YH1150 Fig.12 라디에이터", "YH1150 엔진 Fig.12 오일쿨러", "YH1150 스프레더 Fig.12 명판(안전)", "YH1150 Fig.162 주변속레버 (2)", "YH1150 앞모습"].map((x) => figIn(YH1150, t(x)))).toEqual(["12", "E12", "S12", "162", null]);
    expect([figName("S4"), figText("S4")]).toEqual(["스프레더 Fig.4", "스프레더 4"]);
    expect(placePath(t("YH1150 Fig.105 콘케이브"), null)).toBe("/diagrams/yh1150-3d?a=thresh&u=concave&f=105");
  });
  it("등록된 도면이 없는 묶음은 모양만 있고 설명이 있다", () => {
    const empty = ALL_MACHINES.flatMap((m) => m.units.filter((x) => !x.figs.length).map((x) => [m, x] as const));
    expect(empty.filter(([m]) => m === YH1150).map(([, x]) => x.key)).toEqual(["seat", "cabfloor", "cabframe", "cabglass", "mirror", "ladder", "mounts", "enginecover", "enginetop", "crawler", "wheels", "trackframe", "chassis", "mission"]);
    expect(empty.filter(([m]) => m === YT490).map(([, x]) => x.key)).toEqual(["loaderarm", "loadercyl", "loaderbracket", "loaderbucket", "loadervalve"]);
    expect(empty.every(([m]) => !!m.unlisted)).toBe(true);
  });
});

describe("범용 콤바인 YH700M", () => {
  const t = (title: string, page = "") => ({ title, model_name: "YH700M", catalog_edition: null, notes: null, image_path: page && `yh700m/${page}.jpg` });
  it("본체는 번호 그대로, 엔진 책은 E다", () => {
    expect([t("YH700M Fig.7. 에어클리너"), t("YH700M 엔진 Fig.7. 디젤미립자필터"), t("YH700M 앞모습")].map((d) => figIn(YH700M, d))).toEqual(["7", "E7", null]);
    expect(placePath(t("YH700M Fig.73. 콘케이브"), null)).toBe("/diagrams/yh700m-3d?a=thresh&u=concave&f=73");
  });
  it("제목에 각주의 번호가 들어간 여섯 장은 그림 파일로 바로잡고, 이름은 책에 인쇄된 대로 보인다", () => {
    const wrong = [t("YH700M Fig.39. (1) No.1", "parts-p046"), t("YH700M Fig.61. No.1-No.29", "parts-p068"), t("YH700M Fig.98. (1) No.1", "parts-p105"), t("YH700M Fig.130. (1) No.1", "parts-p137"), t("YH700M Fig.183. (1)", "parts-p192"), t("YH700M Fig.224. *", "parts-p201")];
    expect(wrong.map((d) => figIn(YH700M, d))).toEqual(["38", "60", "97", "129", "182", "191"]);
    expect(figIn(YH700M, t("YH700M Fig.39. 피더하우스", "parts-p047"))).toBe("39");
    expect(titleIn(YH700M, wrong[5])).toContain("배터리");
    expect(["1", "46", "95", "191", "224", "E7"].map((f) => YH700M.names![f])).toEqual(["엔진관련", "파이핑(릴)", "2번종반송케이스", "배터리", "배터리 스테이 키트(옵션)", "디젤미립자필터(DPF)"]);
    expect(Object.keys(YH700M.names!).filter((f) => !f.startsWith("E"))).toHaveLength(224);
  });
});

describe("조각 적는 법", () => {
  it("책마다 같은 차례로 적고, 없는 조각은 -, 같은 모양의 사양 다른 도면은 +, 제 조각이 없는 것은 | 뒤에", () => {
    expect(piecesOf("93 95+241 96")).toEqual({ figs: ["93", "95", "241", "96"], pieces: { 93: ["93"], 95: ["95", "241"], 96: ["96"] } });
    expect(piecesOf("93 95 96", "- 92+223 93 | 7 8")).toEqual({ figs: ["92", "223", "93", "7", "8"], pieces: { 95: ["92", "223"], 96: ["93"] } });
    expect(piecesOf("19 227", "| 70")).toEqual({ figs: ["70"], pieces: {} });
  });
  it("다른 모델의 책으로 봐도 같은 부품은 같은 조각이다", () => {
    const at = (m: Machine, fig: string) => { const x = unitOfFig(m, fig); return `${x?.key}_${pieceOfFig(x, fig)}`; };
    expect(at(YR8D, "70")).toBe("links_70");
    expect(at(YR6D, "69")).toBe("links_70");
    expect(at(YR8D, "243")).toBe("levelrotor_113");
    expect([unitOfMesh("mission_24-2"), pieceOfMesh("mission_24-2"), pieceOfMesh("rotor-3")]).toEqual(["mission", "24", null]);
    // 덮개는 속과 같은 도면이다
    expect([unitOfMesh("clutch_163_lid"), pieceOfMesh("clutch_163_lid"), isLid("clutch_163_lid"), isLid("clutch_163")]).toEqual(["clutch", "163", true, false]);
    // 꼬리표가 여럿이어도 (존디어)
    expect(["ch-glass_lock_lid_r-2", "ra-axle_axle_r", "e-kit_piston_own", "e-gear_lift_in-2", "hy-scv_rock"].map((n) => [isLid(n), isTwin(n), isOwn(n), isInner(n)])).toEqual([[true, true, false, false], [false, true, false, false], [false, false, true, false], [false, false, false, true], [false, false, false, false]]);
    // 앞 히치(118)를 고르면 아래 링크와 위 링크의 도면이 같이 나온다
    expect(nearOf(YR8D, unitOf(YR8D, "hitch"), "118").map((x) => x.fig)).toEqual(expect.arrayContaining(["70", "71"]));
  });
});

describe("부품 찾기 결과", () => {
  it("두 쪽으로 나뉜 그림은 하나로 모으고, 부위 순서대로, 자리가 없는 도면은 뒤에 놓는다", () => {
    const hits = [
      { fig: "174", codes: ["가"], n: 1 }, { fig: "102", codes: ["나"], n: 1 }, { fig: "102", codes: ["나", "다"], n: 2 }, { fig: "72", codes: ["라"], n: 1 }, { fig: null, codes: ["마"], n: 1 },
    ];
    expect(placesOf(YR8D, hits).map((p) => [p.unit?.key ?? null, p.fig, p.codes, p.n])).toEqual([["bonnet", "72", ["라"], 1], ["rotor", "102", ["나", "다"], 3], [null, "174", ["가"], 1]]);
    expect(placesOf(YR6D, hits).map((p) => p.unit?.key)).toEqual(["panel", "beam", "fhoses"]);
  });
});

describe.each([YR8D, YR8DAG, YH6115_ALL, YH6115, YH7115, YH470_ALL, YH470, AW6114_ALL, AW6114, AW573_ALL, AW573, AW473_ALL, AW473].map((m) => [m.label, m.areas] as const))("부위 이름표 자리 %s", (_, areas) => {
  const view = { w: 358, h: 440, top: 52 };
  const chips = placeChips(areas.map((a, i) => ({ key: a.key, x: 20 + i * 26, y: 200, w: 60 + (i % 4) * 14, up: i % 2 === 0 })), view);
  it("좁은 휴대폰에서도 서로 겹치지 않고 칸 안에 있다", () => {
    expect(chips).toHaveLength(areas.length);
    for (const c of chips) {
      expect(c.lx - c.w / 2).toBeGreaterThanOrEqual(0);
      expect(c.lx + c.w / 2).toBeLessThanOrEqual(view.w);
      expect(c.ly).toBeGreaterThan(view.top);
      expect(c.ly).toBeLessThan(view.h);
      for (const o of chips) if (o !== c && o.ly === c.ly) expect(Math.abs(o.lx - c.lx)).toBeGreaterThanOrEqual((o.w + c.w) / 2);
    }
  });
  it("넓은 이름표가 나중에 와도 두 줄에 담긴다", () => {
    const out = placeChips([78, 77, 66, 66, 88, 78, 88].map((w, i) => ({ key: `${i}`, x: i * 40, y: 200, w, up: false })), { w: 326, h: 384, top: 52 });
    expect(new Set(out.map((c) => c.ly)).size).toBe(2);
    for (const c of out) for (const o of out) if (o !== c && o.ly === c.ly) expect(Math.sign(o.lx - c.lx)).toBe(Math.sign(o.x - c.x));
  });
  it("가운데는 기계를 보이게 비워 둔다", () => {
    expect(chips.filter((c) => c.ly > view.top + 120 && c.ly < view.h - 120)).toEqual([]);
  });
});

describe("이름표를 위아래로 나누기", () => {
  const view = { w: 374, h: 440, top: 52 };
  const chips = (up: number[], down: number[]) => [...up, ...down].map((w, i) => ({ key: `${i}`, x: 20 + (i % 8) * 40, y: i, w }));
  it("두 줄에 들어가면 반반 (YR08)", () => {
    expect(splitChips(chips([110, 60, 86, 74, 114, 86, 86, 74], [82, 108, 86, 122, 94, 110, 100, 60]), view).size).toBe(8);
  });
  it("아래만 세 줄이 되면 가장 위의 것을 위로 보내 양쪽을 두 줄로 맞춘다", () => {
    const items = chips([100, 60, 60, 60, 60, 60, 60, 60], [120, 80, 90, 90, 90, 90, 80, 80]), up = splitChips(items, view);
    expect([...up]).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8"]);
    const placed = placeChips(items.map((i) => ({ ...i, up: up.has(i.key) })), view);
    for (const s of [true, false]) expect(new Set(placed.filter((r) => r.up === s).map((r) => r.ly)).size).toBe(2);
  });
  it("이름표가 없거나 하나여도 된다", () => {
    expect(splitChips([], view).size).toBe(0);
    expect(splitChips([{ key: "a", x: 1, y: 1, w: 60 }], view).size).toBe(1);
  });
});

describe("삼원 반전집초기 SRF6000: 큰 도면 한 장을 여러 묶음이 나눠 쓴다", () => {
  const d = (title: string) => ({ title, model_name: "SRF5000 / SRF6000 / SRF7000", catalog_edition: null });
  it("도면의 번호를 누르고 3D로 가면 그 부품의 묶음이다", () => {
    expect(placePath(d("Fig.1. 3점히치 및 메인프레임"), "R6002500000")).toContain("u=cylinder");
    expect(placePath(d("Fig.1. 3점히치 및 메인프레임"), "R6001000055")).toContain("u=curtain");
    expect(placePath(d("Fig.4. 로타리박스(좌) [SRF5000, SRF6000]"), "R1105280000")).toContain("u=tyre");
    expect(placePath(d("Fig.7. 로타리박스(우) [SRF7000]"), "R7004000099")).toContain("u=tines");
    // 묶음을 고르면 맨 앞 부품이 도면에 표시된다: 그 번호는 다른 묶음의 것이 아니어야 한다
    expect(SRF6000.units.filter((u) => unitOfFig(SRF6000, u.figs[0], [u.parts![0]]) !== u).map((u) => u.key)).toEqual([]);
  });
  it("찾은 부품이 여러 묶음에 있으면 묶음마다 한 줄로 나온다", () => {
    const got = placesOf(SRF6000, [{ fig: "4", codes: ["V6001506207", "V6001506310", "V6001506205"], n: 3 }]);
    expect(got.map((x) => [x.unit?.key, x.codes])).toEqual([["bevel", ["V6001506207"]], ["rotorbox", ["V6001506310"]], ["tyre", ["V6001506205"]]]);
    // 혼자 쓰는 도면은 나누지 않는다
    expect(shareOf(YH6115, unitOf(YH6115, "stars")!, "50")).toBeNull();
  });
  it("SRF7000에만 쓰는 도면을 알려 준다", () => {
    expect(["4", "6"].map((f) => specOf(SRF6000, f)?.name)).toEqual([undefined, "SRF7000"]);
    expect(figIn(SRF6000, d("Fig.6. 로타리박스(좌) [SRF7000]"))).toBe("6");
  });
});

describe("윙해로우 WLZ6100NX: 왼쪽과 오른쪽 도면이 따로고, 한 권에 세 기종이 있다", () => {
  const d = (title: string, image_path = "wlz/p000.jpg") => ({ title, image_path, model_name: "WLZ5700NX / WLZ6100NX / WLZ6500NW", catalog_edition: null });
  it("도면의 번호를 누르고 3D로 가면 그 부품의 묶음이다", () => {
    expect(placePath(d("WLZ 13. 센터체인케이스부"), "1261-114000")).toContain("u=chain&");
    expect(placePath(d("WLZ 14. 좌측 체인 케이스부"), "M290-135000")).toContain("u=chaincase");
    expect(placePath(d("WLZ 11. 좌측날축부"), "M290-101000")).toContain("u=blades");
    expect(placePath(d("WLZ 3. 좌측 개폐부"), "M533-104000")).toContain("u=cylinder");
    expect(WLZ6100.units.filter((u) => unitOfFig(WLZ6100, u.figs[0], [u.parts![0]]) !== u).map((u) => u.key)).toEqual([]);
  });
  it("오른쪽 도면을 열면 오른쪽 부품번호를 먼저 짚는다", () => {
    const lead = (key: string, fig?: string) => leadOf(unitOf(WLZ6100, key), fig);
    expect([lead("wframe"), lead("wframe", "8"), lead("wframe", "9")]).toEqual(["M533-117000", "M533-117000", "M533-118000"]);
    // 적어 둔 번호는 그 묶음의 것이고, 그 도면은 그 묶음의 도면이다
    for (const u of WLZ6100.units) for (const [f, c] of Object.entries(u.lead ?? {})) expect([u.figs.includes(f), u.parts!.includes(c), unitOfFig(WLZ6100, f, [c])?.key]).toEqual([true, true, u.key]);
    expect(leadOf(null, "8")).toBeNull();
    expect(leadOf(unitOf(YH6115, "stars"), "50")).toBeNull();
  });
  it("제목 번호가 틀리게 등록된 쪽은 책의 번호로 읽고, 다른 기종 도면은 알려 준다", () => {
    expect(figIn(WLZ6100, d("WLZ 2. 좌측 개폐부", "wlz/p008.jpg"))).toBe("3");
    expect(figIn(WLZ6100, d("WLZ 2. 프레임부", "wlz/p006.jpg"))).toBe("2");
    expect(figIn(WLZ6100, d("WLZ 오일량과 교환 시기", "wlz/p061.jpg"))).toBeNull();
    expect(["3", "5", "22", "23"].map((f) => specOf(WLZ6100, f)?.name)).toEqual([undefined, "WLZ6500NW", "WLZ5700NX", undefined]);
  });
});

describe("트랙터 YM359A", () => {
  const t = (title: string) => ({ title, model_name: "YM359" });
  it("본체와 엔진 도면이 제자리로 이어진다", () => {
    expect(figIn(YM359, t("YM359 Fig.60. P.T.O. 밸브 (계속)"))).toBe("60");
    expect(figIn(YM359, t("YM359 엔진 Fig.4. 헤드커버 (계속)"))).toBe("E4");
    expect(placePath(t("YM359 Fig.52. 클러치(싱글)"))).toBe("/diagrams/ym359-3d?a=clutch&u=clutch&f=52");
    expect(placePath(t("YM359 엔진 Fig.7. DPF"))).toBe("/diagrams/ym359-3d?a=exh&u=dpf&f=E7");
    expect(placePath(t("YM359 Fig.205. 명판(안전)"))).toBeNull();
  });
  it("타이어 크기만 다른 도면은 같은 조각을 쓰고, 캐노피와 웨이트는 따로 다는 것이다", () => {
    const wheel = unitOf(YM359, "rwheel")!;
    expect(wheel.figs).toEqual(["104", "105", "106"]);
    expect([pieceOfFig(wheel, "105"), pieceOfFig(wheel, "104")]).toEqual(["104", "104"]);
    expect(YM359.areas.filter((a) => a.extra).map((a) => a.key)).toEqual(["opt"]);
  });
});

describe("트랙터 YT490 · AR · YT488", () => {
  const t = (title: string, model_name: string) => ({ title, model_name, catalog_edition: null, notes: null, image_path: "" });
  const [BOOK, NEW, ENGINE] = [YT490.model, YT5113AR.model, "YT488 / YT490 / YT5101 / YT5113"];
  it("세 책과 엔진 책의 도면을 제 번호로 찾는다. AR은 엔진 책을 빌려 본다", () => {
    expect(figIn(YT490, t("YT490·YT5101·YT5113 Fig.236. 본네트", BOOK))).toBe("236");
    expect(figIn(YT5113AR, t("Fig.8. 커버 (S.C.R.) (YT490AR / YT5101AR / YT5113AR)", NEW))).toBe("8");
    expect(figIn(YT488, t("YT488 Fig.57. 리버스축", "YT488"))).toBe("57");
    for (const m of [YT490, YT5113AR, YT488]) expect(figIn(m, t("YT488·YT490·YT5101·YT5113 엔진 Fig.7. DPF", ENGINE))).toBe("E7");
    expect(figIn(YT490, t("YT488 Fig.57. 리버스축", "YT488"))).toBeNull();
    // 빌린 도면에서는 제 책으로 쓰는 기종으로 이어진다
    expect(placePath(t("YT488·YT490·YT5101·YT5113 엔진 Fig.7. DPF", ENGINE))).toBe("/diagrams/yt490-3d?a=exh&u=dpf&f=E7");
    expect(specOf(YT5113AR, "E7")?.name).toBe("YT490 책");
    expect(specOf(YT490, "E7")).toBeNull();
  });
  it("뒤섞인 제목은 바로잡아 보인다", () => {
    expect(titleIn(YT5113AR, t("Fig.54. 서보 모터 직진 지원 ( ) (YT490AR / YT5101AR / YT5113AR)", NEW))).toBe("서보 모터 (직진 지원)");
    expect(titleIn(YT490, t("YT490·YT5101·YT5113 Fig.236. 본네트", BOOK))).toBe("본네트");
  });
  it("같은 부품은 책이 바뀌어도 같은 조각이다", () => {
    const fig = (m: Machine, unit: string, piece: string) => unitOf(m, unit)?.pieces?.[piece];
    expect([YT490, YT5113AR, YT488].map((m) => fig(m, "faxle", "47"))).toEqual([["47", "48"], ["39"], ["33"]]);
    expect(specOf(YT490, "47")?.name).toBe("1A8060 앞차축");
    expect(specOf(YT490, "24")?.name).toBe("YT490");
    expect(specOf(YT490, "25")?.name).toBe("YT5101 · 5113");
    expect(specOf(YT5113AR, "269")?.name).toBeDefined();
  });
  it("로더와 델타 크롤러는 따로 다는 것이고, YT488에는 델타가 없다", () => {
    expect(YT490.areas.filter((a) => a.extra).map((a) => a.key)).toEqual(["delta", "loader"]);
    expect(YT488.areas.filter((a) => a.extra).map((a) => a.key)).toEqual(["loader"]);
    expect(ALL_MACHINES.filter((m) => m.id !== "yt490" && m !== YM359 && m.areas.some((a) => a.extra)).map((m) => m.model)).toEqual(["YR08", "YR06"]);
  });
});

describe("신모델 엔진 (부품책 0CNP7-M04690)", () => {
  const ENG = (model: string, fig: number, name = "") => ({ title: `Fig.${fig}. ${name} (${model})`, model_name: model, catalog_edition: "0CNP7-M04690KO · May., 2026" });
  it("본체 책과 기종명이 같아도 책 번호로 갈라, 그림 14장이 제 묶음으로 간다", () => {
    for (const [m, path] of [[YR08, "/diagrams/yr8d3d?m=YR08"], [YR06, "/diagrams/yr6d3d?m=YR06"]] as const) {
      expect(figIn(m, ENG(m.model, 8))).toBe("E8");
      expect(placePath(ENG(m.model, 8, "윤활시스템"))).toBe(`${path}&a=engine&u=englube&f=E8`);
      expect(unitOfFig(m, "E10")?.key).toBe("engfuel");
      expect(unitOfFig(m, "8")?.area).not.toBe("engine");
    }
    expect(figIn(YR08, ENG("YR06", 8))).toBeNull();
    expect(figIn(YR08, { ...ENG("YR08", 8), catalog_edition: "0CNP7-M04580KO · Nov., 2026" })).toBe("8");
    expect(figIn(YR8D, { ...ENG("YR8D", 8) })).toBeNull();
    expect(figName("E8")).toContain("엔진");
  });
  it("엔진 부위에는 엔진만, 에어클리너 · 라디에이터 · 연료탱크는 옆 부위에 있다 (옛 책은 그대로)", () => {
    expect(unitsOf(YR08, "engine").map((u) => u.key)).toEqual(["engine", "engblock", "enghead", "engcrank", "englube", "engcool", "engfuel", "engelec"]);
    expect(unitsOf(YR06, "fuel").map((u) => u.key)).toContain("aircleaner");
    expect(unitOf(YR08, "engcrank")?.within).toBe("engblock");
    expect(areaOf(YR8D, "fuel")).toBeNull();
    expect(unitOf(YR8D, "radiator")?.area).toBe("engine");
  });
});

describe("신모델에 다는 살포기 (TS08 · TS06, PS01)", () => {
  const TS = (fig: number, name = "") => ({ title: `Fig.${fig}. ${name} (TS06 / TS08)`, model_name: "TS06 / TS08", catalog_edition: "0CNP7-M04340KO · Dec., 2026" });
  it("부위는 신모델에만 있고, 따로 다는 것이지만 처음부터 단 모습으로 보인다", () => {
    expect(areaOf(YR08, "spray")).toMatchObject({ extra: true, fitted: true, hint: "따로 다는 것: 묘매트살포기 TS08, 약제살포기 PS01" });
    expect(areaOf(YR06, "spray")?.hint).toContain("TS06");
    expect([YR8D, YR8DAG, YR6D, YR6DAG].filter((m) => areaOf(m, "spray"))).toEqual([]);
    expect(unitsOf(YR06, "spray").map((u) => u.name).join()).not.toContain("TS08");
  });
  it("살포기 책의 그림 번호는 본기계 책의 같은 번호와 섞이지 않는다", () => {
    expect(figIn(YR08, TS(5))).toBe("P5");
    expect(figIn(YR08, { ...TS(5), catalog_edition: null })).toBeNull();
    expect(figIn(YR8D, TS(5))).toBeNull();
    expect(unitOfFig(YR08, "P5")?.key).toBe("sphopper");
    expect(unitOfFig(YR08, "5")?.area).not.toBe("spray");
    expect(figName("P5")).toContain("살포기");
    expect(modelsOfBook(YR08)).toEqual(["YR08", "TS06 / TS08", "PS01"]);
  });
  it("6조와 8조의 도면이 다르면 제 이앙기로, 같이 쓰는 도면은 8조로 간다", () => {
    expect(new Set([...SPRAY.YR08, ...SPRAY.YR06].filter((f) => f[0] === "P")).size).toBe(19);
    expect(placePath(TS(9, "프레임"))).toBe("/diagrams/yr8d3d?m=YR08&a=spray&u=spframe&f=P9");
    expect(placePath(TS(8, "프레임"))).toBe("/diagrams/yr6d3d?m=YR06&a=spray&u=spframe&f=P8");
    expect(placePath(TS(4, "호퍼(좌측)"))).toBe("/diagrams/yr8d3d?m=YR08&a=spray&u=sphopper&f=P4");
    expect(pieceOfFig(unitOf(YR06, "spframe"), "P8")).toBe("P9");
  });
  it("PS01 책(0CNP7-M04320)의 그림 15장도 제 묶음으로 간다", () => {
    const PS = (fig: number, name: string) => ({ title: `Fig.${fig}. ${name} (PS01)`, model_name: "PS01", catalog_edition: "0CNP7-M04320KO · Dec., 2026" });
    for (const m of [YR08, YR06]) { expect(m.units.filter((u) => !u.figs.length)).toEqual([]); expect(m.unlisted).toBeUndefined(); }
    expect(figIn(YR08, PS(11, "호퍼"))).toBe("Q11");
    expect(figName("Q11")).toBe("PS01 Fig.11");
    expect(unitOfFig(YR06, "Q11")?.key).toBe("pshopper");
    expect(placePath(PS(1, "모터"))).toBe("/diagrams/yr8d3d?m=YR08&a=spray&u=psmotor&f=Q1");
    expect(placePath(PS(12, "명판"))).toBeNull();
  });
});
