import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BookTable } from "./BookTable";
import type { BookCol } from "./bookCols";
import { cardFields } from "./cardFields";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const cols: BookCol<string>[] = [
  { head: "전표일자", key: "date", value: () => "01.02" },
  { head: "계정과목", key: "title", value: () => "상품매출", card: "title" },
  { head: "거래처", key: "p", value: () => "거래처 가" },
  { head: "차변", key: "dr", value: () => null, num: true },
  { head: "대변", key: "cr", value: () => 380000, num: true, card: "value" },
  { head: "적요", key: "memo", value: () => "적요 가" },
  { head: "상태", key: "state", value: (v) => v },
];

it("비어 있는 차변 대신 대변을 강조하고, 상세와 거래 열기를 구분한다", () => {
  vi.stubGlobal("innerWidth", 390);
  const open = vi.fn();
  render(<BookTable label="거래" rows={["예상 · 승인 전 · 확정 아님"]} cols={cols} rowKey={(v) => v} onOpen={open} />);
  expect(screen.getByText("01.02 · 상품매출 · 거래처 가")).toBeVisible();
  expect(screen.getByText("예상 · 승인 전 · 확정 아님")).toBeVisible();
  expect(screen.queryByText("적요 가")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "상세" }));
  expect(screen.getByText("적요 가")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "접기" }));
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /대변.*380,000/ }));
  expect(open).toHaveBeenCalledTimes(1);
});

it.each(["모름", 0])("지정된 잔액 %s을 다른 금액으로 바꾸지 않는다", (amount) => {
  const balance: BookCol<string> = { key: "bal", head: "잔액", num: true, value: () => amount, card: "main" };
  const fields = cardFields([...cols, balance], "", 1);
  expect(fields?.main).toBe(balance);
  expect(fields?.details).toContain(cols[4]);
});

it("세액이 있어도 카드 제목에 붙은 확인 필요 표시를 숨기지 않는다", () => {
  vi.stubGlobal("innerWidth", 390);
  const lines: BookCol<string>[] = [
    { key: "label", head: "구분", grow: true, value: (v) => v, cell: (v) => <span>{v} <span>확인 필요</span></span> },
    { key: "supply", head: "공급가액", num: true, value: () => 300000, card: "value" },
    { key: "vat", head: "세액", num: true, value: () => 30000, card: "main" },
  ];
  render(<BookTable label="매입명세" cols={lines} rows={["신용카드"]} rowKey={(v) => v} />);
  expect(screen.getByText("30,000")).toBeVisible();
  expect(screen.getByText("확인 필요")).toBeVisible();
  expect(screen.queryByText("300,000")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "상세" }));
  expect(screen.getByText("확인 필요")).toBeVisible();
  expect(screen.getByText("300,000")).toBeVisible();
});
