import { describe, expect, it } from "vitest";
import {
  bookRatio, classifyPage, cleanPagePath, cleanToc, etaText, groupOldFiles, inkRatio, isGarbled, joinPageText, markWords, mergeParts, missingPages, pageScale, pagePath,
  parsePart, pickPicture, rangesText, sameSource, splitCites, spreadAt, spreadLabel, tocIndexAt, turnTo, type BookDoc,
} from "./knowledge";

const doc = (o: Partial<BookDoc>): BookDoc => ({
  id: "d1", title: "정비서.pdf", format: "file", status: "ready", error_message: null, mime_type: "application/pdf", file_path: "a.pdf", file_size: 10,
  page_count: null, cover_path: null, chunk_count: 1, source_name: null, made_from: null, uploaded_by: null, created_at: "2026-09-01", pages_up: 0, pages_todo: 0,
  pages_failed: 0, pages_unindexed: 0, refused: false, ...o,
});

describe("쪽 글자", () => {
  it("줄을 살려 잇고 DB가 못 받는 글자는 뺀다", () => {
    expect(joinPageText([{ str: "클러치" }, { str: "  " }, { str: "조정", hasEOL: true }, { str: "\u0000유격\uD800 20mm" }])).toBe("클러치 조정\n유격 20mm");
    expect(joinPageText([{ str: "가😀나" }])).toBe("가😀나");
    expect(joinPageText([{ str: "가".repeat(30000) }])).toHaveLength(20000);
  });
  it("글자가 넉넉하면 그대로, 그림뿐이면 AI, 하얀 쪽은 빈 쪽", () => {
    const long = "엔진 오일 교환 주기와 방법 ".repeat(10).trim();
    expect(classifyPage(long, 0.05)).toEqual({ content: long, content_from: "pdf", read_state: "done" });
    expect(classifyPage("3-12", 0.05)).toEqual({ content: "3-12", content_from: "pdf", read_state: "todo" });
    expect(classifyPage("", 0.05)).toEqual({ content: "", content_from: "none", read_state: "todo" });
    expect(classifyPage("", 0)).toEqual({ content: "", content_from: "none", read_state: "blank" });
  });
  it("깨진 글자는 버리고 AI가 읽게 한다", () => {
    const bad = "\uE001\uE002\uE003가나".repeat(40);
    expect(isGarbled(bad)).toBe(true);
    expect(classifyPage(bad, 0.05)).toEqual({ content: "", content_from: "none", read_state: "todo" });
  });
  it("흰색이 아닌 점 비율", () => {
    expect(inkRatio([255, 255, 255, 255, 0, 0, 0, 255])).toBe(0.5);
    expect(inkRatio([])).toBe(0);
  });
  it("쪽 그림 크기는 긴 변 2000, 너무 넓은 쪽은 더 줄인다", () => {
    expect(pageScale(595, 842) * 842).toBeCloseTo(2000);
    const s = pageScale(100, 100, 9000);
    expect((100 * s) ** 2).toBeLessThanOrEqual(16_000_001);
  });
  it("쪽 파일 이름은 차례대로 정렬된다", () => expect(pagePath("d", 7, "webp")).toBe("books/d/p0007.webp"));
});

describe("예전에 나눠 올린 파일", () => {
  it("이름에서 쪽 범위를 읽는다", () => {
    expect(parsePart("TOTAL 솔루션 (p.26-50).pdf")).toEqual({ base: "TOTAL 솔루션", from: 26, to: 50 });
    expect(parsePart("기술 자료집.pdf")).toEqual({ base: "기술 자료집", from: 1, to: null });
  });
  it("나눈 파일은 한 권으로, 새 파일이 앞에 온다", () => {
    const docs = [
      doc({ id: "old", title: "책 (p.1-25).pdf", created_at: "2026-07-01" }),
      doc({ id: "n1", title: "책 (p.1-9).pdf", created_at: "2026-09-01" }),
      doc({ id: "n2", title: "책 (p.10-17).pdf", created_at: "2026-09-02" }),
      doc({ id: "one", title: "다른 책.pdf" }),
      doc({ id: "used", title: "쓴 파일.pdf" }),
      doc({ id: "b", format: "book", title: "쓴 책", made_from: ["used"] }),
    ];
    const g = groupOldFiles(docs);
    expect(g.map((x) => [x.title, x.parts.map((p) => p.id)])).toEqual([["책", ["n2", "n1", "old"]], ["다른 책", ["one"]]]);
  });
  it("아직 만드는 중인 책의 원래 파일은 남겨 둔다", () => {
    expect(groupOldFiles([doc({ id: "x" }), doc({ id: "b", format: "book", status: "uploading", made_from: ["x"] })])).toHaveLength(1);
  });
  it("겹친 쪽은 앞 파일 것만 쓰고 빠진 쪽을 알려 준다", () => {
    const r = mergeParts([{ from: 3, pages: 2 }, { from: 1, pages: 3 }, { from: 7, pages: 1 }]);
    expect(r.pages).toEqual([
      { page: 1, part: 1, local: 1 }, { page: 2, part: 1, local: 2 }, { page: 3, part: 0, local: 1 }, { page: 4, part: 0, local: 2 }, { page: 5, part: 2, local: 1 },
    ]);
    expect(rangesText(r.missing)).toBe("5–6쪽");
  });
});

