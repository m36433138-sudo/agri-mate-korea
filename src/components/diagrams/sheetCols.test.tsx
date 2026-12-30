import { createRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { COLS_KEY, colsFor, setSheetCols } from "./sheetCols";
import { SheetSize } from "./SheetSize";

const width = (n: number) => { Object.defineProperty(window, "innerWidth", { value: n, configurable: true, writable: true }); };
afterEach(() => { act(() => { width(360); setSheetCols(2); }); localStorage.clear(); width(1024); });

describe("도면 그림 크기", () => {
  it("고르지 않았으면 화면 너비에 맞춘다", () => {
    expect([360, 412, 800].map((w) => colsFor(null, w))).toEqual([2, 3, 4]);
  });
  it("휴대폰과 PC를 따로 기억하고, 깨졌거나 넘치는 값은 바로잡는다", () => {
    const raw = JSON.stringify({ phone: 1, wide: 6 });
    expect([colsFor(raw, 360), colsFor(raw, 1280)]).toEqual([1, 6]);
    expect(colsFor("{", 360)).toBe(2);
    expect(colsFor("null", 360)).toBe(2);
    expect(colsFor(JSON.stringify({ phone: 99 }), 360)).toBe(4);
    expect(colsFor(JSON.stringify({ phone: "3" }), 360)).toBe(2);
  });
  it("+는 크게(적게), −는 작게(많이), 끝에서는 멈추고 이 기기에 적는다", () => {
    width(360);
    render(<SheetSize grid={createRef<HTMLElement>()} />);
    expect(screen.getByText("2개씩")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("그림 크게"));
    expect(screen.getByText("1개씩")).toBeTruthy();
    expect((screen.getByLabelText("그림 크게") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("그림 작게"));
    fireEvent.click(screen.getByLabelText("그림 작게"));
    expect(JSON.parse(localStorage.getItem(COLS_KEY)!)).toEqual({ phone: 3 });
  });
});
