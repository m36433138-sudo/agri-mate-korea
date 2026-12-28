import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { GUIDE_PICS, guidePicUrl, picsOf } from "@/lib/guidePics";
import { WORK_GUIDES } from "@/lib/workGuide";

const dir = resolve(process.cwd(), "public/guide/work");
const all = Object.entries(GUIDE_PICS);
const files = all.flatMap(([, pics]) => pics.map((p) => p.file));

describe("업무 길잡이 사진", () => {
  it("일감 id 가 모두 있는 일감이다", () => {
    const ids = new Set(WORK_GUIDES.map((g) => g.id));
    expect(all.map(([id]) => id).filter((id) => !ids.has(id))).toEqual([]);
    expect(picsOf("없는-일감")).toEqual([]);
    expect(picsOf(null)).toEqual([]);
  });

  it("번호는 일감마다 1부터 빠짐없이 이어지고, 한 장에 하나~넷, 설명이 있다", () => {
    for (const [id, pics] of all) {
      expect(pics.length, id).toBeGreaterThan(0);
      expect(pics.flatMap((p) => p.marks.map((m) => m.n)), id).toEqual(pics.flatMap((p) => p.marks).map((_, i) => i + 1));
      for (const p of pics) {
        expect(p.marks.length, p.file).toBeGreaterThanOrEqual(1);
        expect(p.marks.length, p.file).toBeLessThanOrEqual(4);
        expect(p.title.trim().length, p.file).toBeGreaterThan(1);
        for (const m of p.marks) expect(m.say.trim().length, `${p.file} ${m.n}`).toBeGreaterThan(3);
      }
    }
  });

  it("사진 파일이 다 있고 webp 이며 80KB 를 넘지 않는다", () => {
    for (const f of files) {
      const path = resolve(dir, f);
      expect(existsSync(path), f).toBe(true);
      expect(statSync(path).size, f).toBeLessThanOrEqual(80 * 1024);
      expect(readFileSync(path).subarray(8, 12).toString("latin1"), f).toBe("WEBP");
    }
    expect(guidePicUrl("a-1.webp")).toBe("/guide/work/a-1.webp");
  });

  it("같은 사진을 두 번 쓰지 않고, 안 쓰는 사진이 없다", () => {
    expect(new Set(files).size).toBe(files.length);
    expect(readdirSync(dir).filter((f) => !files.includes(f))).toEqual([]);
  });
});
