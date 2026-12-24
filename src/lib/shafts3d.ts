/**
 * 이앙기(YR8D) 구동축(하부 축과 시일) 3D 모형의 부품·묶음·분해 순서.
 * 그림 자체는 src/assets/models/shafts.glb.gz (scripts/models/shafts.py가 만든다)이고, 여기 key가 그 안의 이름이다.
 * 왼쪽(뒷바퀴로 가는 축)과 오른쪽(식부부로 가는 축)은 서로 다른 축이라 뒤집지 않고 제자리에 한 번씩만 있다: 묶음마다 fig가 한쪽만 적혀 있다.
 * 분해했을 때 늘어놓는 순서는 부품책의 선 순서 그대로다 (앞이 왼쪽 위, 뒤가 오른쪽 아래).
 */
import type { GroupSpec, Model3d, Part3d } from "./model3d";
import { MODEL_FILES } from "./modelFiles";

const SHAFT_PARTS: Part3d[] = [
  { key: "32-6", group: "32", no: "6", code: "24421-306210", name: "오일시일 TC30·62·10", qty: 1, size: "규격", note: "뒤차축 쪽 Fig.55의 8번과 같은 시일이에요" },
  { key: "32-4", group: "32", no: "4", code: "22252-000621", name: "스냅링 62", qty: 1, size: "규격" },
  { key: "32-5", group: "32", no: "5", code: "24101-062064", name: "볼베어링 6206", qty: 2, size: "규격" },
  { key: "32-2", group: "32", no: "2", code: "1C7230-14300", name: "후방출력축", qty: 1, size: "비율" },
  { key: "32-1", group: "32", no: "1", code: "1C7230-14110", name: "베벨기어 19T", qty: 1, size: "비율" },
  { key: "32-3", group: "32", no: "3", code: "22242-000250", name: "스냅링 25", qty: 1, size: "규격" },

  { key: "54-1", group: "54", no: "1", code: "1C7240-23080", name: "후방입력축", qty: 1, size: "비율" },
  { key: "54-2", group: "54", no: "2", code: "1C7230-23160", name: "조인트 22G", qty: 2, size: "비율" },
  { key: "54-4", group: "54", no: "4", code: "22487-060350", name: "핀 6X35", qty: 2, size: "규격" },
  { key: "54-3", group: "54", no: "3", code: "22417-160160", name: "분할핀 1.6X16", qty: 2, size: "규격" },
  { key: "54-5", group: "54", no: "5", code: "24761-010000", name: "그리스니플 M6", qty: 2, size: "비율" },

  { key: "55-8", group: "55", no: "8", code: "24421-306210", name: "오일시일 TC30·62·10", qty: 1, size: "규격", note: "미션 쪽 Fig.32의 6번과 같은 시일이에요" },
  { key: "55-6", group: "55", no: "6", code: "22252-000621", name: "스냅링 62", qty: 1, size: "규격" },
  { key: "55-7", group: "55", no: "7", code: "24101-062064", name: "볼베어링 6206", qty: 1, size: "규격" },
  { key: "55-1", group: "55", no: "1", code: "1C7230-23150", name: "베벨축", qty: 1, size: "비율" },
  { key: "55-4", group: "55", no: "4", code: "1E8080-55240", name: "베어링", qty: 1, size: "비율" },
  { key: "55-2", group: "55", no: "2", code: "1C7200-23181", name: "기어 27T", qty: 1, size: "비율" },
  { key: "55-3", group: "55", no: "3", code: "1C7200-23190", name: "입력베벨 14T", qty: 1, size: "비율" },
  { key: "55-5", group: "55", no: "5", code: "22242-000220", name: "스냅링 22", qty: 1, size: "규격" },

  { key: "35-6", group: "35", no: "6", code: "24421-255210", name: "오일시일 TC25·52·10", qty: 1, size: "규격" },
  { key: "35-4", group: "35", no: "4", code: "22252-000521", name: "스냅링 52", qty: 1, size: "규격" },
  { key: "35-5", group: "35", no: "5", code: "24101-062054", name: "볼베어링 6205", qty: 2, size: "규격" },
  { key: "35-2", group: "35", no: "2", code: "1C7230-16210", name: "PTO 출력축", qty: 1, size: "비율" },
  { key: "35-1", group: "35", no: "1", code: "1C7230-16200", name: "베벨기어 20T", qty: 1, size: "비율" },
  { key: "35-3", group: "35", no: "3", code: "22242-000200", name: "스냅링 20", qty: 1, size: "규격" },

  { key: "67-2", group: "67", no: "2", code: "1C7240-27500", name: "PTO축 (십자조인트까지 한 벌)", qty: 1, size: "비율" },
  { key: "67-1", group: "67", no: "1", code: "1C7100-11180", name: "핀 6.5X30", qty: 1, size: "규격" },
  { key: "67-3", group: "67", no: "3", code: "1C6281-52310", name: "빠짐방지스냅핀 6", qty: 1, size: "비율" },

  { key: "64-28", group: "64", no: "28", code: "24421-203707", name: "오일시일 TC20·37·7", qty: 1, size: "규격" },
  { key: "64-3", group: "64", no: "3", code: "1C7200-26111", name: "PTO 케이스 F", qty: 1, size: "비율", note: "3-1은 1C7200-26112. 기대번호를 보고 고르세요" },
  { key: "64-25", group: "64", no: "25", code: "24101-060044", name: "볼베어링 6004", qty: 1, size: "규격" },
  { key: "64-15", group: "64", no: "15", code: "1C7230-26211", name: "입력축", qty: 1, size: "비율", note: "15-1은 1C7230-26212. 기대번호를 보고 고르세요" },
];

