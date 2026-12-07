import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/lib/priceLookup", async (orig) => {
  const real = await orig<typeof import("@/lib/priceLookup")>();
  return {
    ...real,
    fetchPriceLookup: vi.fn(async (parts: Parameters<typeof real.buildPriceRows>[0]) => real.buildPriceRows(
      parts,
      [{ id: "1", part_code: "1A0000-11700", alt_part_code: null, part_name: "핀", branch: "장흥", quantity: 12, location_main: "JE7", location_sub: null, purchase_price: null, sales_price: 60800 }],
      [{ part_code: "1A0000-11800", part_name: "TAPE", supply_price: 6650 }],
      [],
    )),
  };
});

import PartPriceLookup from "./PartPriceLookup";

describe("PartPriceLookup", () => {
  it("붙여 넣은 번호를 조회해 판매가·근거·재고를 보여 준다", async () => {
    render(<PartPriceLookup />);
    fireEvent.change(screen.getByLabelText("부품번호 목록"), { target: { value: "묶음\n1A0000-11700\t핀\n1A0000-11800\t테이프\n9Z0000-00000" } });
    fireEvent.click(screen.getByRole("button", { name: /3개 조회/ }));
    await waitFor(() => expect(screen.getByText("가격 찾음 2")).toBeInTheDocument());
    expect(screen.getByText("못 찾음 1")).toBeInTheDocument();
    expect(screen.getAllByText("60,800").length).toBeGreaterThan(0);
    expect(screen.getAllByText("9,900").length).toBeGreaterThan(0);
    expect(screen.getAllByText("묶음").length).toBeGreaterThan(0);
  });
});
