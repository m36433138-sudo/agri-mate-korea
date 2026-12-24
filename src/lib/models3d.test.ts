import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { AXLE } from "./axle3d";
import {
  codeOf, explodedOffsets, groupOf, groupsOn, labelPlan, meshPart, meshesOf, noOf, partOfKey, partOnSheet, partsOfGroup, placeLabels, sideName,
  type Bounds, type Model3d, type Side,
} from "./model3d";
import { MODELS_3D, model3dOf, modelPath } from "./models3d";
import { PLANTING } from "./planting3d";
import { PLANTER_VERSIONS } from "./planterVersions3d";
import { SHAFTS } from "./shafts3d";
import { AXLE_6, PLANTING_6, SHAFTS_6 } from "./yr6d3d";

/** 모형 파일의 부품 이름 (GLB 머리말만 읽는다) */
const meshNames = (m: Model3d) => {
  const b = gunzipSync(readFileSync(`.${m.file}`));
  const doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as { nodes: { name?: string; mesh?: number }[] };
  return new Set(doc.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name!));
};
const box = (x: number, y: number, z: number, s = 10): Bounds => ({ min: [x - s, y - s, z - s], max: [x + s, y + s, z + s] });

describe.each(MODELS_3D.map((m) => [`${m.model} ${m.title}`, m] as const))("%s 부품표", (_, m) => {
  const names = meshNames(m);
  it("모형에 있는 것과 부품표가 하나도 어긋나지 않는다", () => {
    const only = new Set([m.whole.ghost, ...(m.whole.zones ?? []).map((z) => z.key)]);
    expect(m.parts.filter((p) => !names.has(p.key)).map((p) => p.key)).toEqual([]);
    expect([...names].filter((n) => !only.has(n) && !partOfKey(m, meshPart(n)))).toEqual([]);
    expect([...only].filter((n) => n && !names.has(n))).toEqual([]);
    expect([...m.shells, ...(m.whole.units?.show ?? []), m.whole.tag.mesh].filter((n) => !names.has(n))).toEqual([]);
    expect(new Set(m.parts.map((p) => p.key)).size).toBe(m.parts.length);
  });
  it("부품마다 묶음 안에 자리가 하나 있고, 흐리게 보이는 것은 다른 묶음의 부품이다", () => {
    for (const g of m.groups) {
      const placed = [...g.lines.flatMap((l) => l.order), ...Object.keys(g.with ?? {})];
      expect(new Set(placed).size).toBe(placed.length);
      const own = partsOfGroup(m, g.key).flatMap((p) => meshesOf(p.key, names));
      expect(own.filter((k) => !placed.includes(k))).toEqual([]);
      expect(placed.filter((k) => !own.includes(k)).sort()).toEqual([...g.ghost].sort());
      expect(g.ghost.every((k) => partOfKey(m, meshPart(k))?.group !== g.key)).toBe(true);
      for (const w of Object.values(g.with ?? {})) expect(placed).toContain(w.of);
    }
    expect(m.parts.filter((p) => !groupOf(m, p.group))).toEqual([]);
  });
  it("같은 도면 안에서 번호가 겹치지 않고, 부품번호의 모양이 맞다", () => {
    for (const s of ["L", "R"] as Side[]) for (const fig of new Set(m.groups.map((g) => g.fig[s]).filter(Boolean))) {
      const nos = [...new Set(m.groups.filter((g) => g.fig[s] === fig).flatMap((g) => partsOfGroup(m, g.key)).map((p) => `${noOf(p, s)} ${codeOf(p, s)}`))].map((x) => x.split(" ")[0]);
      expect(nos.filter((n, i) => nos.indexOf(n) !== i)).toEqual([]);
    }
    expect(m.parts.flatMap((p) => [codeOf(p, "L"), codeOf(p, "R")]).filter((c) => !/^[0-9][0-9A-Z]{4,5}-\d{5,6}(-\d)?$/.test(c))).toEqual([]);
  });
  it("모든 부품이 번호를 놓을 쪽을 가진다", () => {
    for (const g of m.groups) for (const s of ["L", "R"] as const) {
      const plan = labelPlan(g, s);
      expect(partsOfGroup(m, g.key).filter((p) => !plan.sideOf[p.key])).toEqual([]);
    }
  });
});

