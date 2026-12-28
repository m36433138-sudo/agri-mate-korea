import { describe, expect, it } from "vitest";
import { ALL_MACHINES } from "./machine3d";
import type { BookDoc } from "./knowledge";
import { NOTE_BOOKS, bodyLines, bookOfModels, booksWith, mainBook, docOfBook, findNotes, kindCounts, splitHits, modelsIn, nameKey, noteTitle, noteCodes, notesFor, type ServiceNote } from "./serviceNotes";
import { areasOfNotes, boardMachine, byUnit, inArea, placesOfFigs, placesOfSheet, sheetIndex, sheetsOfNote } from "./servicePlaces";
import { YT470_FIGS } from "./yt470Places";

const note = (over: Partial<ServiceNote>): ServiceNote => ({
  id: over.title ?? "가", book: "yh6115", page_label: "1-1", page_no: 3, kind: "점검", title: "가", body: "", places: [], models: ["YH6115", "YH7115"], also: ["YH6140", "YH7140"], part_codes: [], sort: 0, updated_by_name: null, ...over,
});
const titles = (n: { title: string }[]) => n.map((x) => x.title);

describe("정비 자료 고르기", () => {
  const notes = [
    note({ title: "묶음 전체", places: ["valve"], sort: 1 }),
    note({ title: "그 도면 자리", places: ["valve:255"], sort: 2 }),
    note({ title: "시험가스켓 조각", places: ["valve"], body: "시험 스트레이너를 뺀다", sort: 3 }),
    note({ title: "부품번호", part_codes: ["AAA111-00010"], sort: 9 }),
    note({ title: "다른 자리", places: ["engine"], sort: 0 }),
  ];
  const spot = { places: ["valve", "valve:255"], models: ["YH6115", "YH7115"] };

  it("부품번호 → 부품 이름 → 그 도면 자리 → 묶음 순으로 나온다", () => {
    const got = notesFor(notes, { ...spot, codes: ["aaa111-00010-YNK"], name: "스트레이너" });
    expect(titles(got)).toEqual(["부품번호", "시험가스켓 조각", "그 도면 자리", "묶음 전체"]);
    expect(got[0]).toMatchObject({ why: "part", code: "AAA111-00010", from: null });
  });

  it("다른 모델이면 배치가 같은 것만 「○○ 책 기준」으로, 부품번호가 같으면 어느 기종에서든", () => {
    expect(notesFor(notes, { ...spot, models: ["YH6140", "YH7140"] }).map((n) => n.from)).toEqual(["YH6115·YH7115", "YH6115·YH7115", "YH6115·YH7115"]);
    expect(notesFor(notes, { ...spot, models: ["YH1150"] })).toEqual([]);
    expect(titles(notesFor(notes, { ...spot, models: ["YH1150"], codes: ["AAA111-00010"] }))).toEqual(["부품번호"]);
    // 같은 자리면 그 기계의 책이 먼저
    const own = note({ title: "내 책", book: "yh6140", models: ["YH6140", "YH7140"], also: [], places: ["valve"], sort: 99 });
    expect(titles(notesFor([...notes, own], { places: ["valve"], models: ["YH6140"] }))[0]).toBe("내 책");
  });

  it("도면 전체를 볼 때는 이 기계의 책이 먼저, 부품 하나를 볼 때는 그 번호의 자료가 먼저", () => {
    const own = note({ title: "내 책 자리", book: "yh470", models: ["YH470", "YH570"], also: [], places: ["valve"], sort: 50 });
    const at = { places: ["valve"], models: ["YH470", "YH570"] };
    expect(titles(notesFor([...notes, own], { ...at, codes: ["AAA111-00010", "BBB222-00020"] }))).toEqual(["내 책 자리", "부품번호"]);
    expect(titles(notesFor([...notes, own], { ...at, codes: ["AAA111-00010"] }))).toEqual(["부품번호", "내 책 자리"]);
  });

  it("어디에나 있는 이름으로는 고르지 않는다", () => {
    expect([nameKey("볼트"), nameKey("브래킷(좌)"), nameKey("축"), nameKey(null), nameKey("회전 센서(차속)")]).toEqual([null, null, null, null, "회전센서"]);
  });

  it("번호는 대문자로, -YNK와 -GM을 뗀 것까지 찾는다", () => {
    expect(noteCodes([" aaa111-00010-ynk", null, "BBB-1", "BBB-1"])).toEqual(["AAA111-00010-YNK", "AAA111-00010", "BBB-1"]);
  });

  it("「※」 줄은 우리가 덧붙인 말로 나눈다", () => {
    expect(bodyLines("책의 말\n\n※ 우리 말 ")).toEqual([{ text: "책의 말", ours: false }, { text: "우리 말", ours: true }]);
    expect(kindCounts([note({ kind: "배선" }), note({ kind: "주의" }), note({ kind: "배선" })])).toEqual([{ kind: "주의", n: 1 }, { kind: "배선", n: 2 }]);
  });
});

