import { describe, expect, it } from "vitest";
import type { ChatMessage, RoomSummary } from "@/hooks/useMessenger";
import { compose, isPhoto, quoteOf, splitQuote, visibleRooms } from "./chat";

const name = (id: string) => id === "a" ? "직원가" : "직원나";
const room = (id: string, unread: number, group: boolean): RoomSummary => ({
  id, name: id, room_type: group ? "group" : "direct", unread, memberIds: group ? ["a", "b"] : ["a"],
  last_message_at: "", created_by: null, related_customer_id: null, related_machine_id: null,
  last_message_preview: null, myLastReadAt: "",
});
const message: ChatMessage = {
  id: "1", room_id: "x", sender_id: "b", content: "출고\n확인", file_path: null, file_name: null,
  mime_type: null, file_size: null, created_at: "",
};

describe("대화 목록", () => {
  const rooms = [room("A", 1, false), room("B", 0, true), room("C", 2, true)];
  const title = (r: RoomSummary) => r.id;
  it("고정한 방만 위로 올리고 원래 목록은 그대로 둔다", () => {
    expect(visibleRooms(rooms, "전체", "", ["C"], title, name).map((r) => r.id)).toEqual(["C", "A", "B"]);
    expect(rooms.map((r) => r.id)).toEqual(["A", "B", "C"]);
  });
  it("안 읽음과 참여자 검색을 함께 적용한다", () => {
    expect(visibleRooms(rooms, "안 읽음", "직원나", ["B"], title, name)).toEqual([rooms[2]]);
    expect(visibleRooms(rooms, "단체", " b ", [], title, name)).toEqual([rooms[1]]);
  });
});

describe("인용과 첨부", () => {
  it("인용한 글이 다시 인용돼도 바로 전 답만 넣는다", () => {
    const quote = quoteOf(message, name);
    const content = compose("확인했어요.\n감사합니다.", quote);
    expect(splitQuote(content)).toEqual({ quote: "직원나 · 출고 확인", body: "확인했어요.\n감사합니다." });
    expect(quoteOf({ ...message, content }, name)).toBe("직원나 · 확인했어요. 감사합니다.");
  });
  it("파일명만 인용하고 저장소 경로는 넣지 않는다", () => {
    expect(quoteOf({ ...message, content: null, file_name: "작업.jpg", file_path: "private/path" }, name)).toBe("직원나 · 작업.jpg");
    expect(isPhoto("image/jpeg")).toBe(true);
    expect(isPhoto("image/svg+xml")).toBe(false);
  });
  it("일반 글의 줄바꿈과 긴 이모지를 보존한다", () => {
    expect(splitQuote("↪ 안녕\n둘째 줄")).toEqual({ quote: "", body: "↪ 안녕\n둘째 줄" });
    expect(quoteOf({ ...message, content: "👍".repeat(75) }, name)).toBe("직원나 · " + "👍".repeat(72) + "…");
  });
});
