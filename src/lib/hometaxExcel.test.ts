import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  buildHometaxIssueWorkbook, guessDirection, hasResident, ISSUE_HEADER_ROW, ISSUE_HEADERS, issueProblems, maskResident, ownGroups, parseHometaxSheet, partyNo, pickableCompanies, readHometaxFile, realDate, safeInvoiceFileName, toInvoiceRows,
  type IssueDraft, type TaxCompany,
} from "./hometaxExcel";

// 번호·상호는 모두 지어낸 것 (홈택스 「목록조회」 엑셀과 같은 칸 이름)
const HEAD = ["작성일자", "승인번호", "발급일자", "전송일자", "공급자사업자등록번호", "종사업장번호", "상호", "대표자명", "주소", "공급받는자사업자등록번호", "종사업장번호", "상호", "대표자명", "주소", "합계금액", "공급가액", "세액",
  "전자세금계산서분류", "전자세금계산서종류", "발급유형", "비고", "영수/청구 구분", "공급자 이메일", "공급받는자 이메일1", "공급받는자 이메일2", "품목일자", "품목명", "품목규격", "품목수량", "품목단가", "품목공급가액", "품목세액", "품목비고"];
const num = (n: number) => `20261201-00000000-${String(n).padStart(8, "0")}`;
const row = (n: number, o: Partial<Record<string, unknown>> = {}) => {
  const v: Record<string, unknown> = { write: "2026-12-10", num: num(n), sup: "000-00-00001", supSub: "", supName: "사업장A", buy: "000-00-00021", buySub: "", buyName: "고객가", total: "110,000", supply: "100,000", vat: "10,000", cls: "세금계산서", kind: "일반", note: "", item: "부품", ...o };
  return [v.write, v.num, "2026-12-10", "2026-12-11", v.sup, v.supSub, v.supName, "대표가", "주소", v.buy, v.buySub, v.buyName, "대표나", "주소", v.total, v.supply, v.vat, v.cls, v.kind, "인터넷발급", v.note, "청구", "", "a@example.com", "", v.write, v.item, "", 1, 100000, v.supply, v.vat, ""];
};
const sheet = (...rows: unknown[][]) => [["매출 전자세금계산서 목록"], ["조회기간", "2026-12-01 ~ 2026-12-31"], [], HEAD, ...rows, ["합계", "", "", "", "", "", "", "", "", "", "", "", "", "", "110,000", "100,000", "10,000"]];
const co = (id: string, no: string | null, o: Partial<TaxCompany> = {}): TaxCompany => ({ id, company_name: `사업장${id}`, business_number: no, ceo_name: "대표가", address: "주소", ...o });
const COS = [co("A", "000-00-00001"), co("B", "000-00-00002"), co("C", "0000000003")];

describe("주민번호 가리기", () => {
  it("모양이 달라도 뒤 6자리를 가리고, 승인번호·사업자번호·전화는 그대로", () => {
    for (const s of ["900101-1234567", "9001011234567", "900101 1234567", "９００１０１－１２３４５６７", "900101 - 1234567", "900101.1234567"]) {
      expect(maskResident(`가 ${s} 나`)).toBe("가 900101-1****** 나");
      expect(hasResident(s)).toBe(true);
    }
    for (const s of [num(1), num(1).replace(/-/g, ""), "000-00-00001", "010-0000-0000", "2026-12-10"]) expect(maskResident(s)).toBe(s);
  });
  it("등록번호 칸", () => {
    expect(partyNo("000-00-00001")).toEqual({ type: "biz_no", no: "0000000001" });
    expect(partyNo("900101-1234567")).toEqual({ type: "resident_masked", no: "900101-1******" });
    expect(partyNo(101011234567)).toEqual({ type: "resident_masked", no: "010101-1******" }); // 엑셀이 숫자로 바꿔 앞 0 이 사라진 번호
    expect(partyNo("900101-*******")).toEqual({ type: "resident_masked", no: "900101-*******" });
    expect(partyNo("")).toEqual({ type: "other", no: null });
    expect(partyNo("123456789012")).toEqual({ type: "other", no: null }); // 알 수 없는 긴 번호는 남기지 않는다
  });
});

describe("날짜", () => {
  it("달력에 없는 날은 읽지 않는다", () => {
    expect([realDate("2026-02-28"), realDate("20261231"), realDate("2026.1.5"), realDate(46000)]).toEqual(["2026-02-28", "2026-12-31", "2026-01-05", "2025-12-09"]);
    expect([realDate("2026-02-30"), realDate("2026-13-01"), realDate("2026-02-29"), realDate("2026-11-31"), realDate("")]).toEqual([null, null, null, null, null]);
    expect(realDate("2028-02-29")).toBe("2028-02-29");
  });
});

