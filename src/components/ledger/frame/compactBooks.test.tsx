import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BookTable } from "./BookTable";
import type { BookCol } from "./bookCols";

it("분개장의 보조 번호는 선택한 줄을 따라가고 원래 열과 금액은 남는다", () => {
  const rows = [{ id: "a", code: "101", pc: "00001" }, { id: "b", code: "108", pc: "00002" }];
  const cols: BookCol<typeof rows[number]>[] = [
    { key: "code", head: "Code", value: (r) => r.code },
    { key: "acc", head: "계정과목", value: (r) => r.id },
    { key: "pc", head: "Code", value: (r) => r.pc },
    { key: "p", head: "거래처", value: () => "업체 가" },
    { key: "dr", head: "차변", num: true, value: () => "모름" },
  ];
  const open = vi.fn();
  render(<BookTable label="분개장" compact="journal" cols={cols} rows={rows} rowKey={(r) => r.id} onOpen={open} />);
  const table = screen.getByRole("table");
  expect(within(table).getAllByRole("columnheader")).toHaveLength(5);
  expect(within(table).getAllByText("모름")).toHaveLength(2);
  fireEvent.click(within(table).getByText("a"));
  const detail = screen.getByLabelText("선택한 줄 상세");
  expect(detail).toHaveTextContent("계정과목 Code101거래처 Code00001");
  fireEvent.keyDown(table.parentElement!, { key: "ArrowDown" });
  expect(detail).toHaveTextContent("계정과목 Code108거래처 Code00002");
  expect(open).toHaveBeenCalledTimes(1);
});
