import { describe, expect, it } from "vitest";
import { inflateRawSync } from "node:zlib";
import * as XLSX from "xlsx";
import { YANMAR_HEAD, checkRows, codeKind, columnsLabel, readYanmarRow, splitRows, whyLeftOut, yanmarFileName, yanmarFiles, yanmarWorkbook, type YanmarRow } from "./yanmarAdjust";
import { crc32, makeZip } from "./zip";

const row = (code: string, over: Partial<YanmarRow> = {}): YanmarRow => ({ code, name: "볼트", nameEn: "BOLT", price: 1200, qty: 3, main: "Q1-4", sub: null, ...over });
const read = (data: Uint8Array) => { const wb = XLSX.read(data, { type: "array", cellStyles: true, cellNF: true }); return { wb, ws: wb.Sheets.Sheet1 }; };

describe("zip", () => {
  it("압축한 것과 그냥 담은 것 모두 그대로 풀린다", async () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const files = [{ path: "a.xml", text: "가나다 ".repeat(500) }, { path: "b/c.xml", text: "x" }];
    for (const store of [true, false]) {
      const z = Buffer.from(await makeZip(files, { store }));
      let at = 0;
      for (const f of files) {
        const how = z.readUInt16LE(at + 8), size = z.readUInt32LE(at + 18), name = z.readUInt16LE(at + 26), body = z.subarray(at + 30 + name, at + 30 + name + size);
        expect(z.subarray(at + 30, at + 30 + name).toString()).toBe(f.path);
        const raw = how === 8 ? inflateRawSync(body) : body;
        expect(raw.toString("utf8")).toBe(f.text);
        expect(z.readUInt32LE(at + 14)).toBe(crc32(raw));
        at += 30 + name + size;
      }
      expect(z.readUInt32LE(at)).toBe(0x02014b50);
    }
  });
});

describe("얀마 번호 가려내기", () => {
  it("얀마 번호 꼴과 꼬리, -YNK 는 넣고 나머지는 뺀다", () => {
    for (const c of ["1A8062-12345", "22217-160000", "124160-35151", "1A8062-12345-YNK", "1E6B90-11200-W", "1E6B90-11200-5"]) expect(codeKind(c), c).toBe("yanmar");
    for (const c of ["JD-RE504836", "RE504836", "1A8062-12345-GM", "120252", "V-BELT", "00123"]) expect(codeKind(c), c).toBe("other");
    for (const c of ["볼트", "1A8062 12345", "(1A8062-12345)", ""]) expect(codeKind(c), c).toBe("odd");
  });
  it("마이너스·8자 넘는 위치는 넣기로 골라도 못 넣는다", () => {
    const rows = [row("1A8062-12345"), row("1A8062-12346", { qty: -1 }), row("1A8062-12347", { main: "Q1-4-55-6" }), row("120252"), row("볼트"), row(" "), row("1A8062-12348", { price: 0 })];
    expect(rows.map(whyLeftOut)).toEqual([null, "minus", "loc", "other", "odd", "empty", null]);
    const c = checkRows(rows, new Set(["120252", "1A8062-12346"]));
    expect(c.put.map((r) => r.code)).toEqual(["1A8062-12345", "120252", "1A8062-12348"]);
    expect(c.left.map((x) => x.why)).toEqual(["minus", "loc", "odd", "empty"]);
    expect(c.noPrice.map((r) => r.code)).toEqual(["1A8062-12348"]);
  });
  it("서버가 준 줄 읽기", () => {
    expect(readYanmarRow(["1A8062-12345", "볼트", null, 1200, 3, "Q1-4", null])).toEqual(row("1A8062-12345", { nameEn: null }));
  });
});

describe("파일 이름", () => {
  const order = ["A", "AA", "B", "JA", "JB", "JC", "S", "위치 없음"];
  it("화면 열 순서로 이어지면 처음-끝", () => {
    expect(columnsLabel(["JC", "JA", "JB"], order)).toBe("JA-JC");
    expect(columnsLabel(["A", "B"], order)).toBe("A+B"); // 사이에 AA 가 있다
    expect(columnsLabel(["A", "AA", "B"], order)).toBe("A-B");
    expect(columnsLabel(["S"], order)).toBe("S");
    expect(columnsLabel(["JA", "JB", "위치 없음"], order)).toBe("JA-JB+위치없음");
    expect(columnsLabel(order, order)).toBe("전체");
    expect(columnsLabel(["없는 열"], order)).toBe("");
  });
  it("너무 길면 줄인다", () => {
    const many = Array.from({ length: 40 }, (_, i) => `C${i}`);
    expect(columnsLabel(many.filter((_, i) => i % 2 === 0), many)).toBe("C0외19열");
  });
  it("날짜와 번호", () => expect(yanmarFileName("장흥", "JA-JC", "2027-01-03", 1)).toBe("얀마재고조정_장흥_JA-JC_20270103_1.xlsx"));
});