describe("앞차축", () => {
  it("오른쪽 다리는 다른 부품번호를 쓰는 것만 바뀐다", () => {
    expect(codeOf(partOfKey(AXLE, "47-5")!, "L")).toBe("1C7100-21101-1");
    expect(codeOf(partOfKey(AXLE, "47-5")!, "R")).toBe("1C7100-21111-1");
    expect(codeOf(partOfKey(AXLE, "47-9")!, "R")).toBe("1C7230-21910");
    expect(AXLE.parts.filter((p) => p.right)).toHaveLength(3);
    expect(partOfKey(AXLE, "없는 것")).toBeNull();
  });
  it("오른쪽 다리는 번호를 반대쪽에 놓는다", () => {
    const g = groupOf(AXLE, "47")!;
    expect(labelPlan(g, "L").sideOf["47-3"]).toBe(-labelPlan(g, "R").sideOf["47-3"]);
  });
});

describe("식부부", () => {
  it("오른쪽 로터(Fig.112)는 31번부터 번호가 하나씩 밀리고, 시임이 31번이다", () => {
    const at = (key: string, s: Side) => { const p = partOfKey(PLANTING, key)!; return `${noOf(p, s)} ${codeOf(p, s)}`; };
    expect(at("111-33", "L")).toBe("33 1C723C-66601");
    expect(at("111-33", "R")).toBe("34 1C723C-66611");
    expect(at("111-55", "L")).toBe("55 1C7200-66550");
    expect(at("111-55", "R")).toBe("31 1C7200-66550");
    expect(at("111-6", "R")).toBe("6 1C720C-66110");
    expect(at("111-56", "R")).toBe("56 1C6560-66140");
    expect(at("102-10", "R")).toBe(at("102-10", "L"));
  });
  it("같은 부품의 다른 자리는 한 부품으로 본다", () => {
    expect(meshPart("102-2b")).toBe("102-2");
    expect(meshPart("102-40d")).toBe("102-40");
    expect(meshPart("111-25s")).toBe("111-25s");
    expect(meshesOf("102-40", meshNames(PLANTING)).sort()).toEqual(["102-40", "102-40b", "102-40c", "102-40d"]);
  });
  it("케이스 쪽 묶음은 양쪽이 같이 쓰는 부품만, 로터 쪽 묶음은 한쪽 부품만 담는다", () => {
    for (const g of PLANTING.groups) expect(partsOfGroup(PLANTING, g.key).every((p) => PLANTING.shared!(p.key) === !!g.shared)).toBe(true);
  });
});

describe("구동축 · 시일", () => {
  it("왼쪽 축과 오른쪽 축은 서로 다른 축이라 한쪽에만 나온다", () => {
    expect(groupsOn(SHAFTS, "L").map((g) => g.key)).toEqual(["32", "54", "55"]);
    expect(groupsOn(SHAFTS, "R").map((g) => g.key)).toEqual(["35", "67", "64"]);
    expect(groupsOn(AXLE, "R")).toHaveLength(AXLE.groups.length);
    expect(sideName(SHAFTS, "R")).toBe("오른쪽 식부 축");
    // 뒤집지 않으니 번호 자리도 그대로다
    const g = groupOf(SHAFTS, "35")!;
    expect(labelPlan(g, "R")).toEqual(labelPlan(g, "L"));
  });
  it("자주 새는 오일시일 네 개가 바로 찾기에 있다", () => {
    expect(SHAFTS.whole.quick!.keys.map((k) => partOfKey(SHAFTS, k)!.code)).toEqual(["24421-306210", "24421-306210", "24421-255210", "24421-203707"]);
  });
  it("그 시일들은 전체에서도 색과 이름표가 있고, 적힌 규격이 부품 이름과 같다", () => {
    expect(SHAFTS.whole.marks!.map((k) => k.key)).toEqual(SHAFTS.whole.quick!.keys);
    for (const k of SHAFTS.whole.marks!) expect(partOfKey(SHAFTS, k.key)!.name).toContain(k.text.replace("시일 ", ""));
  });
  it("도면에서 그 축으로 간다", () => {
    expect(modelPath("YR8D", "32", "24421-306210")).toBe("/diagrams/shafts3d?side=L&g=32&p=32-6");
    expect(modelPath("YR8D", "55", "24421-306210")).toBe("/diagrams/shafts3d?side=L&g=55&p=55-8");
    expect(modelPath("YR8D", "35", "24421-255210")).toBe("/diagrams/shafts3d?side=R&g=35&p=35-6");
    expect(modelPath("YR8D", "64")).toBe("/diagrams/shafts3d?side=R&g=64");
    expect(modelPath("YR6D", "32")).toBeNull();
  });
});

