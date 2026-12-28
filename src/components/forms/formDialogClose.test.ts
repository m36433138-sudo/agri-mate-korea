import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));

/** 위쪽 막대에 「닫기 · 저장」이 있는 창은 기본 X 를 끈다. 겹치면 저장을 누르려다 창이 닫힌다 (2026-12-29 일정 올리기) */
describe("입력 창의 닫기 X", () => {
  it("FormDialogTopBar 를 쓰는 창은 기본 X 를 숨긴다", () => {
    const bad = files("src").flatMap((f) => {
      const s = readFileSync(f, "utf8");
      if (!s.includes("<FormDialogTopBar")) return [];
      return s.split("<DialogContent").slice(1).filter((part) => part.slice(0, 2500).split("</DialogContent>")[0].includes("<FormDialogTopBar") && !/hideClose|\[&>button/.test(part.split("<FormDialogTopBar")[0])).map(() => f);
    });
    expect(bad).toEqual([]);
  });
});
