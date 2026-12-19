import { createElement } from "react";
import { fireEvent, render, screen, within, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/preview/App";

const click = (name: string | RegExp) => fireEvent.click(screen.getByText(name));
const select = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const inModal = () => within(screen.getByRole("dialog"));

describe("CSGM 2.0 별도 시안", () => {
  beforeEach(() => {
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("fetch", vi.fn());
    // jsdom에는 네이티브 dialog의 열기와 닫기가 없어요.
    Object.assign(HTMLDialogElement.prototype, {
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
      },
    });
    render(createElement(App));
  });
  afterEach(() => {
    cleanup();
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("직무별 바로가기와 지점별 작업을 분리한다", () => {
    select("직무 변경", "사무팀");
    expect(screen.getByText("입금 등록")).toBeVisible();
    select("직무 변경", "기사팀");
    expect(screen.getByText("수리 입력")).toBeVisible();
    select("지점 변경", "강진");
    expect(screen.queryByText("냉각수 누수 및 과열 점검")).toBeNull();
    expect(screen.getAllByText(/냉각 팬 소음/).length).toBeGreaterThan(0);
  });

  it("작업에서 공용 도면을 열 때 모델과 제조번호를 유지한다", () => {
    click(/냉각수 누수/);
    fireEvent.click(inModal().getByText("부품 도면"));
    expect(screen.getByLabelText("도면 모델")).toHaveValue("YT5113AR");
    expect(screen.getByText(/기준 이상/)).toHaveTextContent("F740691");
    fireEvent.click(screen.getByLabelText("도면 번호 10"));
    click("수리 입력에 담기");
    expect(inModal().getByLabelText("작업 선택")).toHaveValue("1");
    expect(inModal().getByText(/1A8061-99050/)).toBeVisible();
    select("작업 상태", "수리완료");
    click("시안에 저장");
    expect(inModal().queryByText(/입고를 기다/)).toBeNull();
    expect(inModal().getByText("1A8061-99050")).toBeVisible();
    fireEvent.click(inModal().getByLabelText("닫기"));
    fireEvent.click(screen.getByLabelText("도면 번호 16"));
    click("수리 입력에 담기");
    expect(inModal().getByLabelText("작업 상태")).toHaveValue("수리완료");
    click("시안에 저장");
    expect(inModal().getByText("1A8061-99050")).toBeVisible();
    expect(inModal().getByText("119255-44660")).toBeVisible();
  });

  it("접두어 없는 존디어 번호로 검색하고, 제조사를 바꾸면 이전 기계에 담지 않는다", () => {
    fireEvent.click(screen.getByLabelText("통합 검색"));
    select("통합 검색어", "al12345");
    click(/JD-AL12345/);
    expect(screen.getByLabelText("도면 모델")).toHaveValue("6155M");
    fireEvent.click(screen.getByRole("button", { name: "얀마" }));
    select("도면 모델", "YT5113AR");
    click("수리 입력에 담기");
    expect(inModal().getByLabelText("작업 선택")).toHaveValue("1");
    expect(inModal().queryByText(/6155M/)).toBeNull();
  });

  it("가상 작업은 새로 열면 사라지고, 등록되지 않은 기종에 다른 도면을 대신 띄우지 않는다", () => {
    click("작업 등록");
    select("요청 사항", "점검 예시");
    fireEvent.click(inModal().getByRole("button", { name: "작업 등록" }));
    expect(inModal().getByText("점검 예시")).toBeVisible();
    cleanup();
    render(createElement(App));
    expect(screen.queryByText("점검 예시")).toBeNull();
    fireEvent.click(screen.getAllByText("YH1150")[0]);
    fireEvent.click(inModal().getByText("부품 도면"));
    expect(inModal().getByText(/예시 도면이 없어요/)).toBeVisible();
  });
});