describe("YR6D 모형", () => {
  const pairs = [[AXLE, AXLE_6], [PLANTING, PLANTING_6], [SHAFTS, SHAFTS_6]] as const;
  it("YR8D와 부품번호가 다른 것은 긴 축 두 개와 테이퍼핀뿐이고, 도면의 번호는 모두 같다", () => {
    const other = pairs.flatMap(([a, b]) => b.parts.flatMap((p, i) => (p.code === a.parts[i].code ? [] : [[p.key, p.code]])));
    expect(other).toEqual([["111-56", "1C6560-66140-2"], ["54-1", "1C7130-23150-2"], ["67-2", "1C7230-27500"]]);
    for (const [a, b] of pairs) expect(b.parts.map((p) => [p.key, p.no.replace("Fig.29", "Fig.30")])).toEqual(a.parts.map((p) => [p.key, p.no]));
  });
  it("그림 번호와 기대번호는 YR6D 책의 것으로 나온다", () => {
    for (const [a, b] of pairs) {
      expect(JSON.stringify([b.parts, b.groups, b.whole, b.about])).not.toMatch(/undefined|F80\d|YR8D 도면/);
      for (const [i, g] of b.groups.entries()) for (const s of ["L", "R"] as Side[]) expect(g.fig[s]).not.toBe(a.groups[i].fig[s] || "없음");
    }
    expect(partOfKey(AXLE_6, "30-2")).toMatchObject({ no: "Fig.29", note: "번호는 Fig.29 전방디퍼런셜 도면에 있어요" });
    expect(partOfKey(SHAFTS_6, "32-6")?.note).toContain("Fig.54의 8번");
    expect(partOfKey(PLANTING_6, "111-33")?.note).toContain("F601263");
  });
  it("6조는 로터가 세 조이고, 짧은 가운데 축을 가리키는 자리도 앞으로 온다", () => {
    expect(PLANTING_6.whole.units?.at).toEqual([600, 0, -600]);
    expect(SHAFTS_6.whole.names?.find((n) => n.text === "뒤차축")?.tip[0]).toBe(1118 - 155);
    expect(SHAFTS_6.whole.names?.find((n) => n.text === "미션 (앞)")?.tip[0]).toBe(SHAFTS.whole.names?.find((n) => n.text === "미션 (앞)")?.tip[0]);
  });
});

/** 신모델 책은 도면 안의 번호까지 다시 매겼다 */
const fresh = (m: Model3d) => ["YR08", "YR06"].includes(m.model);

describe.each(PLANTER_VERSIONS.map((m) => [`${m.model} ${m.short}`, m] as const))("다른 부품책 %s", (_, m) => {
  const base = MODELS_3D.find((x) => x.id === m.id && !x.version)!;
  it("모형과 도면 안의 번호는 바탕 모델 그대로이고, 그림 번호만 제 책의 것이다", () => {
    expect([m.file, m.path, m.parts.map((p) => p.key)]).toEqual([base.file, base.path, base.parts.map((p) => p.key)]);
    const plain = (x: Model3d) => x.parts.map((p) => [noOf(p, "L"), noOf(p, "R")].map((n) => n.replace(/^Fig\.\d+$/, "Fig")));
    if (!fresh(m)) expect(plain(m)).toEqual(plain(base));
    // 한 도면 안에서 같은 번호를 두 부품이 쓰지 않는다 (볼트를 두 자리에 끼우는 것은 부품번호가 같다)
    for (const s of ["L", "R"] as Side[]) {
      const seen = new Map<string, string>();
      for (const g of m.groups) for (const p of g.fig[s] ? partsOfGroup(m, g.key) : []) {
        if (p.group !== g.key || noOf(p, s).startsWith("Fig")) continue;
        const at = `${g.fig[s]}-${noOf(p, s)}`;
        expect(seen.get(at) ?? codeOf(p, s), at).toBe(codeOf(p, s));
        seen.set(at, codeOf(p, s));
      }
    }
    for (const [i, g] of m.groups.entries()) for (const s of ["L", "R"] as Side[]) {
      expect(!!g.fig[s]).toBe(!!base.groups[i].fig[s]);
      if (g.fig[s]) expect(g.fig[s]).not.toBe(base.groups[i].fig[s]);
    }
    expect(JSON.stringify([m.parts, m.groups, m.whole, m.about])).not.toMatch(/undefined|NaN/);
  });
  it("바탕 책의 기대번호나 옛 번호를 알려 주는 말이 남지 않는다", () => {
    const old = new Set(base.parts.flatMap((p) => p.note?.match(/F\d{6}/g) ?? []));
    expect(m.parts.filter((p) => (p.note?.match(/F\d{6}/g) ?? []).some((x) => old.has(x))).map((p) => p.key)).toEqual([]);
    for (const p of m.parts) expect(p.note ?? "").not.toContain(p.code);
  });
});