describe("정비 자료의 책과 자리", () => {
  const doc = (title: string, over: Partial<BookDoc> = {}) => ({ id: title, title, format: "book", status: "ready", source_name: null, ...over }) as BookDoc;

  it("지식베이스에 올린 기술매뉴얼을 이름으로 알아본다 (사용설명서와 다 안 올라온 책은 아니다)", () => {
    const docs = [doc("yh6140,7140-사용설명서.pdf"), doc("YH6115 YH7115_SERVICE MANUAL", { status: "uploading" }), doc("콤바인 책", { source_name: "YH6115 YH7115_SERVICE MANUAL.pdf" }), doc("yh6140_7140-기술 자료집")];
    expect([docOfBook("yh6115", docs)?.id, docOfBook("yh6140", docs)?.id, docOfBook("yh6115", undefined), docOfBook("없는책", docs)]).toEqual(["콤바인 책", "yh6140_7140-기술 자료집", null, null]);
    // YH470 콤바인 책과 YT470 트랙터 책은 번호가 같아도 다른 책이다
    const c470 = [doc("yt470 463 - 기술 다이제스트.pdf"), doc("YH470 YH570 사용설명서.pdf"), doc("YH460 YH470 YH570 YH590_SERVICE MANUAL.pdf"), doc("YH5101A_SERVICE MANUAL.pdf"), doc("YH5101 기술매뉴얼.pdf")];
    expect([docOfBook("yh470", c470)?.id, docOfBook("yh6115", c470), docOfBook("yt490", c470)]).toEqual(["YH460 YH470 YH570 YH590_SERVICE MANUAL.pdf", null, null]);
    const aw = [doc("aw6114 7114 - 사용설명서.pdf"), doc("yh6115 7115 - 기술 설명서.pdf"), doc("aw6114 7114 - 기술 설명서.pdf")];
    expect([docOfBook("aw6114", aw)?.id, docOfBook("yh6115", aw)?.id]).toEqual(["aw6114 7114 - 기술 설명서.pdf", "yh6115 7115 - 기술 설명서.pdf"]);
    // 트랙터: 다이제스트와 A 모델 자료집은 다른 책이다
    const yt = [doc("yt490,5101,5113- 사용 설명서.pdf"), doc("YT490A YT5101A YT5113A_SERVICE MANUAL.pdf"), doc("YT5113A_1.pdf"), doc("yt490,5101,5113- 기술 다이제스트 .pdf")];
    expect([docOfBook("yt490", yt)?.id, docOfBook("yt490a", yt)?.id]).toEqual(["yt490,5101,5113- 기술 다이제스트 .pdf", "YT5113A_1.pdf"]);
  });

  it("책 이름에서 모델을 나눈다", () => {
    expect([modelsIn("YH6140/7140"), modelsIn("YH6115 / YH7115"), modelsIn(null)]).toEqual([["YH6140", "YH7140"], ["YH6115", "YH7115"], []]);
  });

  it("책이 달라도 같은 부위의 도면은 같은 자리다", () => {
    const a = placesOfSheet({ title: "YH6115·YH7115 본체 Fig.255 유압밸브", model_name: "YH6115 / YH7115" }), b = placesOfSheet({ title: "YH6140·YH7140 Fig.254. 유압밸브", model_name: "YH6140 / YH7140" });
    expect(a.places).toEqual(["valve", "valve:255"]);
    expect(b.places).toEqual(a.places);
    expect([a.models, b.models]).toEqual([["YH6115", "YH7115"], ["YH6140", "YH7140"]]);
  });

  it("YH470 · YH570 책의 도면도 같은 자리 이름을 쓴다", () => {
    expect(placesOfSheet({ title: "YH470 / YH570 Fig.256. 유압밸브", model_name: "YH470 / YH570" })).toEqual({ places: ["valve", "valve:255"], models: ["YH470", "YH570"] });
  });

  it("3D 표가 없거나 배치가 다른 기종은 부품번호로만 찾는다", () => {
    expect(placesOfSheet({ title: "Fig.30 유압밸브", model_name: "YT5125" })).toEqual({ places: [], models: ["YT5125"] });
    expect(placesOfSheet({ title: "YH1150 Fig.38 유압밸브", model_name: "YH1150" }).places).toEqual([]);
  });

  it("트랙터도 책이 달라도 같은 자리: YT490 책과 AR 책, 엔진 책", () => {
    const base = ALL_MACHINES.find((m) => m.id === "yt490" && m.model.startsWith("YT490 "))!, ar = ALL_MACHINES.find((m) => m.id === "yt490" && m.model.startsWith("YT490AR"))!;
    const unit = (m: typeof base, key: string) => m.units.find((u) => u.key === key)!;
    for (const key of ["control", "hydpump", "sensor"]) expect(placesOfFigs(ar, [unit(ar, key).figs[0]]).places).toEqual(placesOfFigs(base, [unit(base, key).figs[0]]).places);
    expect(placesOfFigs(ar, [unit(ar, "control").figs[0]]).models).toEqual(["YT490AR", "YT5101AR", "YT5113AR"]);
    expect(placesOfSheet({ title: "YT490 엔진 Fig.19 엔진 ECU", model_name: "YT488 / YT490 / YT5101 / YT5113" }).places[0]).toBe("ecu");
  });

  it("YT470·463 도면은 3D 없이도 YT490과 같은 자리 이름을 쓰되, 모델은 섞이지 않는다", () => {
    const sheet = (n: number | string, model_name = "YT470 / YT463") => ({ title: `YT470 Fig.${n}. 시험`, model_name });
    const base = ALL_MACHINES.find((m) => m.id === "yt490" && m.model.startsWith("YT490 "))!;
    // 표의 모든 자리가 실제로 있는 그림이나 묶음이다
    for (const [fig, spot] of YT470_FIGS) {
      const at = placesOfSheet(sheet(fig));
      expect(at.models).toEqual(["YT470", "YT463"]);
      expect(at.places, `Fig.${fig}`).toEqual(spot.startsWith("=") ? [spot.slice(1)] : placesOfFigs(base, [spot]).places);
      expect(base.units.some((u) => u.key === at.places[0]), `Fig.${fig}`).toBe(true);
    }
    expect(placesOfSheet(sheet(165)).places).toEqual([]);
    expect(placesOfSheet(sheet(48, "YT357")).places).toEqual([]);
    const at = placesOfSheet(sheet(48)), n = (book: string, models: string[]) => note({ title: book, book, models, also: [], places: ["clutch"] });
    expect(titles(notesFor([n("yt490", ["YT490", "YT5101", "YT5113"]), n("yt470", ["YT470", "YT463"])], at))).toEqual(["yt470"]);
  });

  it("고른 기종의 정비 책을 찾는다 (AR 트랙터는 A 모델 책, 책이 없으면 없음)", () => {
    const of = (name: string) => bookOfModels([name]);
    expect(["YH6115 / YH7115", "YH6140/7140", "YH470 / YH570", "AW6114 / AW7114", "YT490 / YT5101 / YT5113", "YT490AR / YT5101AR / YT5113AR", "YT470 / YT463", "YH5101", "YR8D"].map(of))
      .toEqual(["yh6115", "yh6140", "yh470", "aw6114", "yt490", "yt490a", "yt470", null, null]);
  });

  it("사용설명서는 같은 기계의 본책과 한 묶음이다", () => {
    expect(booksWith("yh6140")).toEqual(["yh6140", "yh6140u"]);
    expect(booksWith("yh6115")).toEqual(["yh6115"]);
    expect(["yh6140u", "yh6140", "yt490"].map(mainBook)).toEqual(["yh6140", "yh6140", "yt490"]);
    // 딸린 책은 있는 본책을 가리키고, 두 책의 파일 이름이 서로 섞이지 않는다
    for (const b of Object.values(NOTE_BOOKS)) if (b.of) expect(NOTE_BOOKS[b.of].of).toBeUndefined();
    const hit = (name: string) => Object.keys(NOTE_BOOKS).filter((b) => NOTE_BOOKS[b].file.test(name));
    expect(hit("yh6140,7140-사용설명서")).toEqual(["yh6140u"]);
    expect(hit("yh6140_7140-기술자료집")).toEqual(["yh6140"]);
    expect(booksWith("yt490a")).toEqual(["yt490a", "yt490u"]);
    expect(["yt490,5101,5113- 사용 설명서", "YT490A·5101A·5113A 사용설명서", "yt470 463 - 기술 다이제스트", "YT490·5101·5113 기술 다이제스트", "YH460·470·570·590 기술매뉴얼"].map(hit))
      .toEqual([["yt490u"], ["yt490u"], ["yt470"], ["yt490"], ["yh470"]]);
  });

  it("「배선·정비」 탭: 자료를 부위로 나누고 그 자리의 도면을 찾는다", () => {
    const sheet = (title: string, model_name = "YH6140 / YH7140") => ({ title, model_name });
    const valve = sheet("YH6140 / YH7140 Fig.254. 유압밸브"), other = sheet("YH6140 / YH7140 Fig.138. 컨트롤러(탈곡)"), index = sheetIndex([valve, other]);
    expect(sheetsOfNote({ places: ["valve:255"] }, index)).toEqual([valve]);
    expect(sheetsOfNote({ places: ["valve"] }, index)).toEqual([valve]);
    expect(sheetsOfNote({ places: ["없는자리"] }, index)).toEqual([]);
    // 정비 책은 저마다 부위가 있는 3D 표를 가리킨다
    for (const book of Object.keys(NOTE_BOOKS)) {
      const key = book.startsWith("yt") ? "hydpump" : "valve", list = areasOfNotes(book, [{ places: [key, `${key}:1`] }, { places: ["없는자리"] }]);
      expect(list.map((x) => x.n), book).toEqual([1]);
      expect(inArea(book, { places: [key] }, list[0].area.key)).toBe(true);
      expect(inArea(book, { places: ["없는자리"] }, list[0].area.key)).toBe(false);
    }
  });

  it("「배선·정비」 탭: 부위 안에서는 묶음마다 모으고, 여러 묶음에 걸친 자료는 한 번만", () => {
    const notes = [{ n: 1, places: ["sensor"] }, { n: 2, places: ["valve:255", "sensor"] }, { n: 3, places: ["valve"] }], of = (x: { places: string[] }) => x.places;
    const no = (x: { places: string[] }) => notes.findIndex((n) => n === x) + 1;
    const areas = areasOfNotes("yh6115", notes).map((x) => x.area);
    const seen = areas.flatMap((a) => byUnit("yh6115", a.key, notes, of).flatMap((g) => g.items.map((x) => `${a.key}:${no(x)}`)));
    expect(new Set(seen).size).toBe(seen.length);
    for (const a of areas) expect(byUnit("yh6115", a.key, notes, of).every((g) => g.name && g.items.length)).toBe(true);
    expect(boardMachine("yh6140").model).toContain("YH6140");
    expect(boardMachine("yh6140u")).toBe(boardMachine("yh6140"));
    expect(boardMachine("yt490a").id).toBe(boardMachine("yt490").id);
  });

  it("예취부 3D에서 고른 그림도 전체의 자리로 이어진다", () => {
    const head = ALL_MACHINES.find((m) => m.id === "yh6115" && m.model.startsWith("YH6115"))!, whole = ALL_MACHINES.find((m) => m.id === "yh6115all" && m.model.startsWith("YH6115"))!;
    const fig = head.units.find((u) => whole.units.some((w) => w.figs.includes(u.figs[0])))!.figs[0];
    expect(placesOfFigs(head, [fig])).toEqual(placesOfFigs(whole, [fig]));
    expect(placesOfFigs(head, [fig]).places.length).toBeGreaterThan(0);
  });

  it("선 색이나 선 번호로 찾으면 그 줄이 같이 나온다", () => {
    const n = (title: string, body: string, part_codes: string[] = []) => ({ title, body, part_codes });
    const list = [
      n("가나모터 선 색", "· 모터 노랑(A01) · 빨강/흰(A02)\n※ 커플러는 두 개예요."),
      n("다라센서 선 색", "· 5V 빨강(B01)\n· 신호 흰(B02)", ["1A2345-67890"]),
      n("마바퓨즈", "· 가나모터 15A 빨강 / 흰(A02)"),
    ];
    const got = (q: string) => findNotes(list, q).map((x) => [x.note.title, x.line]);
    expect(got("빨강/흰")).toEqual([["가나모터 선 색", "모터 노랑(A01) · 빨강/흰(A02)"], ["마바퓨즈", "가나모터 15A 빨강 / 흰(A02)"]]);
    expect(got("a02 노랑")).toEqual([["가나모터 선 색", "모터 노랑(A01) · 빨강/흰(A02)"]]);
    // 한 줄에 다 있는 자료가 먼저, 여러 줄에 흩어진 자료는 뒤에
    expect(got("가나모터").map((x) => x[0])).toEqual(["가나모터 선 색", "마바퓨즈"]);
    expect(findNotes([list[2], list[0]], "가나모터").map((x) => x.note.title)).toEqual(["가나모터 선 색", "마바퓨즈"]);
    expect(got("흰 빨강").map((x) => x[1])).toEqual(["모터 노랑(A01) · 빨강/흰(A02)", "가나모터 15A 빨강 / 흰(A02)", null]);
    expect(got("커플러")).toEqual([["가나모터 선 색", "커플러는 두 개예요."]]);
    expect(got("1a2345")).toEqual([["다라센서 선 색", null]]);
    expect([got(""), got("  "), got("없는말")]).toEqual([[], [], []]);
  });

  it("찾은 말만 굵게, 제목 끝의 모델 이름은 뺀다", () => {
    expect(splitHits("모터 노랑(A01) · 빨강/흰(A02)", "a02 빨강/흰")).toEqual([
      { text: "모터 노랑(A01) · ", hit: false }, { text: "빨강/흰", hit: true }, { text: "(", hit: false }, { text: "A02", hit: true }, { text: ")", hit: false },
    ]);
    expect(splitHits("가 (나)", "(")).toEqual([{ text: "가 ", hit: false }, { text: "(", hit: true }, { text: "나)", hit: false }]);
    expect(splitHits("가나", " ")).toEqual([{ text: "가나", hit: false }]);
    expect(noteTitle({ title: "풍구모터 (YH6140 · YH7140)", models: ["YH6140", "YH7140"] })).toBe("풍구모터");
    expect(noteTitle({ title: "풍구모터 (앞)", models: ["YH6140", "YH7140"] })).toBe("풍구모터 (앞)");
  });
});
