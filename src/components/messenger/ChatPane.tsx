import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, EllipsisVertical, LogOut, Pin, PinOff, Search, Tractor, User, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { confirmAction } from "@/components/ui/confirmAction";
import { useChatMessages, useMessengerActions, type RoomSummary, type ChatMessage } from "@/hooks/useMessenger";
import { useToast } from "@/hooks/use-toast";
import { ChatAvatar } from "./ChatAvatar";
import { Composer } from "./Composer";
import { MessageBubble } from "./MessageBubble";
import { dayOf, quoteOf, type Draft, type NameOf } from "./chat";

type Props = {
  room: RoomSummary; title: string; userId: string; nameOf: NameOf; pinned: boolean; onPin: () => void;
  onBack: () => void; onLeft: () => void; onSearch: () => void; target?: { roomId: string; id: string };
  draft: Draft; pending: boolean; onChange: (patch: Partial<Draft>) => void;
  onSend: (draft: Draft, quote?: string) => void;
};
const none: ChatMessage[] = [];
const atEnd = (el: HTMLDivElement) => el.scrollHeight - el.scrollTop - el.clientHeight < 48;

export function ChatPane({ room, title, userId, nameOf, pinned, onPin, onBack, onLeft, onSearch, target, draft, pending, onChange, onSend }: Props) {
  const { data: messages = none, isLoading, isFetching, isError, refetch } = useChatMessages(room.id);
  const { markRead, deleteMessage, leaveRoom } = useMessengerActions();
  const { toast } = useToast();
  const [people, setPeople] = useState(false);
  const [latest, setLatest] = useState(false);
  const [highlight, setHighlight] = useState("");
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const previous = useRef<string>();
  const jumped = useRef<Props["target"]>();
  const lastRead = useRef("");
  const [openedAt] = useState(() => room.unread ? Date.parse(room.myLastReadAt) || 0 : Infinity);
  const firstUnread = messages.find((m) => m.sender_id !== userId && Date.parse(m.created_at) > openedAt);
  const last = messages.at(-1);
  const original = messages.find((m) => m.id === draft.reply);
  const group = room.room_type === "group";
  const goDown = () => {
    const el = viewport.current;
    if (el) el.scrollTop = el.scrollHeight;
    following.current = true;
    setLatest(false);
  };
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || isLoading || isError) return;
    const first = previous.current === undefined;
    const changed = previous.current !== last?.id;
    previous.current = last?.id ?? "";
    if (target && jumped.current !== target) {
      const row = document.getElementById("message-" + target.id);
      // 기기에 남은 옛 목록이면 새로 받는 중이다. 다 받은 뒤 한 번 더 찾는다
      if (row || !isFetching) jumped.current = target;
      if (row && el.contains(row)) {
        el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - (el.clientHeight - row.offsetHeight) / 2;
        following.current = atEnd(el);
        setLatest(!following.current);
        setHighlight(target.id);
        return;
      }
      if (!isFetching) toast({ title: "이 메시지는 현재 대화에서 찾을 수 없어요." });
    }
    if (first || (changed && (following.current || last?.sender_id === userId))) goDown();
    else if (changed) setLatest(true);
  }, [last?.id, last?.sender_id, userId, isLoading, isFetching, isError, target, toast]);
  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(""), 4000);
    return () => window.clearTimeout(timer);
  }, [highlight, target]);
  useEffect(() => {
    const el = viewport.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(() => { if (following.current) el.scrollTop = el.scrollHeight; });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  const read = markRead.mutate;
  useEffect(() => {
    if (!room.unread || !last || isError || latest) return;
    const mark = () => {
      if (document.hidden || !following.current || lastRead.current === last.id) return;
      lastRead.current = last.id;
      read(room.id, { onError: () => { lastRead.current = ""; } });
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [room.id, room.unread, last, read, isError, latest]);

  const remove = async (id: string) => {
    if (!(await confirmAction("이 메시지를 삭제할까요? 대화방의 다른 사람에게도 보이지 않게 돼요.", "delete"))) return;
    deleteMessage.mutate(id, { onError: () => toast({ title: "메시지를 지우지 못했어요.", variant: "destructive" }) });
  };
  const leave = async () => {
    if (!(await confirmAction("이 대화방에서 나가시겠습니까?", "discard"))) return;
    leaveRoom.mutate(room.id, { onSuccess: onLeft, onError: () => toast({ title: "대화방에서 나가지 못했어요.", variant: "destructive" }) });
  };
  return <section aria-label={title + " 대화"} className="flex min-h-0 min-w-0 flex-col">
    <div className="flex shrink-0 items-center border-b p-2 md:gap-2 md:px-4 md:py-3">
      <Button variant="ghost" className="size-10 shrink-0 md:hidden [&_svg]:size-5" size="icon" onClick={onBack} aria-label="대화방 목록으로"><ArrowLeft /></Button>
      <button className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => setPeople(true)} aria-label={title + " 참여자 보기"}>
        <span className="hidden sm:block"><ChatAvatar name={title} group={group} /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 font-bold"><span className="truncate">{title}</span>{pinned && <Pin className="size-3.5 shrink-0 rotate-45 text-primary" />}</span>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            {group ? `참여자 ${room.memberIds.length}명` : "1:1 대화"}
            {room.related_customer_id && <User aria-label="고객 연결" className="size-3.5" />}
            {room.related_machine_id && <Tractor aria-label="기계 연결" className="size-3.5" />}
          </span>
        </span>
      </button>
      <Button variant="ghost" size="icon" className="size-10 shrink-0 md:hidden [&_svg]:size-5" aria-label="메시지 검색" onClick={onSearch}><Search /></Button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-muted" aria-label="대화방 메뉴"><EllipsisVertical className="size-5" /></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48 rounded-xl p-1.5">
          <DropdownMenuItem className="min-h-11 gap-2" onSelect={onPin}>{pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}{pinned ? "고정 해제" : "상단에 고정"}</DropdownMenuItem>
          <DropdownMenuItem className="min-h-11 gap-2" onSelect={() => setPeople(true)}><Users className="size-4" />참여자 보기</DropdownMenuItem>
          <DropdownMenuItem className="min-h-11 gap-2 text-destructive focus:text-destructive" disabled={leaveRoom.isPending} onSelect={leave}><LogOut className="size-4" />대화방 나가기</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <div className="relative min-h-0 flex-1 bg-muted/50">
      <div ref={viewport} role="log" aria-label="대화 내용" className="h-full overflow-y-auto overscroll-contain px-3 pb-5 pt-1 sm:px-5"
        onScroll={(e) => { following.current = atEnd(e.currentTarget); setLatest(!following.current); }}>
        {!messages.length && <div className="grid h-full place-items-center text-sm text-muted-foreground">
          {isError ? <button className="underline" onClick={() => refetch()}>메시지 다시 불러오기</button> : isLoading ? "메시지를 불러오는 중…" : "첫 메시지를 보내 보세요."}
        </div>}
        {messages.map((m, i) => {
          const prev = messages[i - 1], day = dayOf(m.created_at);
          const newDay = !prev || day !== dayOf(prev.created_at);
          const divider = firstUnread?.id === m.id;
          const grouped = !divider && !newDay && prev.sender_id === m.sender_id && Date.parse(m.created_at) - Date.parse(prev.created_at) < 120000;
          return <Fragment key={m.id}>
            {newDay && <div className="mt-4 text-center"><span className="inline-block rounded-full border bg-card/80 px-3 py-1 text-[11px] font-medium text-muted-foreground">{day}</span></div>}
            {divider && <div className="mt-4 flex items-center gap-3 text-[11px] font-semibold text-primary"><span className="h-px flex-1 bg-primary/20" />여기부터 안 읽은 메시지<span className="h-px flex-1 bg-primary/20" /></div>}
            <MessageBubble message={m} name={nameOf(m.sender_id)} mine={m.sender_id === userId} grouped={grouped}
              highlighted={highlight === m.id} pending={pending} onReply={() => onChange({ reply: m.id })} onDelete={() => remove(m.id)} />
          </Fragment>;
        })}
      </div>
      {latest && <Button variant="outline" className="absolute bottom-3 left-1/2 h-10 -translate-x-1/2 rounded-full bg-card shadow-md" onClick={goDown}><ArrowDown />최신 메시지</Button>}
    </div>
    <Composer draft={draft} quote={original ? quoteOf(original, nameOf) : undefined} pending={pending} onChange={onChange} onSend={onSend} />
    <Dialog open={people} onOpenChange={setPeople}>
      <DialogContent className="max-h-[80dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl">
        <DialogHeader><DialogTitle>참여자 {room.memberIds.length}명</DialogTitle></DialogHeader>
        {(room.related_customer_id || room.related_machine_id) && <div className="flex gap-2 text-xs text-muted-foreground">{room.related_customer_id && "고객 연결 "}{room.related_machine_id && "기계 연결"}</div>}
        {room.memberIds.map((id) => <div key={id} className="flex items-center gap-3 text-sm font-semibold"><ChatAvatar name={nameOf(id)} small />{nameOf(id)}{id === userId && <span className="text-xs text-primary">나</span>}</div>)}
      </DialogContent>
    </Dialog>
  </section>;
}
