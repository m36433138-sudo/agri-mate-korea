import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { useUserRole } from "@/hooks/useUserRole";
import { CustomerSearchInput } from "@/components/CustomerSearchInput";
import { MachineSearchInput } from "@/components/MachineSearchInput";
import { useChatStaff, useMessengerActions, useMessageSearch, type RoomSummary } from "@/hooks/useMessenger";
import { roomTime } from "./chat";

export function NewRoomDialog({ open, onOpenChange, onCreated }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (roomId: string) => void;
}) {
  const { userId } = useUserRole();
  const { toast } = useToast();
  const { data: staff = [] } = useChatStaff();
  const { openDirect, createGroup } = useMessengerActions();
  const [groupName, setGroupName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [machineName, setMachineName] = useState("");
  const [machineId, setMachineId] = useState<string | null>(null);

  const [who, setWho] = useState("");
  const others = staff.filter((s) => s.user_id !== userId &&
    [s.display_name, s.team, s.branch].some((v) => v?.toLowerCase().includes(who.trim().toLowerCase())));

  const reset = () => {
    setGroupName(""); setSelected([]); setWho("");
    setCustomerName(""); setCustomerId(null);
    setMachineName(""); setMachineId(null);
  };

  const startDirect = async (id: string) => {
    try {
      const roomId = await openDirect.mutateAsync(id);
      onCreated(roomId);
      onOpenChange(false);
      reset();
    } catch (e) {
      toast({ title: "대화방 생성 실패", description: e instanceof Error ? e.message : "다시 시도해 주세요.", variant: "destructive" });
    }
  };

  const startGroup = async () => {
    if (!groupName.trim()) return toast({ title: "대화방 이름을 입력해주세요.", variant: "destructive" });
    if (selected.length === 0) return toast({ title: "참여자를 선택해주세요.", variant: "destructive" });
    try {
      const roomId = await createGroup.mutateAsync({
        name: groupName, memberIds: selected, customerId, machineId,
      });
      onCreated(roomId);
      onOpenChange(false);
      reset();
    } catch (e) {
      toast({ title: "대화방 생성 실패", description: e instanceof Error ? e.message : "다시 시도해 주세요.", variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) reset(); }}>
      <DialogContent className="max-h-[calc(100dvh-var(--sat)-var(--sab)-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl p-5">
        <DialogHeader><DialogTitle>새 대화</DialogTitle></DialogHeader>
        <Tabs defaultValue="direct" onValueChange={() => setWho("")}>
          <TabsList className="w-full">
            <TabsTrigger value="direct" className="flex-1">1:1 대화</TabsTrigger>
            <TabsTrigger value="group" className="flex-1">단체 대화방</TabsTrigger>
          </TabsList>
          <Input className="mt-3 h-11 rounded-xl" placeholder="이름, 지점, 팀으로 찾기" aria-label="직원 찾기" value={who} onChange={(e) => setWho(e.target.value)} />

          <TabsContent value="direct" className="space-y-1 max-h-80 overflow-y-auto mt-3">
            {others.length === 0 && (
              <p className="text-sm text-muted-foreground py-6 text-center">대화 가능한 직원이 없습니다.</p>
            )}
            {others.map((s) => (
              <button
                key={s.user_id}
                disabled={openDirect.isPending} onClick={() => startDirect(s.user_id)}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-accent text-left"
              >
                <div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center text-xs font-bold text-primary">
                  {s.display_name[0]}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{s.display_name}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {[s.role === "admin" ? "관리자" : "직원", s.team, s.branch].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </button>
            ))}
          </TabsContent>

          <TabsContent value="group" className="space-y-3 mt-3">
            <Input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="대화방 이름 (예: 장흥 기사팀)"
            />
            <div>
              <p className="text-xs font-semibold text-muted-foreground mb-1.5">참여자 {selected.length}명</p>
              <div className="max-h-40 overflow-y-auto space-y-1 rounded-xl border border-border p-2">
                {!others.length && <p className="p-2 text-sm text-muted-foreground">일치하는 직원이 없어요.</p>}
                {others.map((s) => (
                  <label key={s.user_id} className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-accent cursor-pointer">
                    <Checkbox
                      checked={selected.includes(s.user_id)}
                      onCheckedChange={(c) =>
                        setSelected((prev) => c ? [...prev, s.user_id] : prev.filter((id) => id !== s.user_id))
                      }
                    />
                    <span className="text-sm">{s.display_name}</span>
                    <span className="text-xs text-muted-foreground">
                      {[s.team, s.branch].filter(Boolean).join(" · ")}
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-1.5">관련 고객 (선택)</p>
                <CustomerSearchInput
                  value={customerName}
                  onChange={(v) => { setCustomerName(v); setCustomerId(null); setMachineId(null); setMachineName(""); }}
                  onSelect={(c) => { setCustomerName(c.name); setCustomerId(c.id); setMachineId(null); setMachineName(""); }}
                />
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-1.5">관련 기계 (선택)</p>
                <MachineSearchInput
                  value={machineName}
                  customerId={customerId}
                  onChange={(v) => { setMachineName(v); setMachineId(null); }}
                  onSelect={(m) => { setMachineName(m.model_name); setMachineId(m.id); }}
                />
              </div>
            </div>
            <DialogFooter>
              <Button onClick={startGroup} disabled={createGroup.isPending} className="w-full">
                {createGroup.isPending ? "만드는 중…" : "대화방 만들기"}
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── 메시지 검색 ───────── */
export function SearchDialog({ open, onOpenChange, rooms, roomTitle, nameOf, onJump }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  rooms: RoomSummary[];
  roomTitle: (r: RoomSummary) => string;
  nameOf: (id: string) => string;
  onJump: (roomId: string, id: string) => void;
}) {
  const [keyword, setKeyword] = useState("");
  const { data: results = [], isFetching, isError } = useMessageSearch(open ? keyword : "");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-var(--sat)-var(--sab)-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl p-5">
        <DialogHeader><DialogTitle>메시지 검색</DialogTitle></DialogHeader>
        <Input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="두 글자 이상 입력"
          autoFocus
        />
        <div className="min-w-0 max-h-80 overflow-y-auto space-y-1">
          {isFetching && <p className="text-sm text-muted-foreground py-4 text-center">검색 중…</p>}
          {!isFetching && !isError && keyword.trim().length >= 2 && results.length === 0 && (
            <p className="text-sm text-muted-foreground py-4 text-center">검색 결과가 없습니다.</p>
          )}
          {isError && <p role="alert">검색하지 못했어요. 다시 시도해 주세요.</p>}
          {results.map((m) => {
            const room = rooms.find((r) => r.id === m.room_id);
            return (
              <button
                key={m.id} disabled={!room}
                onClick={() => onJump(m.room_id, m.id)}
                className="w-full min-w-0 text-left px-3 py-2 rounded-xl hover:bg-accent"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-primary truncate">
                    {room ? roomTitle(room) : "대화방"}
                  </span>
                  <span className="text-[10px] text-muted-foreground shrink-0">
                    {roomTime(m.created_at)}
                  </span>
                </div>
                <p className="text-sm truncate">{m.content}</p>
                <p className="text-[10px] text-muted-foreground">{nameOf(m.sender_id)}</p>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
