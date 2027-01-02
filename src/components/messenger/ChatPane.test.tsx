import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
const q = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/useMessenger", () => ({
  useChatMessages: () => q.value,
  useMessengerActions: () => new Proxy({}, { get: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }) }),
}));
import { ChatPane } from "./ChatPane";
import { emptyDraft } from "./chat";

const msg = (id: string) => ({ id, room_id: "r", sender_id: "b", content: `글 ${id}`, created_at: "2027-01-02T01:00:00Z" });
const state = (ids: string[], isFetching: boolean) => ({ data: ids.map(msg), isLoading: false, isFetching, isError: false, refetch: vi.fn() });
const pane = (target: { roomId: string; id: string }) => <ChatPane room={{ id: "r", name: null, room_type: "direct", memberIds: ["a", "b"], unread: 0, last_message_at: "2027-01-02T01:00:00Z", last_read_at: "2027-01-02T02:00:00Z" } as never}
  userId="a" title="직원B" nameOf={() => "직원B"} pinned={false} onPin={vi.fn()} onBack={vi.fn()} onLeft={vi.fn()} target={target as never} onSearch={vi.fn()} draft={emptyDraft} onChange={vi.fn()} pending={false} onSend={vi.fn()} />;
beforeEach(() => toast.mockClear());

it("옛 목록으로 열려도 새 글을 다 받은 뒤 찾은 메시지로 간다", () => {
  const target = { roomId: "r", id: "new" };
  q.value = state(["old"], true);
  const { rerender } = render(pane(target));
  expect(toast).not.toHaveBeenCalled();
  q.value = state(["old", "new"], false);
  rerender(pane(target));
  expect(screen.getByText("글 new")).toBeVisible();
  expect(toast).not.toHaveBeenCalled();
});
it("다 받았는데도 없으면 알려 준다", () => {
  q.value = state(["old"], false);
  render(pane({ roomId: "r", id: "gone" }));
  expect(toast).toHaveBeenCalledOnce();
});
