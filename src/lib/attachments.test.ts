import { describe, expect, it } from "vitest";
import { attachmentFitWarning, planterAttachment, planterRows } from "./attachments";

describe("planterAttachment", () => {
  it("약제살포기·묘매트살포기와 조수를 알아본다", () => {
    expect(planterAttachment("PS6D")).toEqual({ name: "약제살포기", rows: "6" });
    expect(planterAttachment(" ps8d-k ")).toEqual({ name: "약제살포기", rows: "8" });
    expect(planterAttachment("TS6DH")).toEqual({ name: "묘매트살포기", rows: "6" });
    expect(planterAttachment("ts8dh")).toEqual({ name: "묘매트살포기", rows: "8" });
  });
  it("다른 모델은 작업기가 아니다", () => {
    expect(planterAttachment("YR8D")).toBeNull();
    expect(planterAttachment("PS4D")).toBeNull();
    expect(planterAttachment("TS10")).toBeNull();
    expect(planterAttachment(null)).toBeNull();
  });
});

describe("planterRows / attachmentFitWarning", () => {
  it("이앙기 조수", () => {
    expect(planterRows("YR6DA")).toBe("6");
    expect(planterRows("yr8dza-f")).toBe("8");
    expect(planterRows("YT5101")).toBeNull();
  });
  it("조수가 맞으면 경고 없음, 다르면 안내", () => {
    expect(attachmentFitWarning("YR6D", "PS6D")).toBeNull();
    expect(attachmentFitWarning("YR8DZA", "TS8DH")).toBeNull();
    expect(attachmentFitWarning("YR8DZA-F", "PS6D")).toContain("YR6D");
    expect(attachmentFitWarning("YT5101", "TS8DH")).toContain("YR8D");
    expect(attachmentFitWarning("YR8D", "로터리")).toBeNull();
  });
});
