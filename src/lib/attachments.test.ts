import { describe, expect, it } from "vitest";
import { attachmentFitWarning, planterAttachment, planterSeries } from "./attachments";

describe("planterAttachment", () => {
  it("약제살포기·묘매트살포기와 조수를 알아본다", () => {
    expect(planterAttachment("PS6D")).toEqual({ name: "약제살포기", rows: "6", hosts: ["YR6D"] });
    expect(planterAttachment(" ps8d-k ")).toEqual({ name: "약제살포기", rows: "8", hosts: ["YR8D"] });
    expect(planterAttachment("TS6DH")).toEqual({ name: "묘매트살포기", rows: "6", hosts: ["YR6D"] });
    expect(planterAttachment("ts8dh")).toEqual({ name: "묘매트살포기", rows: "8", hosts: ["YR8D"] });
  });
  it("26년 신형 TS06·TS08은 YR06·YR08에 다는 살포기다", () => {
    expect(planterAttachment("TS08")).toEqual({ name: "묘매트살포기", rows: "8", hosts: ["YR08"] });
    expect(planterAttachment("ts 06")).toEqual({ name: "묘매트살포기", rows: "6", hosts: ["YR06"] });
    expect(planterAttachment("PS01")).toEqual({ name: "약제살포기", rows: "6·8", hosts: ["YR06", "YR08"] });
    expect(planterAttachment("TS080")).toBeNull();
    expect(planterAttachment("PS100")).toBeNull();
    expect(planterAttachment("TS60")).toBeNull();
  });
  it("다른 모델은 작업기가 아니다", () => {
    expect(planterAttachment("YR8D")).toBeNull();
    expect(planterAttachment("PS4D")).toBeNull();
    expect(planterAttachment("TS10")).toBeNull();
    expect(planterAttachment(null)).toBeNull();
  });
});

describe("planterSeries / attachmentFitWarning", () => {
  it("살포기를 다는 이앙기로 본 모델", () => {
    expect(planterSeries("YR6DA")).toBe("YR6D");
    expect(planterSeries("yr8dza-f")).toBe("YR8D");
    expect(planterSeries("YR08G-F")).toBe("YR08");
    expect(planterSeries("YR06TG-F")).toBe("YR06");
    expect(planterSeries("YR60D")).toBeNull();
    expect(planterSeries("YT5101")).toBeNull();
  });
  it("조수가 맞으면 경고 없음, 다르면 안내", () => {
    expect(attachmentFitWarning("YR6D", "PS6D")).toBeNull();
    expect(attachmentFitWarning("YR8DZA", "TS8DH")).toBeNull();
    expect(attachmentFitWarning("YR8DZA-F", "PS6D")).toContain("YR6D");
    expect(attachmentFitWarning("YT5101", "TS8DH")).toContain("YR8D");
    expect(attachmentFitWarning("YR8D", "로터리")).toBeNull();
  });
  it("신형 살포기는 같은 조수라도 옛 이앙기에 안 맞는다", () => {
    expect(attachmentFitWarning("YR08-F", "TS08")).toBeNull();
    expect(attachmentFitWarning("YR06G-F", "TS06")).toBeNull();
    expect(attachmentFitWarning("YR8DZA-F", "TS08")).toBe("TS08는 YR08 전용이에요. 이 기계(YR8D)와는 안 맞아요.");
    expect(attachmentFitWarning("YR08-F", "TS8DH")).toContain("YR8D 전용");
    expect(attachmentFitWarning("YR06-F", "PS01")).toBeNull();
    expect(attachmentFitWarning("YR08G-F", "PS01")).toBeNull();
    expect(attachmentFitWarning("YR8D", "PS01")).toContain("맞는지 확인해 주세요");
    expect(attachmentFitWarning("YR06-F", "TS08")).toContain("이 기계는 6조 이앙기라 YR08 (8조 이앙기)");
  });
});