describe("홈택스 목록 읽기", () => {
  it("공급자·공급받는자 상호를 나눠 읽고 합계 줄은 뺀다", () => {
    const f = parseHometaxSheet(sheet(row(1)));
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0]).toMatchObject({ confirmNum: num(1).replace(/-/g, ""), writeDate: "2026-12-10", supply: 100000, vat: 10000, total: 110000, taxType: "과세", docKind: "세금계산서", purpose: "청구", modified: false,
      supplier: { name: "사업장A", ceo: "대표가" }, buyer: { name: "고객가", ceo: "대표나", email: "a@example.com" }, items: [{ name: "부품", quantity: 1 }] });
    expect(f).toMatchObject({ skipped: [], titleDirection: "sales", maskedCount: 0, fromDate: "2026-12-10" });
  });
  it("음수 수정, 영세율, 면세 계산서", () => {
    const f = parseHometaxSheet(sheet(row(1, { cls: "수정세금계산서", total: "-110,000", supply: "-100,000", vat: "-10,000" }), row(2, { kind: "영세율", total: 100000, supply: 100000, vat: 0 }), row(3, { cls: "계산서", kind: "일반", total: 100000, supply: 100000, vat: "" })));
    expect(f.rows.map((r) => [r.docKind, r.taxType, r.total, r.modified])).toEqual([["세금계산서", "과세", -110000, true], ["세금계산서", "영세", 100000, false], ["계산서", "면세", 100000, false]]);
  });
  it("세액 칸이 없는 전자계산서 파일", () => {
    const drop = (r: unknown[]) => r.filter((_, i) => i !== 16 && i !== 31);
    const head = drop(HEAD).map((h) => String(h).replace("전자세금계산서", "전자계산서"));
    const f = parseHometaxSheet([head, drop(row(1, { cls: "계산서", total: 100000, supply: 100000 }))]);
    expect(f.rows[0]).toMatchObject({ docKind: "계산서", taxType: "면세", vat: 0, total: 100000 });
  });
  it("틀린 줄은 이유와 줄 번호를 알리고, 같은 승인번호는 품목으로 잇는다", () => {
    const f = parseHometaxSheet(sheet(row(1), row(1, { item: "수리비" }), row(2, { write: "2026-02-30" }), row(3, { num: "짧음" }), row(4, { total: "120,000" }), row(5, { kind: "영세율" })));
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0].items.map((i) => i.name)).toEqual(["부품", "수리비"]);
    expect(f.skipped.map((s) => s.line)).toEqual([7, 8, 9, 10]);
  });
  it("주민번호는 상대 번호·비고·품목 어디에 있어도 결과에 없다", () => {
    const f = parseHometaxSheet(sheet(row(1, { buy: "900101-1234567", note: "주민 9001011234567", item: "부품(900101 1234567)", buyName: "고객가 900101-1234567" })));
    expect(f.maskedCount).toBe(1);
    expect(JSON.stringify([f, toInvoiceRows(f.rows, "sales", {})])).not.toContain("234567");
  });
  it("다른 엑셀이면 무엇을 받아야 하는지 말한다", () => expect(() => parseHometaxSheet([["거래일시", "출금금액"]])).toThrow("전자(세금)계산서 목록조회"));
  it("실제 xls·xlsx 파일로도 읽는다", async () => {
    for (const bookType of ["biff8", "xlsx"] as const) {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["안내"]]), "안내");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet(row(1), row(2)) as unknown[][]), "세금계산서");
      const buf = XLSX.write(wb, { type: "array", bookType }) as ArrayBuffer;
      expect((await readHometaxFile({ arrayBuffer: async () => buf } as File)).rows).toHaveLength(2);
    }
  });
});

