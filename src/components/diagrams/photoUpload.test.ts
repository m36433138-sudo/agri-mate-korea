import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as { title: string; model_name: string; sort_order: number }[], fail: false, added: [] as Record<string, unknown>[], files: [] as string[], now: 0, most: 0 }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ upload: async (p: string) => { db.now++; db.most = Math.max(db.most, db.now); await new Promise((r) => setTimeout(r, 2)); db.now--; db.files.push(p); return { error: null }; } }) },
    from: () => {
      const q = { select: () => q, eq: () => q, order: () => q, limit: async () => (db.fail ? { data: null, error: new Error("끊김") } : { data: db.rows, error: null }), insert: async (r: Record<string, unknown>) => { db.added.push(r); return { error: null }; } };
      return q;
    },
  },
}));
vi.mock("@/hooks/useDiagrams", () => ({ DIAGRAM_BUCKET: "diagram-images" }));

import { fitEdge } from "./photoSizes";
import { uploadPhotos } from "./photoUpload";

type Batch = Parameters<typeof uploadPhotos>[0];
const batch = (over: Partial<Batch> = {}): Batch => ({ files: [new File(["a"], "a.jpg"), new File(["b"], "b.jpg")], model: "YR8D", part: "엔진룸", manufacturer: "얀마", diagrams: [], shrink: async () => ({ big: new Blob(["big"]), small: new Blob(["s"]) }), ...over });

describe("실물 사진 올리기", () => {
  beforeEach(() => {
    Object.assign(db, { rows: [], fail: false, added: [], files: [], now: 0, most: 0 });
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

  it("세 장까지 같이 보내도 이름과 순서는 고른 차례이고, 못 연 사진만 돌려준다", async () => {
    const files = Array.from({ length: 7 }, (_, i) => new File([`${i}`], `${i}.jpg`));
    const seen: string[] = [];
    const r = await uploadPhotos(batch({
      files,
      shrink: async (f) => {
        await new Promise((ok) => setTimeout(ok, f.name === "0.jpg" ? 15 : 1)); // 첫 장이 가장 늦게 준비된다
        if (f.name === "4.jpg") throw new Error("이 사진은 열 수 없어요");
        return { big: new Blob(["big"]), small: new Blob(["s"]) };
      },
    }), (f) => seen.push(f.name));
    expect(r.failed.map((x) => [x.file.name, x.reason])).toEqual([["4.jpg", "이 사진은 열 수 없어요"]]);
    const byId = new Map(db.added.map((x) => [x.id, x]));
    expect(r.ids.map((id) => byId.get(id)!.title)).toEqual([1, 2, 3, 4, 6, 7].map((n) => `YR8D 엔진룸 ${n}`));
    expect(r.ids.map((id) => byId.get(id)!.sort_order)).toEqual([1, 2, 3, 4, 6, 7]);
    expect([...seen].sort()).toEqual(files.map((f) => f.name));
    expect(db.most).toBeGreaterThan(2);
    expect(db.most).toBeLessThanOrEqual(6); // 세 장 × (큰 것 + 작은 것)
    for (const p of db.files.filter((x) => !x.startsWith("thumbs/"))) expect(db.files).toContain(`thumbs/${p}`);
  });
});

describe("사진 크기", () => {
  it("긴 변만 맞추고 작은 사진은 키우지 않는다", () => {
    expect(fitEdge(8160, 6120, 2400)).toEqual([2400, 1800]);
    expect(fitEdge(3060, 4080, 640)).toEqual([480, 640]);
    expect(fitEdge(500, 300, 640)).toEqual([500, 300]);
  });
});
