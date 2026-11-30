import { describe, expect, it } from "vitest";
import { fitsSeries, matchesTemplate, modelsLabel, seriesOptions, templateFit, typeOfModel } from "./repairTemplates";
import type { ModelOption } from "./machineModels";

const opt = (model: string, group: ModelOption["group"]): ModelOption => ({ model, group, classification: "", manufacturer: "얀마", book: model, figures: 1 });
const diagram = [opt("YT470", "트랙터"), opt("YT5113", "트랙터"), opt("YT4105", "트랙터"), opt("YR6D", "이앙기"), opt("VP6", "이앙기"), opt("VP60", "이앙기"), opt("YH6115", "콤바인"), opt("RVHC650W", "기타")];

describe("수리 템플릿 맞는 기종", () => {
  it("계열로 맞춘다: 뒤에 붙는 글자는 같은 계열, 숫자가 이어지면 다른 모델", () => {
    expect(fitsSeries("YT5113", "YT5113A-G")).toBe(true);
    expect(fitsSeries("YR6D", "yr6dza-f")).toBe(true);
    expect(fitsSeries("YT4105", "YT4105S")).toBe(true);
    expect(fitsSeries("VP6", "VP60Z-F")).toBe(false);
    expect(fitsSeries("VP60", "VP60Z-F")).toBe(true);
    expect(fitsSeries("YT470", "YT463")).toBe(false);
    expect(fitsSeries("YT5101A", "YT5101")).toBe(false); // 계열을 더 좁게 골랐으면 옛 모델은 안 맞는다
  });

  it("모델 목록: 도면 기종 + 도면 없는 카탈로그 모델 (「-」 뒤는 뗀다, 이미 있는 계열은 빼고)", () => {
    const s = seriesOptions(diagram, [
      { name: "YT345-M", machine_group: "트랙터" }, { name: "YT5113A-G", machine_group: "트랙터" }, { name: "YR60D", machine_group: "이앙기" },
      { name: "YK300QT(D)", machine_group: "관리기·방제기" }, { name: "CHCNAV", machine_group: "옵션·부속" },
    ]);
    expect(s.map((o) => `${o.group}:${o.series}`)).toEqual([
      "트랙터:YT345", "트랙터:YT470", "트랙터:YT4105", "트랙터:YT5113", "콤바인:YH6115",
      "이앙기:VP6", "이앙기:VP60", "이앙기:YR6D", "이앙기:YR60D", "관리기·방제기:RVHC650W", "관리기·방제기:YK300QT",
    ]);
    expect(typeOfModel("YT5113A", s)).toBe("트랙터");
    expect(typeOfModel("YK650MR", s)).toBe("관리기·방제기");
    expect(typeOfModel("6115MS", s)).toBeNull();
  });

  it("맞는 정도: 모델이 맞음 > 같은 기종 공통 > 아무 기계나, 안 맞으면 0", () => {
    const s = seriesOptions(diagram, []);
    expect(templateFit({ models: ["YT470", "YT5113"] }, "YT5113A", s)).toBe(3);
    expect(templateFit({ models: ["YT470"], machine_types: ["트랙터"] }, "YT5113A", s)).toBe(0);
    expect(templateFit({ machine_types: ["트랙터", "콤바인"] }, "YH6115-P", s)).toBe(2);
    expect(templateFit({ machine_types: ["트랙터"] }, "YR6DZA-F", s)).toBe(0);
    expect(templateFit({}, "YR6DZA-F", s)).toBe(1);
    expect(templateFit({ models: ["YT470"] }, null, s)).toBe(1);
  });

  it("찾기: 이름·부품·품번·부위, 모델을 치면 그 모델에 맞는 템플릿", () => {
    const t = { template_name: "앞차축 시일 교체", category: "미션·차축", machine_types: ["트랙터"], models: ["YT470", "YT490"],
      repair_template_items: [{ parts: { part_name: "오일 시일", part_number: "1A7700-12345" } }] };
    expect(matchesTemplate(t, "앞차축")).toBe(true);
    expect(matchesTemplate(t, "시일")).toBe(true);
    expect(matchesTemplate(t, "1a7700")).toBe(true);
    expect(matchesTemplate(t, "미션")).toBe(true);
    expect(matchesTemplate(t, "yt470a")).toBe(true);
    expect(matchesTemplate(t, "YT5113A")).toBe(false);
    expect(matchesTemplate(t, "엔진오일")).toBe(false);
    expect(modelsLabel(["A1", "B2", "C3"], 2)).toBe("A1 · B2 외 1");
  });
});
