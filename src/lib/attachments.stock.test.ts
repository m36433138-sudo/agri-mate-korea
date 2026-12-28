import { describe, expect, it } from "vitest";
import { fertilizerFromSerial, fertilizerRows, planterRowCount, stockFitScore } from "./attachments";

describe("재고 작업기 달기", () => {
  it("이앙기·측조시비기 조수", () => {
    expect(planterRowCount("YR08G-F")).toBe("8");
    expect(planterRowCount("YR06-F")).toBe("6");
    expect(planterRowCount("YR8DZA-F")).toBe("8");
    expect(planterRowCount("YT5113")).toBeNull();
    expect(planterRowCount("YR60")).toBeNull();
    expect(fertilizerRows("FT08")).toBe("8");
    expect(fertilizerRows("ft06")).toBe("6");
    expect(fertilizerRows("FT80")).toBeNull();
  });

  it("제조번호 끝의 측조시비기 번호", () => {
    expect(fertilizerFromSerial("YMJN0012KTF600061/TFT08500150")).toEqual({ serial: "TFT08500150", model: "FT08", rows: "8" });
    expect(fertilizerFromSerial("YMJN0011JTF500129 / TFT06500099")).toEqual({ serial: "TFT06500099", model: "FT06", rows: "6" });
    expect(fertilizerFromSerial("YMJN0012TTF50009")).toBeNull();
    expect(fertilizerFromSerial(null)).toBeNull();
  });

  it("달 만한 정도", () => {
    const host = { model_name: "YR08G-F", serial_number: "YMJN0012KTF600061/TFT08500150", purchaseIds: ["p1"] };
    expect(stockFitScore(host, { model_name: "FT08", serial_number: "TFT08500150" }).score).toBe(3);
    expect(stockFitScore({ ...host, serial_number: "X" }, { model_name: "FT08", serial_number: "TFT08500152", purchaseIds: ["p1"] })).toEqual({ score: 3, reason: "같은 명세서로 들어왔어요" });
    expect(stockFitScore({ ...host, serial_number: "X", purchaseIds: [] }, { model_name: "FT08", serial_number: "TFT08500152" }).score).toBe(2);
    expect(stockFitScore({ ...host, serial_number: "X", purchaseIds: [] }, { model_name: "FT06", serial_number: "TFT06500001" }).score).toBe(-1);
    expect(stockFitScore({ model_name: "YT5113", serial_number: "A" }, { model_name: "KR5500++", serial_number: "미확인-1" }).score).toBe(0);
  });

  it("신형 살포기 TS08은 YR08에만 권한다", () => {
    const unit = { model_name: "TS08", serial_number: "TTS08000001", catalogModel: "TS08", purchaseIds: ["p1"] };
    expect(stockFitScore({ model_name: "YR08G-F", serial_number: "A" }, unit)).toEqual({ score: 2, reason: "YR08용 묘매트살포기예요" });
    expect(stockFitScore({ model_name: "YR08-F", serial_number: "A", purchaseIds: ["p1"] }, unit).score).toBe(3);
    expect(stockFitScore({ model_name: "YR06-F", serial_number: "A", purchaseIds: ["p1"] }, unit)).toEqual({ score: -1, reason: "YR08 전용이라 이 이앙기(YR06)와 안 맞아요" });
    expect(stockFitScore({ model_name: "YR8DZA-F", serial_number: "A" }, unit).score).toBe(-1);
    expect(stockFitScore({ model_name: "YT5113A", serial_number: "A" }, unit).score).toBe(0);
    expect(stockFitScore({ model_name: "YR06-F", serial_number: "A" }, { model_name: "PS01", serial_number: "TPS01000001" })).toEqual({ score: 2, reason: "YR06용 약제살포기예요" });
  });
});
