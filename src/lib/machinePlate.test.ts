import { describe, expect, it } from "vitest";
import { classificationOf, makerOf, plateSerial, plateToPrefill, type PlateRead } from "./machinePlate";

const base: PlateRead = { is_plate: true, manufacturer: null, model_name: null, serial_number: null, engine_model: null, engine_serial: null, made: null, horsepower: null, kind: null, other_lines: [] };

describe("명판 → 기계 등록 칸", () => {
  it("제조사 이름을 앱 이름으로", () => {
    expect(makerOf("YANMAR CO., LTD.")).toBe("얀마");
    expect(makerOf("John Deere")).toBe("존디어");
    expect(makerOf("LS엠트론")).toBe("LS");
    expect(makerOf("KIOTI")).toBe("대동");
    expect(makerOf("어떤회사")).toBe("기타");
    expect(makerOf("")).toBeNull();
  });
  it("제조번호는 '/' 둘레 공백만 없애고 그대로", () => {
    expect(plateSerial(" ymjn0012ktf600061 / TFT08500150 ")).toBe("YMJN0012KTF600061/TFT08500150");
  });
  it("기종은 명판 종류, 모르면 형식 앞글자", () => {
    expect(classificationOf("이앙기", "")).toBe("이앙기");
    expect(classificationOf(null, "YT5113A")).toBe("농업용트랙터");
    expect(classificationOf("기타", "KR5500")).toBeNull();
  });
  it("엔진·제조년월·마력은 비고로, 얀마 형식이면 제조사도 채움", () => {
    const p = plateToPrefill({ ...base, model_name: "yt5113a", serial_number: "TJB14095", engine_model: "4TNV98C", engine_serial: "12345", made: "2024-03", horsepower: 113 });
    expect(p).toEqual({ model_name: "YT5113A", serial_number: "TJB14095", manufacturer: "얀마", classification: "농업용트랙터", notes: "명판: 엔진 4TNV98C (12345), 제조 2024-03, 113마력" });
  });
  it("못 읽은 칸은 비워 둔다", () => {
    expect(plateToPrefill({ ...base, is_plate: false })).toEqual({});
  });
});
