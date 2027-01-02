import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BookTable } from "./BookTable";
import type { BookCol } from "./bookCols";

const rows = [{ id: "a" }, { id: "b" }];
type Row = typeof rows[number];
const col = (key: string, head: string, group?: string): BookCol<Row> => ({ key, head, group, value: (r) => r.id });
const table = { rows, label: "분개장", rowKey: (r: Row) => r.id };
const groups = [col("a", "대체", "차변"), col("b", "계", "차변"), col("c", "대체", "대변")];

describe("장부 용어 풀이", () => {
  it("분개장의 두 Code는 계정과목과 거래처로 구분하고 이름과 열 수를 유지한다", () => {
    const cols = [col("code", "Code"), col("acc", "계정과목"), col("pc", "Code"), col("p", "거래처")];
    render(<BookTable {...table} cols={cols} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(cols.map((c) => c.head));
    expect(screen.getAllByRole("button")).toHaveLength(2);
    for (const name of ["계정과목", "거래처"]) {
      const trigger = screen.getByRole("button", { name: `${name} Code 풀이` });
      fireEvent.click(trigger);
      expect(screen.getByRole("dialog")).toHaveTextContent(name === "계정과목" ? "계정과목을 구분하는 번호" : "거래처마다 붙인 번호");
      fireEvent.click(trigger);
    }
  });

  it("묶음 머리글의 포커스, Enter, Space, Esc는 커서와 체크를 바꾸거나 줄을 열지 않는다", () => {
    const onOpen = vi.fn(), onChange = vi.fn(), onCursor = vi.fn();
    render(<BookTable {...table} cols={groups} select={{ keys: new Set(["a"]), onChange }} onOpen={onOpen} onCursor={onCursor} />);
    const box = screen.getByRole("table").parentElement!;
    const term = screen.getByRole("button", { name: "차변 풀이" });
    fireEvent.focus(term);
    expect(onCursor).toHaveBeenCalledTimes(1);
    expect(onCursor).toHaveBeenLastCalledWith(null);
    fireEvent.focus(box);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.focus(term);
    for (const key of ["Enter", " ", "Escape", "ArrowUp"]) fireEvent.keyDown(term, { key });
    fireEvent.click(term);
    const help = screen.getByRole("dialog");
    expect(help).toHaveTextContent("장부 왼쪽");
    fireEvent.keyDown(help, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onCursor).toHaveBeenLastCalledWith(rows[1]);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledWith(rows[1]);
  });

  it("휴대폰은 같은 용어를 한 번만 보여 주고 카드와 별도로 연다", () => {
    const onOpen = vi.fn();
    vi.stubGlobal("innerWidth", 390);
    try {
      render(<BookTable {...table} cols={[...groups, { ...col("code", "Code"), card: "hide" }]} onOpen={onOpen} />);
      const bar = within(screen.getByRole("group", { name: "용어 풀이" }));
      expect(bar.getAllByRole("button").map((b) => b.textContent)).toEqual(["차변", "대체", "대변"]);
      fireEvent.click(bar.getByRole("button", { name: "대체 풀이" }));
      expect(screen.getByRole("dialog")).toHaveTextContent("현금이 직접 오가지 않은");
      expect(onOpen).not.toHaveBeenCalled();
      fireEvent.click(within(screen.getByRole("list")).getAllByRole("button")[0]);
      expect(onOpen).toHaveBeenCalledWith(rows[0]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
