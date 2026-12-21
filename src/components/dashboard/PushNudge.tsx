import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { BellOff, BellRing, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useUserRole } from "@/hooks/useUserRole";
import { useMyPushDevices } from "@/hooks/usePushStatus";
import { enablePush, isIos, isStandalone, myEndpoint, pushSupported, reEnablePush, sendPush, testResultToast } from "@/lib/appPush";
import { isNativeApp } from "@/lib/nativeLocation";
import { SNOOZE_KEY, isSnoozed, nudgeKind, nudgeText, snoozeUntil } from "@/lib/pushNudge";

const native = isNativeApp();

function readSnooze() {
  try { return localStorage.getItem(SNOOZE_KEY); } catch { return null; }
}
function isPhoneScreen() {
  if (native) return true;
  try { return window.matchMedia("(pointer: coarse)").matches || window.matchMedia("(max-width: 767px)").matches; } catch { return false; }
}

/**
 * 홈 맨 위 「알림을 켜 주세요」: 이 기기에서 알림을 아직 안 켰거나, 켰는데 알림이 가지 않을 때만 보인다.
 * 켤 수 있으면 버튼 한 번으로 켜고 바로 시험 알림을 보낸다. 「나중에」는 그 기기에서 7일 동안 숨긴다.
 */
export function PushNudge() {
  const { isAdmin, isEmployee, isLoading } = useUserRole();
  const staff = !isLoading && (isAdmin || isEmployee);
  const { data: mine, isSuccess } = useMyPushDevices(staff);
  const qc = useQueryClient();
  const { toast } = useToast();
  const [here, setHere] = useState<string | null | undefined>(undefined);
  const [snoozed, setSnoozed] = useState(() => isSnoozed(Date.now(), readSnooze()));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!staff) return;
    let alive = true;
    void myEndpoint().then((e) => { if (alive) setHere(e); }, () => { if (alive) setHere(null); });
    return () => { alive = false; };
  }, [staff]);

  if (!staff || snoozed || !isSuccess || here === undefined) return null;

  const phone = isPhoneScreen();
  const permission = !native && typeof Notification !== "undefined" ? Notification.permission : "unknown";
  const kind = nudgeKind({ native, supported: pushSupported(), standalone: isStandalone(), ios: isIos(), permission, phone, hereEndpoint: here, mine: mine ?? [] });
  const hereRow = here ? (mine ?? []).find((d) => d.endpoint === here) : undefined;
  const text = nudgeText(kind, { native, phone, hasOther: (mine ?? []).some((d) => d.endpoint !== here && (d.fail_count ?? 0) === 0), lastError: hereRow?.last_error });
  if (!text) return null;

  const later = () => {
    try { localStorage.setItem(SNOOZE_KEY, String(snoozeUntil(Date.now()))); } catch { /* 이번 화면에서만 숨김 */ }
    setSnoozed(true);
  };

  const turnOn = async () => {
    setBusy(true);
    try {
      if (kind === "broken") await reEnablePush(); else await enablePush();
      setHere(await myEndpoint().catch(() => null));
      await qc.invalidateQueries({ queryKey: ["push", "mine"] });
      void qc.invalidateQueries({ queryKey: ["staff-push-status"] });
      const r = await sendPush("general", { self: true }, { title: "알림이 켜졌어요", body: "이제 방문수리 배정·수리 알림이 이 기기로 와요", url: "/app-settings", tag: "test" });
      if (r.ok && r.sent > 0) toast({ title: "알림을 켰어요", description: "시험 알림을 보냈어요. 몇 초 안에 알림창에 떠요. 받을 알림 종류는 앱·알림 설정에서 고를 수 있어요." });
      else if (r.ok) toast(testResultToast(r));
      else toast({ title: "알림은 켰어요", description: `시험 알림은 못 보냈어요: ${r.error}` });
    } catch (e) {
      toast({ title: "알림을 켜지 못했어요", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const Icon = kind === "denied" || kind === "unsupported" || kind === "broken" ? BellOff : BellRing;
  return (
    <section aria-label="알림 켜기" className="flex items-start gap-3 rounded-3xl border border-primary/30 bg-primary/5 p-4 card-shadow">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary/15 text-primary"><Icon className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1 space-y-2.5">
        <div>
          <p className="font-bold leading-snug">{text.title}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{text.body}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {text.action ? (
            <Button className="h-10 rounded-xl gap-1.5" onClick={turnOn} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}{text.action}
            </Button>
          ) : (
            <Button asChild className="h-10 rounded-xl"><Link to="/app-settings">방법 보기</Link></Button>
          )}
          {text.action && <Button asChild variant="ghost" className="h-10 rounded-xl px-3 text-muted-foreground"><Link to="/app-settings">자세히</Link></Button>}
          <Button variant="ghost" className="h-10 rounded-xl px-3 text-muted-foreground" onClick={later} disabled={busy}>나중에</Button>
        </div>
      </div>
    </section>
  );
}
