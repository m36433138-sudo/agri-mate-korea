import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { JD_PAGES } from "@/lib/jdPages";
import { jdPlace } from "@/lib/jdParts";
import { jdBoard } from "@/lib/jdSections";
import { JdBoard } from "./JdBoard";

const words = JD_PAGES.PC4686.split(" "), first = (group: string) => Number(words[words.indexOf(group) - 1]);
const sheet = (page: number, title: string) => ({ title: `p.${page} ${title} (6115M)`, image_path: `pdf-import/1700000000000-${page}-a.webp`, model_name: "6115M", catalog_edition: "PC4686" });
const show = (titles: [string, string][], sec: string) => {
  const board = jdBoard(titles.map(([group, title]) => sheet(first(group), title)))!, onGo = vi.fn();
  render(<JdBoard board={board as never} place={jdPlace(board, sec) as never} onGo={onGo} />);
  return { board, onGo };
};

describe("존디어 부위 그림판의 돌아가는 길", () => {
  it("묶음이 하나뿐인 부위에서 부품을 골라도 그 묶음 전체로 돌아간다", () => {
    const { board, onGo } = show([["ra-diff", "Differential Housing"], ["ra-diff", "Differential Lock"]], "ra-diff_house");
    const up = screen.getByRole("button", { name: "뒤차축 · 브레이크" });
    expect(up).toBeEnabled();
    fireEvent.click(up);
    expect(onGo).toHaveBeenCalledWith("ra");
    expect(jdPlace(board, "ra")).toMatchObject({ group: { key: "ra-diff" }, part: null });
    expect(jdPlace(board, "ra").sheets).toHaveLength(2);
  });
  it("부품을 고르기 전에는 더 올라갈 곳이 없어 눌리지 않는다", () => {
    show([["ra-diff", "Differential Housing"], ["ra-diff", "Differential Lock"]], "ra");
    expect(screen.getByRole("button", { name: "뒤차축 · 브레이크" })).toBeDisabled();
  });
  it("묶음이 여럿이면 묶음 이름과 부위 이름이 따로 돌아간다", () => {
    const { onGo } = show([["ra-diff", "Differential Housing"], ["ra-diff", "Differential Lock"], ["ra-brake", "Brake Disk"]], "ra-diff_house");
    fireEvent.click(screen.getByRole("button", { name: "뒤차축 · 브레이크" }));
    expect(onGo).toHaveBeenLastCalledWith("ra");
    fireEvent.click(screen.getAllByRole("button").filter((b) => b.closest("nav"))[2]);
    expect(onGo).toHaveBeenLastCalledWith("ra-diff");
  });
});