describe("이어 올리기", () => {
  it("이름과 크기가 같은 책을 찾고, 덜 올라간 책을 먼저 고른다", () => {
    const a = doc({ id: "a", format: "book", source_name: "f.pdf", file_size: 5 });
    const b = doc({ id: "b", format: "book", source_name: "f.pdf", file_size: 5, status: "uploading" });
    expect(sameSource([a, b], "f.pdf", 5)?.id).toBe("b");
    expect(sameSource([a, b], "f.pdf", 6)).toBeNull();
    expect(missingPages(5, [1, 2, 4])).toEqual([3, 5]);
  });
  it("남은 시간", () => {
    expect(etaText(2, 100, 1000)).toBeNull();
    expect(etaText(10, 100, 10_000)).toBe("약 2분 남음");
    expect(etaText(90, 100, 10_000)).toBe("1분 안쪽 남음");
  });
});

describe("책 넘기기", () => {
  it("두 쪽 보기: 표지는 혼자, 그다음은 짝수 쪽이 왼쪽", () => {
    expect(spreadAt(1, 6, true)).toEqual([null, 1]);
    expect(spreadAt(3, 6, true)).toEqual([2, 3]);
    expect(spreadAt(6, 6, true)).toEqual([6, null]);
    expect(spreadAt(3, 6, false)).toEqual([null, 3]);
    expect(spreadLabel([2, 3])).toBe("2–3");
  });
  it("앞뒤로 넘기면 빠지는 쪽 없이 처음과 끝에서 멈춘다", () => {
    for (const count of [1, 2, 5, 6]) for (const double of [true, false]) {
      const seen: number[] = [];
      let p: number | null = 1;
      while (p) { seen.push(...spreadAt(p, count, double).filter((x): x is number => !!x)); p = turnTo(p, count, double, 1); }
      expect(seen).toEqual(Array.from({ length: count }, (_, i) => i + 1));
      const back: number[] = [];
      p = count;
      while (p) { back.unshift(...spreadAt(p, count, double).filter((x): x is number => !!x)); p = turnTo(p, count, double, -1); }
      expect(back).toEqual(seen);
    }
  });
  it("가로 쪽이 몇 장 섞여도 책 모양은 세로", () => {
    expect(bookRatio([{ w: 1413, h: 2000 }, { w: 2000, h: 1413 }, { w: 1413, h: 2000 }])).toBeCloseTo(0.7065);
    expect(bookRatio([])).toBe(0.707);
  });
  it("목차", () => {
    const toc = cleanToc([{ title: " 1장 ", page: 1 }, { title: "2장", page: 5, depth: 9 }, { title: "", page: 2 }, { title: "밖", page: 99 }, null], 10);
    expect(toc).toEqual([{ title: "1장", page: 1, depth: 0 }, { title: "2장", page: 5, depth: 4 }]);
    expect(tocIndexAt(toc, 4)).toBe(0);
    expect(tocIndexAt(toc, 5)).toBe(1);
    expect(cleanToc("x", 3)).toEqual([]);
  });
});

describe("답변 속 자료", () => {
  const s = [{ n: 1, id: "a", title: "책", page: 3 }, { n: 2, id: "b", title: "다른 책", page: null }];
  it("[자료 N]만 눌러 볼 수 있게 바꾼다", () => {
    expect(splitCites("유격은 20mm예요 [자료 1].", s)).toEqual(["유격은 20mm예요 ", s[0], "."]);
    expect(splitCites("둘 다 [자료 1, 자료 2]", s)).toEqual(["둘 다 ", s[0], s[1]]);
    expect(splitCites("[자료 1: 책 3쪽] 참고", s)).toEqual([s[0], " 참고"]);
    expect(splitCites("없는 번호 [자료 9]", s)).toEqual(["없는 번호 [자료 9]"]);
    expect(splitCites("그대로", undefined)).toEqual(["그대로"]);
  });
  it("찾은 낱말 자리는 띄어쓰기를 무시한다", () => {
    expect(markWords("페달 조 정 방법", "조정")).toEqual([[3, 6]]);
    expect(markWords("클러치 클러치판", "클러치 클러치판")).toEqual([[0, 3], [4, 8]]);
  });
});

describe("선명하게 다시 그린 쪽", () => {
  const p = { image_path: pagePath("d1", 58, "webp"), clean_path: cleanPagePath("d1", 58) };
  const urls = new Map([[p.image_path, "scan"], [p.clean_path, "clean"]]);
  it("선명한 그림이 먼저, 원본을 누르면 스캔한 그대로", () => {
    expect(p.clean_path).not.toBe(p.image_path);
    expect(pickPicture(p, urls)).toBe("clean");
    expect(pickPicture(p, urls, true)).toBe("scan");
  });
  it("선명한 그림이 없거나 못 받으면 스캔한 그림", () => {
    expect(pickPicture({ ...p, clean_path: null }, urls)).toBe("scan");
    expect(pickPicture(p, new Map([[p.image_path, "scan"]]))).toBe("scan");
    expect(pickPicture(p, new Map())).toBeUndefined();
  });
});
