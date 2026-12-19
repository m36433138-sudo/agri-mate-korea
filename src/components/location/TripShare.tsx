import { useEffect, useState } from "react";
import { MapPin, MapPinOff, Radio, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { useUserRole } from "@/hooks/useUserRole";
import { useLinkMyself, useTripShare } from "@/hooks/useMyAttendance";
import { isNativeApp, openLocationSettings } from "@/lib/nativeLocation";
import { kstHM, tripChoices, untilText } from "@/lib/tripShare";
import { cn } from "@/lib/utils";

const native = isNativeApp();

/** 1분마다 다시 그려 「…까지」·고를 시간을 맞춘다 */
function useMinuteTick() {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(t); }, []);
}

/** 얼마 동안 공유할지 고르기 (2시간 · 4시간 · 저녁 7시까지) */
function TripChoices({ onPick, onCancel }: { onPick: (until: number) => void; onCancel?: () => void }) {
  const now = Date.now();
  const choices = tripChoices(now);
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">얼마 동안 공유할까요? 그 시각이 되면 저절로 꺼져요.</p>
      <div className={cn("grid gap-2", choices.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
        {choices.map((c) => (
          <button key={c.key} type="button" onClick={() => onPick(c.until)}
            className="rounded-2xl border bg-card px-2 py-2.5 text-center hover:border-primary/60 hover:bg-primary/5 active:scale-[0.98] transition">
            <span className="block text-sm font-semibold">{c.label}</span>
            <span className="block text-[11px] text-muted-foreground tabular-nums">{kstHM(c.until)}까지</span>
          </button>
        ))}
      </div>
      {onCancel && <button type="button" className="text-xs text-muted-foreground underline" onClick={onCancel}>취소</button>}
    </div>
  );
}

/**
 * 출장 위치 공유 켜기·끄기 본문 (홈 카드·방문수리 버튼·앱 설정이 같이 쓴다).
 * 켜면 정한 시각까지 이 기기가 위치를 보내고, 그 뒤 저절로 꺼진다.
 */
export function TripShareBody({ onDone }: { onDone?: () => void }) {
  useMinuteTick();
  const { toast } = useToast();
  const { here, elsewhere, status, start, stop } = useTripShare();
  const [choosing, setChoosing] = useState(false);
  const now = Date.now();
  const on = here ?? elsewhere;

  const pick = (until: number) => {
    start(until);
    setChoosing(false);
    toast({ title: `출장 위치 공유를 켰어요 (${untilText(until, Date.now())})`, description: "동료 지도(홈·방문수리)에 내 위치가 보여요. 그 시각이 되면 저절로 꺼져요." });
    onDone?.();
  };
  const turnOff = () => {
    void stop();
    toast({ title: "출장 위치 공유를 껐어요" });
    onDone?.();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <span className={cn("h-10 w-10 rounded-full flex items-center justify-center shrink-0", on ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-muted text-muted-foreground")}>
          {here && status === "sharing" ? <Radio className="h-5 w-5 animate-pulse" /> : on ? <MapPin className="h-5 w-5" /> : <MapPinOff className="h-5 w-5" />}
        </span>
        <div className="flex-1 min-w-0">
          <p className="font-semibold">{here ? "출장 위치 공유 중" : elsewhere ? "다른 기기에서 공유 중" : "출장 위치 공유"}</p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {on ? `${untilText(on, now)} · 그때 저절로 꺼져요` : "꺼져 있어요 · 출장 갈 때 켜면 동료 지도에 보여요"}
          </p>
        </div>
        {on ? (
          <Button variant="outline" className="h-10 rounded-full px-4 shrink-0" onClick={turnOff}>끄기</Button>
        ) : !choosing && (
          <Button className="h-10 rounded-full px-4 shrink-0" onClick={() => setChoosing(true)}>켜기</Button>
        )}
      </div>
      {!on && choosing && <TripChoices onPick={pick} onCancel={() => setChoosing(false)} />}
      {here && (status === "denied" || status === "unsupported") && (
        <div className="rounded-2xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          {status === "unsupported" ? "이 기기에서는 위치를 보낼 수 없어요."
            : native ? "위치 권한이 막혀 있어요. 「항상 허용」 또는 「앱 사용 중에만 허용」으로 바꿔 주세요."
            : "위치 권한이 막혀 있어요. 휴대폰 설정 → 앱/브라우저 → 위치를 「허용」으로 바꿔 주세요."}
          {native && status === "denied" && (
            <button type="button" className="ml-1 underline font-medium" onClick={() => void openLocationSettings()}>위치 설정 열기</button>
          )}
        </div>
      )}
    </div>
  );
}

/** 직원 정보가 연결 안 된 계정 (관리자 계정 등): 연결부터 */
function LinkMyself() {
  const { toast } = useToast();
  const { isAdmin, profile } = useUserRole();
  const link = useLinkMyself();
  if (!isAdmin) return <p className="text-xs text-muted-foreground">위치 공유를 쓰려면 관리자에게 「사용자 관리」에서 내 계정을 직원 정보에 연결해 달라고 부탁해 주세요.</p>;
  return (
    <div className="flex items-center gap-3">
      <p className="flex-1 text-xs text-muted-foreground">위치 공유를 쓰려면 이 계정을 직원 정보에 연결해야 해요. 같은 이름의 직원이 있으면 그 직원에, 없으면 새로 등록해 연결해요.</p>
      <Button variant="outline" className="h-10 rounded-full gap-1.5 shrink-0" disabled={link.isPending}
        onClick={() => link.mutate(profile?.display_name ?? "", {
          onSuccess: (r) => toast({ title: `「${r.name}」 직원으로 ${r.created ? "새로 등록해 " : ""}연결했어요` }),
          onError: (e: Error) => toast({ title: "연결 실패", description: e.message, variant: "destructive" }),
        })}>
        <UserCheck className="h-4 w-4" /> {link.isPending ? "연결 중…" : "연결"}
      </Button>
    </div>
  );
}

/** 홈: 출퇴근 카드 대신 작게 놓는 「출장 위치 공유」 */
export function TripShareCard() {
  const { me, meLoading } = useTripShare();
  const { isAdmin, isEmployee } = useUserRole();
  if (meLoading) return <Skeleton className="h-[76px] rounded-3xl" />;
  if (!me && !isAdmin && !isEmployee) return null; // 고객 계정
  return (
    <section className="rounded-3xl bg-card border border-border/70 card-shadow p-4">
      {me ? <TripShareBody /> : (
        <div className="space-y-2">
          <p className="font-semibold">출장 위치 공유</p>
          <LinkMyself />
        </div>
      )}
    </section>
  );
}

/** 방문수리 화면 위쪽: 누르면 켜기·끄기 창이 뜨는 작은 버튼 */
export function TripSharePill() {
  useMinuteTick();
  const { me, here, elsewhere } = useTripShare();
  const [open, setOpen] = useState(false);
  if (!me) return null;
  const on = here ?? elsewhere;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className={cn("h-11 rounded-full gap-1.5 px-4", on ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15" : "bg-card")}
          aria-label={on ? `출장 위치 공유 중, ${untilText(on, Date.now())}` : "출장 위치 공유 켜기"}>
          {on ? <Radio className="h-4 w-4" /> : <MapPinOff className="h-4 w-4" />}
          {on ? <span className="tabular-nums">공유 중 · {kstHM(on)}</span> : <span>내 위치 공유</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] rounded-3xl p-4">
        <TripShareBody onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