const SHAFT_GROUPS: GroupSpec[] = [
  {
    key: "32", name: "미션 쪽", hint: "오일시일 30·62·10, 베어링, 후방출력축", fig: { L: "32", R: "" }, per: "한 대에", book: true,
    lines: [{ axis: "x", gap: 20, order: ["54-2", "32-6", "32-4", "32-5b", "32-2", "32-5", "32-1", "32-3"] }],
    ghost: ["54-2"], tag: { tip: [341, 631, 84], side: 1 },
  },
  {
    key: "54", name: "가운데 축", hint: "후방입력축, 조인트, 핀, 그리스니플", fig: { L: "54", R: "" }, per: "한 대에", book: true,
    lines: [{ axis: "x", gap: 36, order: ["55-1", "54-2b", "54-1", "54-2", "32-2"] }],
    with: {
      "54-4": { of: "54-2", by: [0, 46, 0], side: 1 }, "54-3": { of: "54-2", by: [0, -34, 0], side: -1 }, "54-5": { of: "54-2", by: [0, 0, 40], side: -1 },
      "54-4b": { of: "54-2b", by: [0, 46, 0] }, "54-3b": { of: "54-2b", by: [0, -34, 0] }, "54-5b": { of: "54-2b", by: [0, 0, 40] },
    },
    ghost: ["55-1", "32-2"], tag: { tip: [670, 588, 84], side: -1 },
  },
  {
    key: "55", name: "뒤차축 쪽", hint: "오일시일 30·62·10, 베어링, 베벨축, 기어", fig: { L: "55", R: "" }, per: "한 대에", book: true,
    lines: [{ axis: "x", gap: 20, order: ["55-5", "55-3", "55-2", "55-4", "55-1", "55-7", "55-6", "55-8", "54-2b"] }],
    ghost: ["54-2b"], tag: { tip: [1031, 631, 84], side: 1 },
  },
  {
    key: "35", name: "미션 쪽", hint: "오일시일 25·52·10, 베어링, PTO 출력축", fig: { L: "", R: "35" }, per: "한 대에", book: true,
    lines: [{ axis: "x", gap: 18, order: ["67-2", "35-6", "35-4", "35-5b", "35-2", "35-5", "35-1", "35-3"] }],
    ghost: ["67-2"], tag: { tip: [320, 677, -139], side: 1 },
  },
  {
    key: "67", name: "가운데 축", hint: "PTO축(십자조인트 두 개), 핀, 빠짐방지스냅핀", fig: { L: "", R: "67" }, per: "한 대에", book: true,
    // PTO축은 한 벌이라 세 조각(앞 조인트 · 대롱 · 뒤 조인트)을 떼지 않고 겹친 만큼 붙여 놓는다
    lines: [{ axis: "x", gap: 40, order: ["64-15", "67-2c", "67-2b", "67-2", "35-2"], room: { "67-2c": -51, "67-2b": -51 } }],
    with: {
      "67-1": { of: "67-2", by: [0, 0, 50], side: 1 }, "67-3": { of: "67-2", by: [0, 0, -46], side: -1 },
    },
    ghost: ["64-15", "35-2"], tag: { tip: [620, 700, -153], side: -1 },
  },
  {
    key: "64", name: "P.T.O. 케이스 쪽", hint: "오일시일 20·37·7, 베어링, 입력축", fig: { L: "", R: "64" }, per: "한 대에", book: true,
    lines: [{ axis: "x", gap: 34, order: ["64-15", "64-25", "64-3", "64-28", "67-2c"] }],
    ghost: ["67-2c"], tag: { tip: [970, 825, -167], side: 1 },
  },
];

export const SHAFTS: Model3d = {
  id: "shafts", path: "/diagrams/shafts3d", file: MODEL_FILES.shafts, model: "YR8D", title: "이앙기 구동축 · 시일", short: "구동축 · 시일", sideWord: "축",
  sideNames: { L: "왼쪽 뒷바퀴 축", R: "오른쪽 식부 축" },
  parts: SHAFT_PARTS, groups: SHAFT_GROUPS,
  shells: ["64-3"],
  mount: { z: 0, y: 0, tilt: 0 },
  sideDir: [-0.35, 0.42, 1], sideAcross: "y",
  whole: {
    // 기계 뒤에 서서 내려다본 모습: 위가 앞, 왼쪽이 왼쪽. 긴 축이 휴대폰 화면의 긴 쪽으로 놓이고 양옆이 비어 이름표를 놓기 좋다
    dir: [0.62, 1, 0.001], hint: "뒤에서 내려다본 모습이에요. 볼 축이나 시일을 누르세요.",
    tag: { mesh: "54-1", tip: [670, 600, 96], right: { mesh: "67-2b", tip: [620, 713, -166] } }, ghost: "body",
    frame: { min: [205, 520, -235], max: [1190, 740, 170] }, across: "x",
    marks: [{ key: "32-6", text: "시일 30·62·10", side: -1 }, { key: "55-8", text: "시일 30·62·10", side: -1 }, { key: "35-6", text: "시일 25·52·10", side: -1 }, { key: "64-28", text: "시일 20·37·7", side: -1 }],
    names: [{ text: "미션 (앞)", tip: [220, 754, 0] }, { text: "연결관", tip: [660, 638, 0] }, { text: "뒤차축", tip: [1118, 684, -70] }, { text: "P.T.O. 케이스", tip: [1038, 815, -205] }],
    quick: { title: "오일시일 바로 찾기", keys: ["32-6", "55-8", "35-6", "64-28"] },
  },
  about: "부품책과 실물 사진을 보고 만든 시험 모형이에요. 시일·베어링·스냅링은 규격대로, 축과 케이스는 도면의 비율대로 그려서 실제 치수와 다를 수 있어요.",
};
