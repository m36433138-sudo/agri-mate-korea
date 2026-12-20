import { expect, it } from "vitest";
import type { SheetRow } from "@/types/operations";
import { boardView } from "./boardView";

const row = (status_label: string, fields: Partial<SheetRow> = {}) =>
  ({ status_label, _branch: "장흥", 수리기사: "직원A", ...fields }) as SheetRow;

it("지점과 기사를 함께 고르면 혼합 수리도 보험 건수에 한 번만 포함해요", () => {
  const mixed = row("수리중", { _insuranceWork: true, _generalWork: true });
  const rows = [mixed, row("수리대기"), row("수리중", { _branch: "강진", _insuranceWork: true }),
    row("보류", { 수리기사: "직원B", _insuranceWork: true })];
  const view = boardView(rows, { branch: "장흥", techFilter: "직원A", insOnly: true });
  expect(view.insuranceCount).toBe(1);
  expect(view.rowsFor("전체")).toEqual([mixed]);
  expect(view.rowsFor("수리중")).toEqual([mixed]);
  expect(view.rowsFor("보류")).toHaveLength(0);
});

it("기존 단계 순서와 같은 단계의 행 순서를 유지하고 부품대기는 날짜로 분류해요", () => {
  const hold = row("보류");
  const first = row("부품대기", { 수리시작일: "2026. 1. 1" });
  const next = row("수리중");
  const waiting = row("입고대기", { 수리기사: "" });
  const view = boardView([hold, first, next, waiting], { branch: "전체", techFilter: "전체", insOnly: false });
  expect(view.rowsFor("전체")).toEqual([waiting, first, next, hold]);
  expect(view.rowsFor("수리중")).toEqual([first, next]);
});
