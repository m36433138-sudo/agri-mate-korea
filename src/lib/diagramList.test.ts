import { describe, expect, it } from "vitest";
import { decodeDiagramList, idSum, isDiagramList, isWhole, mergeDiagramList, sameDiagramList, sinceOf, type DiagramListData } from "./diagramList";

const id = (n: number) => `${n.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
const book = (model: string, kind = "diagram") => [model, null, kind, "얀마", null, null, null];
type Row = { n: number; title?: string; sort?: number; made?: number; book?: number };
function list(rows: Row[], books = [book("기종A"), book("기종B")], whole = rows, at = 1_000_000_000_000): DiagramListData {
  const ids = whole.map((r) => id(r.n));
  return { at, n: ids.length, sum: idSum(ids), books, id: rows.map((r) => id(r.n)), title: rows.map((r) => r.title ?? `그림 ${r.n}`), path: rows.map((r) => `p/${r.n}.webp`), sort: rows.map((r) => r.sort ?? r.n), made: rows.map((r) => r.made ?? 0), book: rows.map((r) => r.book ?? 0) };
}

describe("부품 도면 목록 받기", () => {
  it("칸별 배열을 도면으로 푼다", () => {
    const [a, b] = decodeDiagramList(list([{ n: 1 }, { n: 2, book: 1, made: 1500 }]));
    expect(a).toMatchObject({ id: id(1), title: "그림 1", image_path: "p/1.webp", model_name: "기종A", kind: "diagram", manufacturer: "얀마" });
    expect(b).toMatchObject({ model_name: "기종B", created_at: "1970-01-01T00:00:01.500Z" });
  });
  it("그 사이 바뀐 도면은 바꾸고 새 도면은 제자리에 넣는다", () => {
    const base = list([{ n: 1 }, { n: 2 }, { n: 4 }]);
    const all = [{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4 }];
    const merged = mergeDiagramList(base, list([{ n: 2, title: "고친 이름", book: 0 }, { n: 3, book: 1 }], [book("기종B"), book("새 기종")], all, 2_000_000_000_000))!;
    const rows = decodeDiagramList(merged);
    expect(rows.map((r) => r.title)).toEqual(["그림 1", "고친 이름", "그림 3", "그림 4"]);
    expect(rows.map((r) => r.model_name)).toEqual(["기종A", "기종B", "새 기종", "기종A"]);
    expect(merged.at).toBe(2_000_000_000_000);
    expect(sameDiagramList(base, merged)).toBe(false);
    expect(base.id).toHaveLength(3); // 저장해 둔 것은 건드리지 않는다
  });
  it("같은 쪽 순서면 나중에 올린 도면이 먼저다", () => {
    const base = list([{ n: 9, sort: 5, made: 100 }]);
    const merged = mergeDiagramList(base, list([{ n: 3, sort: 5, made: 200 }], undefined, [{ n: 9 }, { n: 3 }]))!;
    expect(merged.id).toEqual([id(3), id(9)]);
  });
  it("지워진 도면이 있거나 하나 지우고 하나 늘어 수가 같아도 전체를 다시 받게 한다", () => {
    const base = list([{ n: 1 }, { n: 2 }]);
    expect(mergeDiagramList(base, list([], [], [{ n: 1 }]))).toBeNull();
    expect(mergeDiagramList(base, list([], [], [{ n: 1 }, { n: 7 }]))).toBeNull();
    expect(mergeDiagramList(base, list([{ n: 7 }], undefined, [{ n: 1 }, { n: 7 }]))).toBeNull();
  });
  it("바뀐 게 없으면 같은 목록으로 보고, 겹쳐 받은 같은 도면도 그대로로 본다", () => {
    const base = list([{ n: 1 }, { n: 2 }]);
    const none = mergeDiagramList(base, list([], [], [{ n: 1 }, { n: 2 }]))!;
    expect(sameDiagramList(base, none)).toBe(true);
    expect(sameDiagramList(base, mergeDiagramList(base, list([{ n: 2 }], undefined, [{ n: 1 }, { n: 2 }]))!)).toBe(true);
  });
  it("10분 겹쳐 받고, 깨진 저장본은 쓰지 않는다", () => {
    const l = list([{ n: 1 }]);
    expect(new Date(sinceOf(l)).getTime()).toBe(l.at - 600_000);
    expect(isWhole(l)).toBe(true);
    expect(isDiagramList(l)).toBe(true);
    expect(isDiagramList({ ...l, title: [] })).toBe(false);
    expect(isDiagramList(undefined)).toBe(false);
    expect(isDiagramList([{ id: "예전 모양" }])).toBe(false);
  });
});
