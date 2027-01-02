import type { ChatMessage, RoomSummary } from "@/hooks/useMessenger";

export type Draft = { text: string; file: File | null; reply?: string };
export const emptyDraft: Draft = { text: "", file: null };
export type RoomFilter = "전체" | "안 읽음" | "단체";
export type NameOf = (id: string) => string;

export function visibleRooms(rooms: RoomSummary[], filter: RoomFilter, keyword: string, pins: string[], title: (r: RoomSummary) => string, nameOf: NameOf) {
  const term = keyword.trim().toLowerCase();
  const matches = rooms.filter((room) => {
    if (filter === "안 읽음" && !room.unread) return false;
    if (filter === "단체" && room.room_type !== "group") return false;
    return !term || [title(room), ...room.memberIds.map(nameOf)].some((s) => s.toLowerCase().includes(term));
  });
  return matches.sort((a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)));
}

export function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
}
export function dayOf(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
}
export function roomTime(iso: string) {
  const d = new Date(iso), today = new Date();
  if (d.toDateString() === today.toDateString()) return timeOf(iso);
  today.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "어제";
  return d.toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
}

export function fileSize(bytes: number | null) {
  if (!bytes) return "";
  return bytes < 1048576 ? Math.ceil(bytes / 1024) + " KB" : (bytes / 1048576).toFixed(1) + " MB";
}

// 이전 앱이나 푸시에서도 읽히는 한 줄 인용. 원문을 가져오기 위한 별도 권한이나 주소가 필요 없다.
export function splitQuote(text: string | null) {
  const value = text ?? "";
  const end = value.indexOf("\n");
  if (end > 2 && value.startsWith("↪ ") && value.slice(2, end).includes(" · ")) {
    return { quote: value.slice(2, end), body: value.slice(end + 1) };
  }
  return { quote: "", body: value };
}

export function quoteOf(message: ChatMessage, nameOf: NameOf) {
  const sample = (splitQuote(message.content).body || message.file_name || "첨부파일").replace(/\s+/g, " ").trim();
  const chars = Array.from(sample);
  return nameOf(message.sender_id).replace(/\s+/g, " ") + " · " + chars.slice(0, 72).join("") + (chars.length > 72 ? "…" : "");
}

export function compose(text: string, quote?: string) {
  return quote ? "↪ " + quote + "\n" + text.trim() : text.trim();
}

export function isPhoto(mime?: string | null) {
  return /^image\/(jpeg|png|gif|webp|avif)$/i.test(mime ?? "");
}
