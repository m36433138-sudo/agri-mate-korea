import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildLocIndex, findLoc, parseLocQuery, type LocRow } from "@/lib/partLocation";
import type { InventoryItem } from "./locationData";

vi.mock("./locationData", () => ({
  useLocationParts: (branch: string, codes: string[]) => ({
    isFetching: false, isError: false, refetch: vi.fn(),
    data: new Map(codes.map((c) => [c, { id: c, branch, part_code: c, part_name: `이름 ${c}`, quantity: c === "A-3" ? 0 : 2, min_stock: 1, location_main: null, location_sub: null, alt_part_code: null, sales_price: 1000 } as InventoryItem])),
  }),
}));
import { LocationBoard, LocationColumns } from "./LocationBoard";

const row = (part_code: string, location_main: string, quantity = 2): LocRow => ({ part_code, location_main, location_sub: null, quantity });
const index = buildLocIndex([row("A-1", "Q10-1"), row("A-2", "Q1-10"), row("A-3", "Q1-4", 0), row("A-4", "Q1-4"), row("A-5", "Q2-1"), ...[1, 2, 3, 4, 5].map((i) => row(`B-${i}`, `S1-${i}`))]);
const onSearch = vi.fn(), noop = vi.fn();
const show = (text: string) => render(<MemoryRouter><LocationBoard branch="강진" hit={findLoc(index, parseLocQuery(text)!)!} onSearch={onSearch} held={new Map()} onEdit={noop} onFamily={noop} onTips={noop} /></MemoryRouter>);
const codes = () => screen.getAllByText(/^이름 /).map((e) => e.textContent);

describe("위치 화면", () => {
  beforeEach(() => vi.clearAllMocks());
  it("열을 열면 앞 번호 목록과 부품이 숫자 순서로 나온다", () => {
    show("Q열");
    expect(within(screen.getByRole("group", { name: "Q열 앞 번호" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Q14~10번 · 3종", "Q21번 · 1종", "Q101번 · 1종"]);
    expect(codes()).toEqual(["이름 A-3", "이름 A-4", "이름 A-2", "이름 A-5", "이름 A-1"]);
    fireEvent.click(screen.getByRole("button", { name: /^Q10/ }));
    expect(onSearch).toHaveBeenCalledWith("Q10");
  });
  it("위치 하나를 찾으면 그 자리 부품을 먼저, 아래에 Q1 전체를 보여 준다", () => {
    show("q1-4");
    expect(screen.getByText("강진 · 부품 2종")).toBeInTheDocument();
    expect(codes()).toEqual(["이름 A-3", "이름 A-4", "이름 A-3", "이름 A-4", "이름 A-2"]);
    fireEvent.click(screen.getByRole("button", { name: "재고 있는 것만" }));
    expect(codes()).toEqual(["이름 A-3", "이름 A-4", "이름 A-4", "이름 A-2"]);
  });
  it("빈 자리는 알려 주고, 목록 끝에서 옆 번호로 옮긴다", () => {
    show("Q1-7");
    expect(screen.getByText(/Q1-7에 적힌 부품은 없어요/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Q2" }).at(-1)!);
    expect(onSearch).toHaveBeenCalledWith("Q2");
  });
  it("검색 전에는 열 목록이 나오고 부품이 적은 열은 접혀 있다", () => {
    const few = buildLocIndex([...[1, 2, 3, 4, 5].map((i) => row(`B-${i}`, `S1-${i}`)), row("C-1", "JV10-1")]);
    render(<LocationColumns index={few} onSearch={onSearch} />);
    expect(screen.queryByText("JV")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "적게 적힌 열 1개 더 보기" }));
    fireEvent.click(screen.getByText("JV"));
    expect(onSearch).toHaveBeenCalledWith("JV열");
  });
});