describe("DA · DAG 부품책의 부품번호", () => {
  const code = (id: string, model: string, key: string, s: Side = "L") => codeOf(partOfKey(model3dOf(id, model), key)!, s);
  it("네 책이 같이 바뀐 것은 새 번호로 나온다", () => {
    for (const v of ["YR8DA", "YR8DAG"]) {
      expect([code("axle", v, "47-1"), code("axle", v, "51-3"), code("planting", v, "111-42"), code("planting", v, "111-42", "R")]).toEqual(["1C723C-21030", "1C7500-23480", "1C723C-66771", "1C723C-66781"]);
      expect(code("shafts", v, "64-3")).toBe("1C7200-26112");
    }
  });
  it("책마다 다른 것은 그 책의 번호로 나온다", () => {
    expect(["YR6DA", "YR6DAG"].map((v) => code("axle6", v, "47-5"))).toEqual(["1C7100-21101-1", "1C7100-21102"]);
    expect([model3dOf("planting", "YR8DA"), model3dOf("planting", "YR8DAG"), model3dOf("planting6", "YR6DA"), model3dOf("planting6", "YR6DAG")].map((m) => codeOf(partOfKey(m, "102-17")!, "L")))
      .toEqual(["1C740C-62301", "1C740C-62302", "1C740C-62301", "1C740C-62302"]);
    expect(partOfKey(model3dOf("shafts", "YR8DAG"), "64-15")?.note).toBe("새 번호 1C7230-26212 (도면 15-1, 2026년 2월부터)");
  });
  it("긴 축은 조 수를 따라간다", () => {
    expect(code("shafts6", "YR6DAG", "54-1")).toBe(codeOf(partOfKey(SHAFTS_6, "54-1")!, "L"));
    expect(code("shafts", "YR8DAG", "54-1")).toBe(codeOf(partOfKey(SHAFTS, "54-1")!, "L"));
  });
});

describe("분해", () => {
  it("한 줄로 순서대로, 정한 만큼 띄워 놓는다", () => {
    const g = groupOf(AXLE, "51")!, keys = g.lines[0].order;
    const boxes = Object.fromEntries(keys.map((k) => [k, box(0, 0, 0)]));
    const off = explodedOffsets(g, boxes);
    const z = keys.map((k) => off[k][2]);
    for (let i = 1; i < z.length; i++) expect(z[i - 1] - z[i]).toBeCloseTo(20 + g.lines[0].gap);
    expect(z[0] + z[z.length - 1]).toBeCloseTo(0);
  });
  it("볼트·핀은 붙어 있던 부품을 따라가며 조금 더 빠진다", () => {
    const g = groupOf(AXLE, "47")!;
    const boxes = Object.fromEntries([...g.lines[0].order, ...Object.keys(g.with!)].map((k, i) => [k, box(0, -i * 20, 0)]));
    const off = explodedOffsets(g, boxes);
    expect(off["47-24"][1] - off["47-5"][1]).toBe(46);
    expect(off["47-22"][2]).toBeGreaterThan(off["47-4"][2]);
  });
});

describe("번호표", () => {
  const view = { w: 360, h: 480, top: 52 };
  it("같은 쪽 번호는 겹치지 않고 한 줄로 서며, 단추 자리와 칸 밖으로 나가지 않는다", () => {
    const out = placeLabels(Array.from({ length: 12 }, (_, i) => ({ key: `${i}`, x: 180, y: 60 + i * 5, reach: 20, side: -1 as const })), view, "x");
    const ys = out.map((o) => o.ly).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(29);
    expect(ys[0]).toBeGreaterThanOrEqual(52);
    expect(ys[ys.length - 1]).toBeLessThanOrEqual(480);
    expect(new Set(out.map((o) => o.lx)).size).toBe(1);
  });
  it("위아래 번호가 가운데에서 만나면 서로 비킨다", () => {
    const out = placeLabels([{ key: "a", x: 100, y: 200, reach: 0, side: 1 }, { key: "b", x: 105, y: 252, reach: 0, side: -1 }], view, "y");
    const [a, b] = ["a", "b"].map((k) => out.find((o) => o.key === k)!);
    expect(Math.abs(a.ly - b.ly) >= 26 || Math.abs(a.lx - b.lx) >= 26).toBe(true);
  });
});

