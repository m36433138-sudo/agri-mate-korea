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
    // yr8d.py lateral_109 · lateral_110. 묘탑재대 가운데 이송나사와 양 끝 지지대.
    const spindle = part("횡이송축 · 이송나사", 0, 0, 0);
    sleeve(spindle, steel, 0, 660, 17);
    for (const sign of [-1, 1]) {
      sleeve(spindle, zinc, sign * 350, 40, 12);
      sleeve(spindle, iron, sign * 369, 2, 12.4, 10);
      const trace = Array.from({ length: 481 }, (_, i) => {
        const a = ((12 * tau * i) / 480) * sign;
        return new Vector3(-300 + i * 1.25, 15.2 * Math.sin(a), 15.2 * Math.cos(a));
      });
      tube(spindle, iron, trace, 2.3);
    }
    const carriage = part("이송 블록", 0, 105, 0);
    sleeve(carriage, iron, 0, 78, 32, 21);
    for (const s of [-1, 1]) sleeve(carriage, brass, s * 36, 8, 24, 17.6);
    box(carriage, iron, [0, 48, 0], 67, 48, 51, 5);
    box(carriage, steel, [0, 73, 0], 86, 9, 64, 3);
    for (const x of [-31, 31]) for (const z of [-20, 20]) put(carriage, new CylinderGeometry(6, 6, 6, 6), zinc, x, 80, z);
    const boot = part("주름 보호관", -32, -105, 5);
    const ribs = [
      [-317, 22],
      [-317, 26],
      [-305, 26],
    ];
    for (let i = 0; i < 19; i++) ribs.push([-303 + i * 13, 23], [-298 + i * 13, 30], [-295 + i * 13, 30]);
    turn(boot, rubber, [...ribs, [-50, 24], [-41, 24], [-41, 20], [-317, 20], [-317, 22]]);
    for (const x of [-311, -46]) sleeve(boot, steel, x, 6, x < -100 ? 27 : 25, x < -100 ? 26 : 24);
    const bearings = part("양끝 베어링", 0, -84, 0),
      mounts = part("지지대", 0, -132, 0);
    for (const s of [-1, 1]) {
      const x = s * 351;
      sleeve(bearings, steel, x, 22, 29, 24);
      sleeve(bearings, zinc, x, 23, 17, 12.2);
      sleeve(bearings, rubber, x, 19, 24, 17);
      const end = part(s < 0 ? "끝단 하우징 A" : "끝단 하우징 B", s * 90, 0, 0);
      sleeve(end, iron, x, 32, 39, 29.3);
      box(mounts, iron, [x, -41, 0], 34, 14, 94, 4);
      for (const z of [-38, 38]) put(mounts, new CylinderGeometry(6, 6, 7, 6), zinc, x, -31, z);
    }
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
