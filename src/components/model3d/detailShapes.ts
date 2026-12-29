import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  Path,
  Shape,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type Detail = "lateral" | "divider" | "cleaner";
type XYZ = [number, number, number];
const steel = 0xa3aeb8,
  zinc = 0xc3c9cb,
  iron = 0x49525b,
  rubber = 0x25292d,
  enamel = 0xcad4df,
  brass = 0xc29859;
const tau = 2 * Math.PI;

// 도면과 사진에서 읽은 비율로 만든 설명용 단면과 조립 모양. 가공 치수가 아니다.
export function detailShapes(kind: Detail) {
  const root = new Group();
  const material = new Map<number, MeshStandardMaterial>();
  function part(name: string, ...travel: XYZ) {
    const g = new Group();
    g.name = name;
    g.userData.travel = travel;
    root.add(g);
    return g;
  }
  function put(g: Group, geo: BufferGeometry, c: number, x = 0, y = 0, z = 0) {
    const metal = [steel, zinc, iron, brass].includes(c);
    if (!material.has(c))
      material.set(
        c,
        new MeshStandardMaterial({
          color: c,
          metalness: metal ? 0.68 : 0.06,
          roughness: metal ? 0.33 : c === enamel ? 0.27 : 0.68,
          side: DoubleSide,
        }),
      );
    const m = new Mesh(geo, material.get(c));
    m.position.set(x, y, z);
    g.add(m);
    return m;
  }
  function box(g: Group, c: number, p: XYZ, w: number, h: number, d: number, r = 0) {
    return put(g, r ? new RoundedBoxGeometry(w, h, d, 2, r) : new BoxGeometry(w, h, d), c, ...p);
  }
  // X축을 중심으로 반지름이 달라지는 단면을 돌린다.
  function turn(g: Group, c: number, profile: number[][], segments = 48) {
    const mesh = put(
      g,
      new LatheGeometry(
        profile.map(([x, r]) => new Vector2(r, x)),
        segments,
      ),
      c,
    );
    mesh.rotation.z = -Math.PI / 2;
    return mesh;
  }
  function sleeve(g: Group, c: number, x: number, len: number, r: number, bore = 0) {
    const a = x - len / 2,
      b = x + len / 2,
      k = Math.min(1.2, len / 5, (r - bore) / 4);
    return turn(g, c, [
      [a, bore],
      [a, r - k],
      [a + k, r],
      [b - k, r],
      [b, r - k],
      [b, bore],
      [a, bore],
    ]);
  }
  function tube(g: Group, c: number, pts: Vector3[], r: number) {
    return put(g, new TubeGeometry(new CatmullRomCurve3(pts), pts.length, r, 8), c);
  }
  function plate(g: Group, c: number, outline: number[][], holes: number[][], depth: number, z: number) {
    const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
    for (const [x, y, r] of holes) {
      const h = new Path();
      h.absarc(x, y, r, 0, tau, true);
      shape.holes.push(h);
    }
    return put(
      g,
      new ExtrudeGeometry(shape, { depth, bevelThickness: 0.55, bevelSize: 0.5, bevelSegments: 2, curveSegments: 12 }),
      c,
      0,
      0,
      z,
    );
  }
  if (kind === "lateral") {
    // yr8d.py lateral_109 · lateral_110 (실물 사진): 왼쪽 끝이 센터케이스에 꽂히고, 부츠 - 이송 블록 - 부츠, 오른쪽 끝을 각관 위의 베어링이 받친다.
    const spindle = part("횡이송축 · 이송나사", 0, 0, 0);
    sleeve(spindle, steel, 0, 640, 15);
    sleeve(spindle, zinc, -322, 26, 19, 14);
    sleeve(spindle, zinc, 335, 32, 11);
    for (const sign of [-1, 1]) {
      const trace = Array.from({ length: 401 }, (_, i) => {
        const a = ((10 * tau * i) / 400) * sign;
        return new Vector3(-250 + i * 1.25, 13.6 * Math.sin(a), 13.6 * Math.cos(a));
      });
      tube(spindle, iron, trace, 2.2);
    }
    const carriage = part("이송 블록", 0, 120, 0);
    sleeve(carriage, steel, 0, 74, 34, 21);
    for (const s of [-1, 1]) sleeve(carriage, brass, s * 28, 16, 21, 15.6);
    box(carriage, steel, [0, 50, 0], 42, 44, 42, 6);
    box(carriage, steel, [0, -38, 26], 34, 40, 22, 5);
    const stud = part("묘탑재대로 이어지는 볼트", 140, 150, 0);
    for (const [x, len, r] of [[0, 104, 8], [-22, 10, 13], [26, 12, 13], [44, 12, 13]]) sleeve(stud, zinc, x, len, r).position.set(0, -54, 34);
    const boots = [part("부츠 (센터케이스 쪽)", 0, -100, 0), part("부츠 (오른쪽 끝)", 0, -100, 0)],
      clamps = part("클램프 4개", 0, -175, 0);
    boots.forEach((boot, k) => {
      const from = k ? 40 : -308,
        out: number[][] = [[from, 25], [from, 29], [from + 16, 29]];
      for (let i = 0; i < 21; i++) out.push([from + 18 + i * 11, 24], [from + 22 + i * 11, 31], [from + 25 + i * 11, 31]);
      turn(boot, rubber, [...out, [from + 252, 29], [from + 268, 29], [from + 268, 25], [from, 25]]);
      for (const x of [from + 8, from + 260]) {
        sleeve(clamps, zinc, x, 10, 31, 29.2);
        box(clamps, zinc, [x, 36, 0], 12, 11, 20, 2);
      }
    });
    const bearing = part("볼베어링 · 오일시일", 90, 0, 0),
      holder = part("베어링홀더", 190, 0, 0);
    sleeve(bearing, steel, 332, 11, 16, 13.4);
    sleeve(bearing, zinc, 332, 11, 11.8, 9);
    sleeve(bearing, rubber, 321, 7, 16, 11);
    sleeve(holder, steel, 330, 38, 26, 16.4);
    box(holder, steel, [330, -34, -14], 24, 34, 26, 4);
    box(holder, steel, [330, -54, -26], 92, 14, 40, 4);
    for (const s of [-1, 1]) put(holder, new CylinderGeometry(8, 8, 8, 6), zinc, 330 + s * 34, -43, -26);
  } else if (kind === "cleaner") {
    // jdreal.py air_cleaner의 원통형 케이스. 여과지와 내부 안전필터는 구조 예시.
    const body = part("에어클리너 본체", -160, 0, 0);
    turn(body, rubber, [
      [-228, 37],
      [-228, 44],
      [-170, 44],
      [-160, 73],
      [-144, 90],
      [99, 90],
      [104, 96],
      [116, 96],
      [116, 85],
      [-141, 85],
      [-160, 40],
      [-228, 37],
    ]);
    for (const x of [-110, -60, -10, 40]) sleeve(body, rubber, x, 5, 93, 89);
    sleeve(body, steel, -212, 10, 46, 43);
    put(body, new CylinderGeometry(41, 41, 65, 40, 1, true), rubber, -85, 106, 0);
    put(body, new TorusGeometry(41, 3, 8, 40), iron, -85, 138, 0).rotation.x = Math.PI / 2;
    for (let i = 0; i < 4; i++) {
      const a = (i * tau) / 4 + 0.5;
      box(body, zinc, [107, 97 * Math.cos(a), 97 * Math.sin(a)], 41, 5, 15, 2).rotation.x = a;
    }
    function cartridge(g: Group, r: number, a: number, b: number, count: number, cap: number) {
      const pos: number[] = [];
      for (let i = 0; i <= count * 2; i++) {
        const t = (Math.PI * i) / count,
          rr = r - (i % 2 ? 8 : 0);
        for (const x of [a, b]) pos.push(x, rr * Math.sin(t), rr * Math.cos(t));
      }
      const geo = new BufferGeometry(),
        idx: number[] = [];
      for (let i = 0; i < count * 4; i += 2) idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      geo.setIndex(idx);
      geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      put(g, geo, 0xe4cd94);
      sleeve(g, iron, (a + b) / 2, b - a, r - 8, r - 10);
      sleeve(g, cap, a, 15, r + 3, r - 11);
      sleeve(g, cap, b, 14, r + 3);
      sleeve(g, cap, b + 7, 4, r * 0.55);
    }
    cartridge(part("주 필터 · 여과지", 134, 0, 0), 72, -124, 133, 88, 0x315f43);
    cartridge(part("안전 필터", 0, -170, 0), 44, -126, 102, 54, 0xca6428);
    const lid = part("덮개 · 배진 밸브", 309, 0, 0);
    turn(lid, rubber, [
      [117, 85],
      [117, 93],
      [167, 93],
      [179, 85],
      [181, 0],
      [175, 0],
      [171, 83],
      [165, 86],
      [117, 85],
    ]);
    for (let i = 0; i < 8; i++) {
      const t = (i * tau) / 8;
      box(lid, rubber, [182, 47 * Math.cos(t), 47 * Math.sin(t)], 5, 68, 5, 2).rotation.x = t;
    }
    put(lid, new CylinderGeometry(23, 10, 45, 24), rubber, 142, -110, 0);
    box(lid, rubber, [142, -133, 0], 28, 7, 9, 3);
    const seal = part("밀봉 링", 241, 0, 0);
    put(seal, new TorusGeometry(88, 3, 10, 64), iron, 116, 0, 0).rotation.y = Math.PI / 2;
  } else {
    // YH6140 / YH7140 Fig.70 (우). 운전석에서 오른쪽, 사진에서 정면 왼쪽.
    const board = part("1 · 분초판", -58, 80, 0);
    const positions: number[] = [],
      idx: number[] = [];
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      for (let j = 0; j <= 12; j++) {
        const q = j / 6 - 1;
        positions.push(
          -364 + 424 * t - 32 * q * q * t ** 4,
          -45 + 210 * t ** 1.72 + 35 * (1 - q * q) * Math.sin(Math.PI * t),
          q * (2 + 73 * t ** 0.85) + 40 * t * t,
        );
        const k = i * 13 + j;
        if (i && j) idx.push(k - 14, k - 13, k, k - 14, k, k - 1);
      }
    }
    const skin = new BufferGeometry();
    skin.setIndex(idx);
    skin.setAttribute("position", new Float32BufferAttribute(positions, 3));
    skin.computeVertexNormals();
    put(board, skin, enamel);
    for (const j of [0, 6, 12])
      tube(
        board,
        enamel,
        Array.from({ length: 33 }, (_, i) => new Vector3().fromArray(positions, (13 * i + j) * 3)),
        j === 6 ? 4 : 2,
      );
    plate(
      board,
      enamel,
      [
        [-345, -43],
        [-105, -55],
        [-37, 57],
        [-160, 24],
      ],
      [
        [-123, -15, 5],
        [-85, 4, 5],
      ],
      4,
      0,
    );
    const hitch = part("4 · 우측 히치", 0, -96, 0);
    tube(
      hitch,
      enamel,
      [
        [-133, -22, -13],
        [0, -44, -13],
        [145, -44, 1],
        [256, -44, 30],
      ].map((v) => new Vector3(...v)),
      17,
    );
    plate(
      hitch,
      enamel,
      [
        [-150, -28],
        [-149, 4],
        [-88, 32],
        [-55, 20],
        [-45, -30],
      ],
      [
        [-123, -15, 5],
        [-85, 4, 5],
        [-129, 1, 4],
        [-103, 11, 4],
      ],
      5,
      -8,
    );
    box(hitch, enamel, [202, -62, 18], 165, 6, 62, 2);
    for (const z of [-11, 47]) box(hitch, enamel, [202, -52, z], 165, 22, 5, 1);
    for (const x of [124, 211]) box(hitch, iron, [x, -16, -26], 21, 65, 6, 2);
    const stay = part("2 · 스프링 홀더 스테이", 36, 18, -85);
    plate(
      stay,
      iron,
      [
        [-67, 12],
        [60, 12],
        [80, -6],
        [235, -6],
        [235, 29],
        [61, 29],
        [36, 52],
        [-67, 45],
      ],
      [
        [0, 36, 6],
        [38, 33, 5],
        [124, 12, 5],
        [211, 12, 5],
      ],
      4,
      -22,
    );
    const cover = part("3 · 스프링 커버", 45, 96, -65);
    box(cover, enamel, [165, 33, -10], 139, 5, 39, 2);
    box(cover, enamel, [165, 23, 8], 139, 20, 4, 1);
    const bolts = part("5–11 · 체결 부품", 0, 0, 81);
    for (const [x, y] of [
      [-123, -15],
      [-85, 4],
      [124, 12],
      [211, 12],
    ]) {
      put(bolts, new CylinderGeometry(4, 4, 35, 16), steel, x, y, -6).rotation.x = Math.PI / 2;
      put(bolts, new CylinderGeometry(7, 7, 6, 6), zinc, x, y, 13).rotation.x = Math.PI / 2;
    }
    for (const x of [151, 199, 254]) {
      put(bolts, new CylinderGeometry(5, 5, x === 199 ? 70 : 25, 16), steel, x, -43, 18);
      put(bolts, new CylinderGeometry(9, 9, 7, 6), zinc, x, -27, 18);
      put(bolts, new TorusGeometry(8, 2, 8, 24), iron, x, -33, 18).rotation.x = Math.PI / 2;
    }
  }
  return root;
}