describe("얀마 재고조정 엑셀", () => {
  it("양식: 시트 이름·제목·머리글·너비·틀 고정·메모, 3,000줄 번호와 0", async () => {
    const { wb, ws } = read(await yanmarWorkbook([row("1A8062-12345")], "07"));
    expect(wb.SheetNames).toEqual(["Sheet1"]);
    expect(ws["!ref"]).toBe("A1:S3004");
    expect(ws.A1.v).toBe("Upload File for Parts Inventory - Plural Parts Adjustment");
    expect(ws.B3.v).toBe("Max 3000 Items");
    expect("ABCDEFGHIJKLMNOPQRS".split("").map((c) => ws[`${c}4`].v)).toEqual([...YANMAR_HEAD]);
    expect(ws["!cols"]!.slice(0, 3).map((c) => c.width)).toEqual([6, 15.42578125, 24.42578125]);
    expect([ws.B4, ws.J4, ws.M4, ws.O4].every((c) => c.c?.length === 1)).toBe(true);
    expect(ws.A5.v).toBe(1);
    expect(ws.A3004.v).toBe(3000);
    for (const r of [6, 3004]) {
      expect("IKLRS".split("").map((c) => ws[`${c}${r}`].v)).toEqual([0, 0, 0, 0, 0]);
      expect("BCDEFGHJMNOPQ".split("").filter((c) => ws[`${c}${r}`]?.v !== undefined)).toEqual([]);
    }
    // 빨강·회색 머리글
    expect([ws.B4.s.fgColor.rgb, ws.G4.s.fgColor.rgb, ws.J4.s.fgColor.rgb]).toEqual(["FF0000", "FF0000", "FF0000"]);
  });
  it("채우기: 품번과 창고 코드는 글자 그대로, J 는 비움, 영어 이름이 없으면 한글 이름", async () => {
    const { ws } = read(await yanmarWorkbook([row("120252", { nameEn: null, qty: 0, main: null }), row("00123", { sub: "S3-2", price: 0 }), row("1A8062-12345", { name: "호스 <A&B>\u0007" })], "07"));
    expect(ws.B5).toMatchObject({ t: "s", v: "07" });
    expect(ws.C5).toMatchObject({ t: "s", v: "120252" });
    expect(ws.C6).toMatchObject({ t: "s", v: "00123" });
    expect([ws.G5.v, ws.H5.v, ws.G6.v]).toEqual(["볼트", "볼트", "BOLT"]);
    expect([ws.I5.v, ws.I6.v, ws.K5.v, ws.L5.v, ws.L6.v]).toEqual([1200, 0, 0, 0, 3]);
    expect([ws.M5?.v, ws.M6.v, ws.N6.v]).toEqual([undefined, "Q1-4", "S3-2"]);
    expect(ws.H7.v).toBe("호스 <A&B>");
    for (let r = 5; r <= 3004; r++) expect(ws[`J${r}`]?.v).toBeUndefined();
  });
  it("3,001줄은 두 파일로 나뉘고 두 번째도 1번부터", async () => {
    const rows = Array.from({ length: 3001 }, (_, i) => row(`1A8062-${String(10000 + i)}`));
    expect(splitRows(rows).map((r) => r.length)).toEqual([3000, 1]);
    const files = await yanmarFiles(rows, { warehouse: "07", branch: "강진", label: "전체", date: "2027-01-03" });
    expect(files.map((f) => f.name)).toEqual(["얀마재고조정_강진_전체_20270103_1.xlsx", "얀마재고조정_강진_전체_20270103_2.xlsx"]);
    const a = read(files[0].data).ws, b = read(files[1].data).ws;
    expect([a.C3004.v, b.C5.v, b.A5.v, b.C6?.v]).toEqual(["1A8062-12999", "1A8062-13000", 1, undefined]);
    await expect(yanmarWorkbook(rows, "07")).rejects.toThrow("3,000줄");
  }, 30_000);
  it("코드가 없거나 못 넣는 줄이 섞이면 만들지 않는다", async () => {
    await expect(yanmarWorkbook([row("1A8062-12345")], "")).rejects.toThrow("창고 코드");
    await expect(yanmarWorkbook([row("1A8062-12345", { qty: -2 })], "07")).rejects.toThrow("마이너스");
  });
});
