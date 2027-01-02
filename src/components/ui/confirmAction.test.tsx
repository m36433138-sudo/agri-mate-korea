import { act, fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { confirmAction } from "./confirmAction";

function ask() {
  let result!: Promise<boolean>;
  act(() => { result = confirmAction("이 기록을 지울까요?\n되돌릴 수 없어요.", "delete"); });
  return result;
}

it("취소부터 선택하고 중복 요청이나 Esc로는 진행하지 않는다", async () => {
  const result = ask();
  expect(screen.getByRole("alertdialog")).toHaveAccessibleDescription("이 기록을 지울까요?\n되돌릴 수 없어요.");
  expect(screen.getByRole("button", { name: "취소" })).toHaveFocus();
  expect(await confirmAction("다른 작업")).toBe(false);
  await act(async () => { fireEvent.keyDown(document, { key: "Escape" }); });
  expect(await result).toBe(false);
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("지우기를 직접 눌러야만 진행한다", async () => {
  const result = ask();
  const ok = screen.getByRole("button", { name: "지우기" });
  expect(ok).toHaveClass("bg-destructive");
  await act(async () => { fireEvent.click(ok); });
  expect(await result).toBe(true);
});
