import { describe, expect, it } from "vitest";
import { cellValue, cellValues, colName, isMoneyTab, rowNo, sheetError, tabRef } from "../../supabase/functions/_shared/sheetSafe";
import { inAppUrl, isPushEndpoint } from "../../supabase/functions/_shared/pushUrl";

describe("구글 시트로 보내는 값", () => {
  it("줄과 칸은 하나만 가리킨다", () => {
    expect([rowNo(7), rowNo("12")]).toEqual([7, 12]);
    for (const v of ["1:Z99", "3:9", -1, 0, 1.5, "", null, [1], "7'!A1"]) expect(() => rowNo(v)).toThrow();
    expect([colName("P"), colName("AB")]).toEqual(["P", "AB"]);
    for (const v of ["A1:Z", "a", "", "ABC", 3]) expect(() => colName(v)).toThrow();
  });
  it("탭 이름으로 다른 탭에 새지 않는다", () => { expect(tabRef("출장'!A1")).toBe("'출장''!A1'"); });
  it("적은 글이 수식으로 돌지 않는다. 숫자·날짜·빼기표는 그대로", () => {
    for (const v of ['=IMPORTXML("https://x.test","//a")', "+82 10", "@이름", "-SUM(A1)", " =1+1", '=HYPERLINK("https://x.test","사진 1장")']) expect(cellValue(v)).toBe(`'${v}`);
    for (const v of ["-", "-3", "-1,200", "2026-12-28", "010-0000-0000", "고객가", 5, true, '=HYPERLINK("https://cs.gwangmun.com/blades?blade=00000000-0000-4000-8000-000000000001","사진 3장")']) expect(cellValue(v)).toBe(v);
    expect(cellValues(["가", null, undefined])).toEqual(["가", "", ""]);
    expect(() => cellValues("가")).toThrow();
  });
  it("돈이 적힌 탭을 알아본다", () => {
    for (const t of ["현금출납부(장흥)", "현금 출납부", "급여 12월"]) expect(isMoneyTab(t)).toBe(true);
    for (const t of ["장흥(입출수)", "강진(입출수)", "출장", "완료된 항목", "고객목록", "보유기계", "칼갈이"]) expect(isMoneyTab(t)).toBe(false);
  });
  it("구글이 준 오류 글은 화면에 돌려주지 않는다", () => {
    expect(sheetError(new Error("Google Sheets write error [400]: spreadsheets/abc 없음"))).not.toContain("abc");
    expect(sheetError(new Error("시트에 '출장' 탭이 없습니다."))).toContain("출장");
  });
});

describe("알림 주소", () => {
  it("누르면 우리 화면만 연다", () => {
    expect(inAppUrl("/calendar?d=1")).toBe("/calendar?d=1");
    for (const u of ["//x.test", "/\\x.test", "https://x.test", "javascript:1", ""]) expect(inAppUrl(u)).toBe("/");
  });
  it("알림 서버로만 보낸다", () => {
    for (const u of ["https://fcm.googleapis.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a", "https://web.push.apple.com/a", "https://wns2-sg2p.notify.windows.com/w/?token=a"]) expect(isPushEndpoint(u)).toBe(true);
    for (const u of ["http://fcm.googleapis.com/a", "https://x.test/", "https://169.254.169.254/", "https://fcm.googleapis.com.x.test/", "https://fcm.googleapis.com@x.test/", "https://fcm.googleapis.com:8443/", "fcm:abc"]) expect(isPushEndpoint(u)).toBe(false);
  });
});