describe("사업장 찾기", () => {
  const purchase = (n: number, buy: string) => row(n, { sup: "000-00-00031", supName: "업체A", buy, buyName: "우리" });
  it("우리 번호가 어느 쪽인지로 매출·매입을 정한다 (제목보다 먼저)", () => {
    expect(guessDirection(parseHometaxSheet(sheet(row(1))), COS)).toBe("sales");
    expect(guessDirection(parseHometaxSheet(sheet(purchase(1, "000-00-00002"))), COS)).toBe("purchase");
    expect(guessDirection({ rows: [], titleDirection: "purchase" }, COS)).toBe("purchase");
    const f = parseHometaxSheet([HEAD, row(1, { sup: "000-00-00009" }), row(2, { sup: "000-00-00009", buy: "000-00-00022" })]);
    expect(guessDirection(f, COS)).toBe("sales");
  });
  it("세 사업장이 섞인 파일을 번호로 나누고, 모르는 번호는 직접 고르게 한다", () => {
    const f = parseHometaxSheet(sheet(purchase(1, "000-00-00001"), purchase(2, "000-00-00002"), purchase(3, "000-00-00003"), purchase(4, "000-00-00009")));
    const g = ownGroups(f.rows, "purchase", COS);
    expect(g.map((x) => x.companyId)).toEqual(["A", "B", "C", null]);
    expect(pickableCompanies(g[3], COS)).toEqual([]);
    expect(pickableCompanies(g[3], [...COS, co("D", null)]).map((c) => c.id)).toEqual(["D"]);
    expect(toInvoiceRows(f.rows, "purchase", Object.fromEntries(g.map((x) => [x.key, x.companyId])))[1]).toMatchObject({ company_id: "B", own_biz_no: "0000000002", counterparty_biz_no: "0000000031", counterparty_name: "업체A" });
  });
  it("번호가 같은 본점·지점은 종사업장번호로 가린다", () => {
    const two = [co("A", "000-00-00001"), co("B", "000-00-00001", { sub_business_no: "0001" })];
    const f = parseHometaxSheet(sheet(row(1), row(2, { supSub: "0001" }), row(3, { supSub: "0002" })));
    expect(ownGroups(f.rows, "sales", two).map((g) => g.companyId)).toEqual(["A", "B", null]);
  });
  it("파일 이름의 사업자번호는 남기지 않는다", () => expect(safeInvoiceFileName("매출_0000000001_202612.xls")).toBe("매출_번호_202612.xls"));
});

describe("홈택스 일괄발급 엑셀", () => {
  const d = (n: number, o: Partial<IssueDraft> = {}): IssueDraft => ({ customerId: `c${n}`, name: `고객${n}`, bizNo: "0000000021", address: "주소", email: null, taxType: "과세", supply: 100000, vat: 10000, ...o });
  const o = { writeDate: "2026-12-31", itemName: "부품", purpose: "청구" as const };
  const read = (wb: XLSX.WorkBook) => XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" }) as (string | number)[][];
  it("머리글 6행, 자료 7행부터, 59칸(A~BG)", () => {
    expect(ISSUE_HEADERS).toHaveLength(59);
    const [wb] = buildHometaxIssueWorkbook(XLSX, co("A", "000-00-00001", { sub_business_no: "0001", biz_type: "도소매", biz_class: "농기계", tax_email: "a@example.com" }), [d(1), d(2, { taxType: "영세", vat: 0 })], o);
    const s = read(wb);
    expect(s[ISSUE_HEADER_ROW - 1][1]).toBe("작성일자");
    expect(s[ISSUE_HEADER_ROW].slice(0, 13)).toEqual(["01", "20261231", "0000000001", "0001", "사업장A", "대표가", "주소", "도소매", "농기계", "a@example.com", "0000000021", "", "고객1"]);
    const at = (r: number, c: string) => s[r][XLSX.utils.decode_col(c)];
    expect([at(6, "T"), at(6, "U"), at(6, "W"), at(6, "X"), at(6, "AB"), at(6, "AC"), at(6, "BG")]).toEqual([100000, 10000, "31", "부품", 100000, 10000, "02"]);
    expect([at(7, "A"), at(7, "U")]).toEqual(["02", 0]);
  });
  it("사업자번호가 없으면 빈칸, 주민번호가 이름에 섞여도 넣지 않는다", () => {
    const [wb] = buildHometaxIssueWorkbook(XLSX, COS[0], [d(1, { bizNo: null, name: "고객가 900101-1234567" }), d(2, { bizNo: "9001011234567" })], o);
    const s = read(wb);
    expect([s[6][10], s[7][10]]).toEqual(["", ""]);
    expect(JSON.stringify(s)).not.toContain("234567");
  });
  it("100건씩 파일을 나눈다", () => expect(buildHometaxIssueWorkbook(XLSX, COS[0], Array.from({ length: 201 }, (_, i) => d(i)), o).map((wb) => read(wb).length - ISSUE_HEADER_ROW)).toEqual([100, 100, 1]));
  it("빠진 것을 알려 준다", () => {
    expect(issueProblems(COS[0], [d(1)], o)).toEqual([]);
    expect(issueProblems(null, [], { ...o, writeDate: "2026-02-30", itemName: " " })).toHaveLength(4);
    expect(issueProblems(co("A", null, { ceo_name: "" }), [d(1)], o)[0]).toContain("사업자번호·대표자명");
  });
});
