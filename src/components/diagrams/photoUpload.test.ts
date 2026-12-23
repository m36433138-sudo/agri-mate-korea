import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as { title: string; model_name: string; sort_order: number }[], fail: false, added: [] as Record<string, unknown>[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ upload: async () => ({ error: null }) }) },
    from: () => {
      const q = { select: () => q, eq: () => q, order: () => q, limit: async () => (db.fail ? { data: null, error: new Error("끊김") } : { data: db.rows, error: null }), insert: async (r: Record<string, unknown>) => { db.added.push(r); return { error: null }; } };
      return q;
    },
  },
}));
vi.mock("@/hooks/useDiagrams", () => ({ DIAGRAM_BUCKET: "diagram-images" }));
vi.mock("@/lib/diagramThumb", () => ({ canvasJpeg: async () => new Blob(["x"]), thumbPath: (p: string) => `thumbs/${p}` }));

import { uploadPhotos } from "./photoUpload";

type Batch = Parameters<typeof uploadPhotos>[0];
const batch = (over: Partial<Batch> = {}): Batch => ({ files: [new File(["a"], "a.jpg"), new File(["b"], "b.jpg")], model: "YR8D", part: "엔진룸", manufacturer: "얀마", diagrams: [], ...over });

describe("실물 사진 올리기", () => {
  beforeEach(() => {
    db.rows = []; db.fail = false; db.added = [];
    vi.stubGlobal("createImageBitmap", async () => ({ width: 100, height: 80, close: () => undefined }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: () => undefined } as unknown as RenderingContext);
  });

  it("화면 목록이 옛 것이어도 방금 올린 사진 다음 번호로 이어진다", async () => {
    db.rows = [{ title: "YR8D 엔진룸 2", model_name: "YR8D", sort_order: 5 }, { title: "YR8D 엔진룸 1", model_name: "YR8D", sort_order: 4 }, { title: "YH1150 엔진룸 9", model_name: "YH1150", sort_order: 40 }];
    const r = await uploadPhotos(batch());
    expect(r.failed).toEqual([]);
    expect(db.added.map((x) => [x.title, x.sort_order, x.kind])).toEqual([["YR8D 엔진룸 3", 6, "photo"], ["YR8D 엔진룸 4", 7, "photo"]]);
  });

  it("최신 목록을 못 받으면 화면 목록으로 번호를 매긴다", async () => {
    db.fail = true;
    const old = [{ title: "YR8D 엔진룸 1", model_name: "YR8D", sort_order: 1, kind: "photo" }] as unknown as Batch["diagrams"];
    await uploadPhotos(batch({ diagrams: old }));
    expect(db.added.map((x) => [x.title, x.sort_order])).toEqual([["YR8D 엔진룸 2", 2], ["YR8D 엔진룸 3", 3]]);
  });
});
