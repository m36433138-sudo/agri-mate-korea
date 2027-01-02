import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Composer } from "./Composer";
import { emptyDraft } from "./chat";

afterEach(cleanup);

it("한글 조합 중이나 줄바꿈에는 보내지 않고, Enter로 한 번만 보낸다", () => {
  const send = vi.fn();
  const draft = { ...emptyDraft, text: "출고 확인" };
  const { rerender } = render(<Composer draft={draft} pending={false} onChange={vi.fn()} onSend={send} />);
  const field = screen.getByRole("textbox");
  fireEvent.keyDown(field, { key: "Enter", isComposing: true });
  fireEvent.keyDown(field, { key: "Enter", keyCode: 229 });
  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
  fireEvent.keyDown(field, { key: "Enter", repeat: true });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: "Enter" });
  expect(send).toHaveBeenCalledWith(draft, undefined);
  rerender(<Composer draft={draft} pending onChange={vi.fn()} onSend={send} />);
  fireEvent.keyDown(field, { key: "Enter" });
  expect(send).toHaveBeenCalledTimes(1);
});

it("답장 원문이 사라졌을 때 인용 없이 보내지 않는다", () => {
  const change = vi.fn();
  render(<Composer draft={{ ...emptyDraft, text: "네", reply: "missing" }} pending={false} onChange={change} onSend={vi.fn()} />);
  expect(screen.getByRole("button", { name: "메시지 보내기" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "답장 취소" }));
  expect(change).toHaveBeenCalledWith({ reply: undefined });
});

it("글 없이 첨부만 보낼 수 있고 취소해도 작성 중인 글을 지우지 않는다", () => {
  const change = vi.fn();
  const draft = { text: "", file: new File(["예시"], "점검표.txt") };
  render(<Composer draft={draft} pending={false} onChange={change} onSend={vi.fn()} />);
  expect(screen.getByRole("button", { name: "메시지 보내기" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "첨부 취소" }));
  expect(change).toHaveBeenCalledWith({ file: null });
});
