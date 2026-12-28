import { describe, expect, it } from "vitest";
import { classificationChoices, classificationForProduct, classificationForTyped, matchProducts, modelOptionsFromDiagrams, optionFor, productByName } from "./machineModels";

const rows = [
  { model_name: "YT4105 / YT5115 / YT5125", machine_type: "트랙터", manufacturer: "얀마", figures: 368 },
  { model_name: "EG765,775,782", machine_type: "트랙터", manufacturer: "얀마", figures: 237 },
  { model_name: "YH6140/7140", machine_type: "콤바인", manufacturer: "얀마", figures: 18 },
  { model_name: "YH6140 / YH7140", machine_type: "콤바인", manufacturer: "얀마", figures: 382 },
  { model_name: "YR8D", machine_type: "이앙기", manufacturer: "얀마", figures: 299 },
  { model_name: "PS6D,PS8D", machine_type: "이앙기", manufacturer: "얀마", figures: 50 },
  { model_name: "WMZ4500N / WMZ5000N", machine_type: "로터리", manufacturer: "얀마", figures: 91 },
  { model_name: "RVHC650W", machine_type: "방제기", manufacturer: "얀마", figures: 79 },
  { model_name: "콤바인 벨트표", machine_type: "콤바인", manufacturer: "얀마", figures: 13 },
  { model_name: "콤바인 예취칼", machine_type: null, manufacturer: "얀마", figures: 1 },
];

describe("기계 등록 모델 목록", () => {
  const opts = modelOptionsFromDiagrams(rows);
  it("책을 기종 하나씩 펼치고 작업기·자료는 뺀다", () => {
    expect(opts.map((o) => o.model)).toEqual(["EG765", "EG775", "EG782", "YT4105", "YT5115", "YT5125", "YH6140", "YH7140", "YR8D", "RVHC650W"]);
    expect(opts.find((o) => o.model === "YH6140")?.figures).toBe(400);
  });
  it("기종(기계관리 값)을 같이 정한다", () => {
    expect(opts.find((o) => o.model === "YT5115")?.classification).toBe("농업용트랙터");
    expect(opts.find((o) => o.model === "YR8D")?.classification).toBe("이앙기");
    expect(opts.find((o) => o.model === "RVHC650W")?.classification).toBe("승용방제기");
  });
  it("직접 친 모델도 같은 계열이면 기종을 맞춘다", () => {
    expect(optionFor("yh6140-x", opts)?.model).toBe("YH6140");
    expect(optionFor("YR8DZA-F", opts)?.classification).toBe("이앙기");
    expect(optionFor("KR6400", opts)).toBeNull();
  });
  it("카탈로그 카드 → 기종, 입력 중 후보", () => {
    expect(classificationForProduct("트랙터", "트랙터")).toBe("농업용트랙터");
    expect(classificationForProduct("관리기·방제기", "승용방제기")).toBe("승용방제기");
    expect(classificationForProduct("관리기·방제기", "관리기")).toBe("관리기");
    expect(classificationForProduct("기타", "이식기")).toBe("이식기");
    const products = [
      { name: "YH6140", discontinued: true }, { name: "YH6140-X" }, { name: "yr6dza-f" }, { name: "YR6DZ-F", discontinued: true },
    ];
    expect(matchProducts("yh61", products).map((p) => p.name)).toEqual(["YH6140-X", "YH6140"]);
    expect(matchProducts("6dz", products).map((p) => p.name)).toEqual(["yr6dza-f", "YR6DZ-F"]);
    expect(matchProducts(" ", products)).toEqual([]);
    expect(productByName("yr6dza-f ", products)?.name).toBe("yr6dza-f");
    expect(productByName("YR6", products)).toBeNull();
    expect(classificationChoices("약제살포기")).toContain("약제살포기");
    expect(classificationChoices("콤바인")).not.toContain("약제살포기");
  });

  it("손으로 적은 모델은 앞글자로 기종을 짐작하고 모르면 그대로 둔다", () => {
    expect([classificationForTyped("yr6d"), classificationForTyped("YH6115"), classificationForTyped("YT5113A")]).toEqual(["이앙기", "콤바인", "농업용트랙터"]);
    expect(classificationForTyped("6140M")).toBeNull();
    expect(classificationForTyped("")).toBeNull();
  });
});
