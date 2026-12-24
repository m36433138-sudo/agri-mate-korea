/**
 * 이앙기(YR8D) 앞차축 3D 모형의 부품·묶음·분해 순서.
 * 그림 자체는 src/assets/models/front-axle.glb.gz (scripts/models/front_axle.py가 만든다)이고, 여기 key가 그 안의 이름이다.
 * 왼쪽 다리만 있고 오른쪽은 z를 뒤집어 그린다. 분해했을 때 늘어놓는 순서는 부품책의 선 순서 그대로다.
 */
import type { GroupSpec, Model3d, Part3d } from "./model3d";
import { MODEL_FILES } from "./modelFiles";

const SET = "새 번호는 케이스 4-1 · 앞차축 1-1 · 시일 3-1을 같이 바꿔야 해요";
export const AXLE_PARTS: Part3d[] = [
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

const AXLE_GROUPS: GroupSpec[] = [
  {
    key: "47", name: "기둥 · 케이스", hint: "너클아암, 기어케이스, 기어박스, 부시, 시일", fig: { L: "47", R: "48" }, per: "한쪽에", book: true, tipBack: true, dir: [1, 0.62, 1],
    lines: [{ axis: "y", gap: 16, order: ["47-10", "47-9", "47-6", "47-20", "47-5", "47-6b", "47-1", "47-16", "47-2", "47-7", "47-8", "47-19", "47-3"] }],
    with: {
      "47-24": { of: "47-5", by: [0, 46, 0] }, "47-11": { of: "47-1", by: [0, 26, 0] }, "47-23": { of: "47-1", by: [0, 40, 0] },
      "47-17": { of: "47-2", by: [0, 0, -30] }, "47-12": { of: "47-2", by: [0, 0, -44] }, "47-21": { of: "47-2", by: [0, 0, 50] },
      "47-13": { of: "47-3", by: [0, 34, 0] }, "47-18": { of: "47-3", by: [0, 0, 50] }, "47-4": { of: "47-3", by: [0, 0, 110] }, "47-22": { of: "47-3", by: [0, 0, 175] },
      "47-15": { of: "47-3", by: [0, 0, -18] }, "47-14": { of: "47-3", by: [0, 0, -46] },
    },
    ghost: [], tag: { tip: [-26, 120, 58], side: 1 },
  },
  {
    key: "50", name: "스프링 · 구동축", hint: "서스펜션 스프링, 앞구동축, 베벨기어, 베어링", fig: { L: "50", R: "50" }, per: "한쪽에",
    lines: [
      { axis: "y", gap: 14, side: 1, shift: [70, 0, -70], order: ["47-1", "50-5", "50-6", "50-7", "50-4", "50-13", "50-12", "50-9", "50-11", "50-2", "47-2"] },
      { axis: "y", gap: 22, side: -1, shift: [-105, 0, 105], order: ["50-1", "50-10", "50-8", "47-3", "50-3"] },
    ],
    ghost: ["47-1", "47-2", "47-3"], tag: { tip: [0, 262, 22], side: 1 },
  },
  {
    key: "49", name: "안쪽 기어 · 축", hint: "미션에서 오는 축, 베벨기어, 베어링, 칼러", fig: { L: "49", R: "49" }, per: "한쪽에",
    lines: [{ axis: "z", gap: 22, order: ["47-2", "49-1", "49-4", "49-2", "49-3", "30-2"] }],
    ghost: ["47-2"], tag: { tip: [0, 145, -170], side: -1 },
  },
  {
    key: "51", name: "바퀴 축", hint: "앞차축, 오일시일, 베어링, 큰 베벨기어", fig: { L: "51", R: "51" }, per: "한쪽에",
    lines: [{ axis: "z", gap: 24, order: ["51-1", "51-3", "47-4", "51-7", "51-5", "51-4", "51-2", "51-6", "47-3"] }],
    ghost: ["47-4", "47-3"], tag: { tip: [0, -205, 100], side: -1 },
  },
  {
    key: "63", name: "앞바퀴", hint: "전륜휠과 볼트 6개", fig: { L: "63", R: "63" }, per: "한쪽에",
    lines: [{ axis: "z", gap: 90, order: ["63-2", "63-1", "51-1"] }],
    ghost: ["51-1"],
  },
];

export const AXLE: Model3d = {
  id: "axle", path: "/diagrams/axle3d", file: MODEL_FILES.axle, model: "YR8D", title: "이앙기 앞차축", short: "앞차축", sideWord: "다리",
  parts: AXLE_PARTS, groups: AXLE_GROUPS,
  shells: ["47-1", "47-2", "47-3", "47-4", "47-5", "47-9", "49-2"],
  offSide: (mesh) => mesh.startsWith("63-"),
  mount: { z: 361, y: 111, tilt: -10 }, // 미션 가운데에서 다리 기둥까지(짐작)와, 도면에서 다리가 뒤로 기운 만큼
  sideDir: [-0.55, 0.3, 1],
  whole: { dir: [-1, 0.42, 0.95], hint: "자세히 볼 쪽 다리를 누르세요.", tag: { mesh: "47-5", tip: [0, 330, 0] }, ghost: "body" },
  about: "부품책과 실물 사진을 보고 만든 시험 모형이에요. 베어링·시일·볼트는 규격대로, 주물과 축은 도면의 비율대로 그려서 실제 치수와 다를 수 있어요.",
};
