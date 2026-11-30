import { describe, expect, it } from "vitest";
import { addressFromPostcode, composeAddress, formatBusinessNumber, formatResident, residentComplete, splitAddress } from "./address";

describe("주소·상세 정보", () => {
  it("우편번호 검색 결과: 도로명이면 동·아파트 이름을 붙이고, 지번을 고르면 지번", () => {
    const d = { zonecode: "59331", roadAddress: "전남 장흥군 장흥읍 읍성로 123", jibunAddress: "전남 장흥군 장흥읍 건산리 456", userSelectedType: "R" as const, bname: "건산리", buildingName: "" };
    expect(addressFromPostcode(d)).toEqual({ zip: "59331", base: "전남 장흥군 장흥읍 읍성로 123" });
    expect(addressFromPostcode({ ...d, userSelectedType: "J" })).toEqual({ zip: "59331", base: "전남 장흥군 장흥읍 건산리 456" });
    expect(addressFromPostcode({ ...d, bname: "남산동", buildingName: "장흥아파트", apartment: "Y" }).base).toBe("전남 장흥군 장흥읍 읍성로 123 (남산동, 장흥아파트)");
  });
  it("상세주소 붙이기·다시 나누기", () => {
    expect(composeAddress("전남 장흥군 장흥읍 읍성로 123", " 101동 202호 ")).toBe("전남 장흥군 장흥읍 읍성로 123 101동 202호");
    expect(splitAddress("전남 장흥군 장흥읍 읍성로 123 101동 202호", "101동 202호")).toEqual({ base: "전남 장흥군 장흥읍 읍성로 123", detail: "101동 202호" });
    expect(splitAddress("장흥군 부산면 기동리", null)).toEqual({ base: "장흥군 부산면 기동리", detail: "" });
  });
  it("주민등록번호·사업자번호 입력 모양", () => {
    expect(formatResident("9001011234567")).toBe("900101-1234567");
    expect(formatResident("900101-12")).toBe("900101-12");
    expect(residentComplete("900101-1234567")).toBe(true);
    expect(residentComplete("900101-123")).toBe(false);
    expect(formatBusinessNumber("1234567890")).toBe("123-45-67890");
  });
});