describe("도면과 잇기", () => {
  it("같은 부품번호가 두 번 나오면 그림 번호로 가린다", () => {
    expect(partOnSheet(AXLE, "47", "L", "47", { part_code: "26106-080252", callout_no: "22" })?.key).toBe("47-22");
    expect(partOnSheet(AXLE, "47", "L", "47", { part_code: "26106-080252", callout_no: "23" })?.key).toBe("47-23");
  });
  it("오른쪽 도면에서는 오른쪽 번호로 찾고, 3-1 같은 새 번호는 3번 부품으로 본다", () => {
    expect(partOnSheet(AXLE, "48", "R", "47", { part_code: "1C7100-21111-1", callout_no: "5" })?.key).toBe("47-5");
    expect(partOnSheet(AXLE, "51", "L", "51", { part_code: "1C7500-23480", callout_no: "3-1" })?.key).toBe("51-3");
    expect(partOnSheet(AXLE, "51", "L", "51", { part_code: "없는번호", callout_no: null })).toBeNull();
  });
  it("한 도면을 나눈 묶음은 보고 있는 묶음의 부품을 먼저 고르고, 다른 묶음의 번호도 찾는다", () => {
    const h = { part_code: "24101-060004", callout_no: "25" };
    expect(partOnSheet(PLANTING, "111", "L", "111s", h)?.key).toBe("111-25s");
    expect(partOnSheet(PLANTING, "111", "L", "111g", h)?.key).toBe("111-25");
    expect(partOnSheet(PLANTING, "112", "R", "111g", { part_code: "1C720C-66620", callout_no: "35" })?.key).toBe("111-34");
    expect(partOnSheet(PLANTING, "112", "R", "111g", { part_code: "1C723C-66612", callout_no: "34-1" })?.key).toBe("111-33");
    expect(partOnSheet(PLANTING, "102", "L", "102c", { part_code: "1C7500-62651", callout_no: "35-1" })?.key).toBe("102-35");
  });
  it("3D로 있는 도면만 주소를 준다", () => {
    expect(modelPath("YR8D", "47")).toBe("/diagrams/axle3d?side=L&g=47");
    expect(modelPath("YR8D", "48", "1C7100-21111-1")).toBe("/diagrams/axle3d?side=R&g=47&p=47-5");
    expect(modelPath("YR8D", "50", "1E8450-59060")).toBe("/diagrams/axle3d?side=L&g=50&p=50-8");
    expect(modelPath("YR8D", "52")).toBeNull();
    expect(modelPath("YR60D", "47")).toBeNull();
    expect(modelPath("YR8D", null)).toBeNull();
  });
  it("여러 묶음으로 나눈 도면은 고른 부품의 묶음을 열고, 없으면 묶음을 고르게 한다", () => {
    expect(modelPath("YR8D", "102")).toBe("/diagrams/planting3d?side=L");
    expect(modelPath("YR8D", "102", "1C7200-62620")).toBe("/diagrams/planting3d?side=L&g=102o&p=102-41");
    expect(modelPath("YR8D", "112", "1C723C-66611")).toBe("/diagrams/planting3d?side=R&g=111a&p=111-33");
    expect(model3dOf("planting")).toBe(PLANTING);
    expect(model3dOf("없는 것")).toBe(AXLE);
  });
});

describe("신모델 YR08 · YR06 부품책", () => {
  const at = (id: string, model: string, key: string) => { const p = partOfKey(model3dOf(id, model), key)!; return (["L", "R"] as Side[]).map((s) => `${noOf(p, s)} ${codeOf(p, s)}`); };
  it("새로 매긴 도면 번호와 새 부품번호로 나온다", () => {
    for (const [v, six] of [["YR08", ""], ["YR06", "6"]]) {
      expect(at(`axle${six}`, v, "47-22")[0]).toBe("23 26106-080252");
      expect(at(`axle${six}`, v, "47-21")[0]).toBe("11 172B02-36350");
      expect(at(`planting${six}`, v, "111-33")).toEqual(["38 1C7890-66160", "38 1C7890-66360"]);
      expect(at(`planting${six}`, v, "111-4")).toEqual(["6 1C7890-66060", "12 1C7890-66260"]);
      expect(at(`shafts${six}`, v, "32-5")[0]).toBe("3 1E8361-35430");
      expect(at(`shafts${six}`, v, "32-6")[0]).toBe("6 24421-306210"); // 시일은 옛 모델과 같다
    }
  });
  it("6조와 8조가 다른 가운데 축은 제 번호로 나온다", () => {
    expect([at("shafts", "YR08", "67-2")[1], at("shafts6", "YR06", "67-2")[1]]).toEqual(["2 1C724C-27501", "2 1C723C-27501"]);
  });
});
