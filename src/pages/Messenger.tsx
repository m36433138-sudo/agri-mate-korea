import { useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, MessageCircle, MessageSquarePlus, Pin, Search, X } from "lucide-react";
import { PageHeader } from "@/components/page/PageParts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUserRole } from "@/hooks/useUserRole";
import { useChatRooms, useChatStaff, useMessengerActions, type RoomSummary } from "@/hooks/useMessenger";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { ChatAvatar } from "@/components/messenger/ChatAvatar";
import { ChatPane } from "@/components/messenger/ChatPane";
import { NewRoomDialog, SearchDialog } from "@/components/messenger/ChatDialogs";
import { compose, emptyDraft, roomTime, visibleRooms, type Draft, type RoomFilter } from "@/components/messenger/chat";

export default function Messenger() {
  const { userId, isCustomer, isLoading } = useUserRole();
  if (isCustomer) return <Navigate to="/" replace />;
  if (isLoading || !userId) return <p className="p-6 text-sm text-muted-foreground">대화를 불러오는 중…</p>;
  return <Inbox key={userId} userId={userId} />;
}

function readPins(key: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
  } catch { return []; }
}

function Inbox({ userId }: { userId: string }) {
  const { rooms, isLoading, isFetching, isError, refetch } = useChatRooms();
  const { data: staff = [] } = useChatStaff();
  const { sendMessage } = useMessengerActions();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const roomId = params.get("room");
  const room = rooms.find((r) => r.id === roomId);
  const [target, setTarget] = useState<{ roomId: string; id: string }>();
  const [creating, setCreating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [filter, setFilter] = useState<RoomFilter>("전체");
  const storageKey = "messenger-pins:" + userId;
  const [pins, setPins] = useState(() => readPins(storageKey));
  // 대화 내용과 파일은 저장소에 남기지 않는다. 전송 중 다른 방을 열어도 보낸 방만 비운다.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [pending, setPending] = useState<Set<string>>(new Set());
  const nameOf = (id: string) => staff.find((s) => s.user_id === id)?.display_name ?? "알 수 없음";
  const title = (r: RoomSummary) => {
    if (r.room_type === "group") return r.name || "단체 대화방";
    const other = r.memberIds.find((id) => id !== userId);
    return other ? nameOf(other) : "1:1 대화";
  };
  const shown = visibleRooms(rooms, filter, keyword, pins, title, nameOf);
  const open = (id?: string, messageId?: string) => {
    const next = new URLSearchParams(params);
    if (id) next.set("room", id); else next.delete("room");
    setTarget(id && messageId ? { roomId: id, id: messageId } : undefined);
    setParams(next, { replace: !!roomId });
  };
  const togglePin = (id: string) => {
    const next = pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id];
    setPins(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { toast({ title: "이 화면을 닫을 때까지만 고정 상태를 유지해요." }); }
  };
  const change = (id: string, patch: Partial<Draft>) =>
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] ?? emptyDraft), ...patch } }));
  const send = async (id: string, draft: Draft, quote?: string) => {
    if (pending.has(id) || (!draft.text.trim() && !draft.file)) return;
    setPending((prev) => new Set(prev).add(id));
    try {
      await sendMessage.mutateAsync({ roomId: id, content: compose(draft.text, quote), file: draft.file });
      setDrafts((prev) => prev[id] === draft ? { ...prev, [id]: emptyDraft } : prev);
    } catch {
      toast({ title: "메시지를 보내지 못했어요", description: "입력 내용은 남아 있어요. 다시 보내 주세요.", variant: "destructive" });
    } finally {
      setPending((prev) => { const next = new Set(prev); next.delete(id); return next; });
    }
  };

  return (
    <div className="flex h-[calc(100dvh-56px-var(--sat)-var(--sab)-6rem)] min-h-[16rem] flex-col gap-4 sm:max-md:h-[calc(100dvh-56px-var(--sat)-var(--sab)-7rem)] md:h-[calc(100dvh-56px-var(--sat)-4rem)]">
      <PageHeader title="사내 메신저" className={cn("shrink-0 items-center", roomId && "hidden md:flex")} actions={<>
        <Button variant="outline" className="size-11 w-11 rounded-xl bg-card lg:w-auto" aria-label="메시지 검색" onClick={() => setSearching(true)}>
          <Search /><span className="hidden lg:inline">메시지 검색</span>
        </Button>
        <Button className="h-11 rounded-xl px-3 sm:px-4" onClick={() => setCreating(true)}><MessageSquarePlus />새 대화</Button>
      </>} />
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 overflow-hidden rounded-2xl border bg-card shadow-sm md:grid-cols-[minmax(16rem,32%)_minmax(0,1fr)]">
        <section aria-label="대화방 목록" className={cn("flex min-h-0 min-w-0 flex-col md:border-r", roomId && "hidden md:flex")}>
          <div className="space-y-3 border-b p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
              <Input className="h-10 rounded-xl border-0 bg-muted pl-9 pr-9 text-sm shadow-none" value={keyword} aria-label="대화방 또는 참여자 검색" placeholder="대화방 또는 참여자 검색" onChange={(e) => setKeyword(e.target.value)} />
              {keyword && <button className="absolute right-0 top-0 grid size-10 place-items-center" aria-label="검색어 지우기" onClick={() => setKeyword("")}><X className="size-4" /></button>}
            </div>
            <div className="flex gap-1.5" role="group" aria-label="대화방 필터">
              {(["전체", "안 읽음", "단체"] as const).map((f) => (
                <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}
                  className={cn("h-9 rounded-full px-3.5 text-[13px] font-semibold transition-colors", f === filter ? "bg-foreground text-background" : "bg-muted/70 text-muted-foreground hover:text-foreground")}>{f}</button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
            {isLoading || isError || !shown.length ? (
              <div className="px-3 py-10 text-center text-sm text-muted-foreground">
                {isLoading ? "불러오는 중…" : isError ? <button className="underline" onClick={() => refetch()}>대화방 다시 불러오기</button>
                  : keyword.trim() ? "일치하는 대화방이 없어요." : filter === "안 읽음" ? "모두 읽었어요." : "새 대화로 이야기를 시작해 보세요."}
              </div>
            ) : shown.map((r) => {
              const label = title(r), group = r.room_type === "group", draft = drafts[r.id];
              const preview = r.id !== roomId && (draft?.text.trim() || draft?.file?.name);
              return <button key={r.id} aria-current={r.id === roomId ? "true" : undefined} onClick={() => open(r.id)}
                className={cn("flex w-full items-center gap-3 rounded-xl px-2.5 py-3.5 text-left transition-colors", roomId === r.id ? "bg-primary/10" : "hover:bg-muted/70")}>
                <ChatAvatar name={label} group={group} />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[15px] font-semibold">{label}</span>
                    {group && <span className="text-xs text-muted-foreground">{r.memberIds.length}</span>}
                    {pins.includes(r.id) && <Pin aria-label="고정됨" className="size-3.5 shrink-0 rotate-45 text-primary" />}
                    <time className="ml-auto shrink-0 text-[11px] text-muted-foreground">{roomTime(r.last_message_at)}</time>
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] text-muted-foreground">{preview && <span className="font-medium text-primary">작성 중 · </span>}{preview || r.last_message_preview || "새 대화방"}</span>
                    {r.unread > 0 && <span aria-label={`안 읽은 메시지 ${r.unread}개`} className="min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] font-bold leading-5 text-primary-foreground">{r.unread}</span>}
                  </span>
                </span>
              </button>;
            })}
          </div>
        </section>
        {room ? <ChatPane key={room.id} room={room} userId={userId} title={title(room)} nameOf={nameOf}
          pinned={pins.includes(room.id)} onPin={() => togglePin(room.id)} onBack={() => open()}
          onLeft={() => { if (pins.includes(room.id)) togglePin(room.id); change(room.id, { ...emptyDraft, reply: undefined }); open(); }}
          target={target?.roomId === room.id ? target : undefined} onSearch={() => setSearching(true)}
          draft={drafts[room.id] ?? emptyDraft} onChange={(patch) => change(room.id, patch)}
          pending={pending.has(room.id)} onSend={(draft, quote) => send(room.id, draft, quote)} />
          : <div className={cn("flex-col items-center justify-center gap-3 bg-muted/40 p-6 text-center", roomId ? "flex" : "hidden md:flex")}>
            <div className="grid size-16 place-items-center rounded-3xl bg-primary/10 text-primary"><MessageCircle className="size-8" /></div>
            <p className="font-semibold">{roomId ? isFetching ? "대화방을 여는 중…" : "대화방을 찾을 수 없어요." : "대화방을 선택해 주세요"}</p>
            {roomId ? <Button variant="outline" onClick={() => open()}><ArrowLeft />목록으로</Button> : <Button variant="outline" onClick={() => setCreating(true)}><MessageSquarePlus />새 대화 시작</Button>}
          </div>}
      </div>
      <NewRoomDialog open={creating} onOpenChange={setCreating} onCreated={(id) => open(id)} />
      <SearchDialog open={searching} onOpenChange={setSearching} rooms={rooms} roomTitle={title} nameOf={nameOf}
        onJump={(id, messageId) => { open(id, messageId); setSearching(false); }} />
    </div>
  );
}
