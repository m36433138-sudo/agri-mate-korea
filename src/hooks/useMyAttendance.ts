import { useEffect, useRef, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isRoughFarFix } from "@/lib/onsiteRoute";
import { isNativeApp, nativeUpsertLive, watchNativeLocation } from "@/lib/nativeLocation";
import { LIVE_STILL_MS, shouldSaveLive, type LiveSaved } from "@/lib/liveLocationPace";
import { parseTrip, serverTripUntil, type LiveRow } from "@/lib/tripShare";

const db = supabase as any;
export const kstDate = (d = new Date()) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

export type Me = { id: string; name: string; team: string | null; user_id: string };
type Pos = { lat: number; lng: number; accuracy: number | null };

/** 로그인한 사람의 직원 정보 (직원 관리에서 계정이 연결된 경우만) */
export function useMe() {
  return useQuery<Me | null>({
    queryKey: ["me-employee"],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return null;
      // 한 계정에 직원 정보가 여러 개 연결돼 있어도(예전 중복) 오류 없이 가장 먼저 만든 것을 쓴다
      const { data } = await db.from("employees").select("id, name, team, user_id").eq("user_id", uid).order("created_at").limit(1);
      return ((data ?? [])[0] as Me) ?? null;
    },
  });
}

/**
 * 로그인 계정에 직원 정보가 없을 때(관리자 계정 등): 같은 이름의 연결 안 된 직원이 있으면 그 직원에 연결하고,
 * 없으면 새 직원으로 등록해 연결한다. 직원 정보를 고칠 수 있는 관리자만 된다.
 */
export function useLinkMyself() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (fallbackName: string) => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("로그인이 필요해요");
      const { data: prof } = await db.from("profiles").select("display_name").eq("id", uid).maybeSingle();
      const name = (prof?.display_name || fallbackName || "").trim();
      if (!name || name.includes("@")) throw new Error("내 이름(표시 이름)이 없어요. 사용자 관리에서 이름을 먼저 넣어 주세요.");
      // 이미 이 계정에 연결된 직원이 있으면 새로 만들지 않는다 (예전에 여러 번 눌러 중복이 생겼다)
      const { data: mine } = await db.from("employees").select("id").eq("user_id", uid).limit(1);
      if (mine?.length) return { name, created: false };
      const { data: same } = await db.from("employees").select("id, user_id").eq("name", name).is("user_id", null).limit(1);
      if (same?.length) {
        const { error } = await db.from("employees").update({ user_id: uid }).eq("id", same[0].id);
        if (error) throw new Error(error.message);
        return { name, created: false };
      }
      const { error } = await db.from("employees").insert({ name, user_id: uid, is_active: true });
      if (error) throw new Error(error.message.includes("row-level") ? "직원 정보는 관리자만 연결할 수 있어요. 관리자에게 부탁해 주세요." : error.message);
      return { name, created: true };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me-employee"] }),
  });
}

async function publishLive(me: Me, pos: Pos, shareUntil: string): Promise<boolean | null> {
  const row = {
    employee_id: me.id, user_id: me.user_id, name: me.name, lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy,
    sharing: true, share_until: shareUntil, updated_at: new Date().toISOString(),
  };
  if (isNativeApp()) {
    try { return await nativeUpsertLive(row); } catch { /* 네이티브 요청이 안 되면 아래 일반 경로로 */ }
  }
  // 돌아온 sharing 이 false 면 다른 기기에서 이 출장 공유를 끈 것 (DB 트리거가 되살리지 않는다)
  const { data, error } = await db.from("staff_live_locations").upsert(row, { onConflict: "employee_id" }).select("sharing").maybeSingle();
  if (error || !data) return null;
  return !!data.sharing;
}

/** 공유 끄기: share_until 은 그대로 둬서, 보내던 기기의 늦은 저장이 이 출장을 되살리지 못하게 한다 */
async function stopLive(me: Me) {
  await db.from("staff_live_locations").update({ sharing: false, updated_at: new Date().toISOString() }).eq("employee_id", me.id);
}

// ───────── 출장 위치 공유 (이 기기에서 켠 출장) ─────────
// 켜고 끄기는 화면 어디서 해도 위치를 보내는 쪽(Layout)이 바로 알도록 한 곳에 둔다.
const TRIP_KEY = "liveLocation.trip";
function tripUntil(): number | null {
  try { return parseTrip(localStorage.getItem(TRIP_KEY)); } catch { return null; }
}
const tripListeners = new Set<() => void>();
function setTripUntil(until: number | null) {
  try {
    if (until) localStorage.setItem(TRIP_KEY, JSON.stringify({ until }));
    else localStorage.removeItem(TRIP_KEY);
  } catch { /* 기기에 못 남겨도 이번엔 적용 */ }
  tripListeners.forEach((f) => f());
}
const subscribeTrip = (f: () => void) => {
  tripListeners.add(f);
  // 다른 탭에서 켜고 끈 것도 따라간다
  const onStorage = (e: StorageEvent) => { if (e.key === TRIP_KEY) f(); };
  window.addEventListener("storage", onStorage);
  return () => { tripListeners.delete(f); window.removeEventListener("storage", onStorage); };
};

export type ShareStatus = "idle" | "sharing" | "denied" | "unsupported";
let shareStatus: ShareStatus = "idle";
const statusListeners = new Set<() => void>();
const setShareStatus = (v: ShareStatus) => { if (shareStatus !== v) { shareStatus = v; statusListeners.forEach((f) => f()); } };
const subscribeStatus = (f: () => void) => { statusListeners.add(f); return () => { statusListeners.delete(f); }; };

const invalidateLive = (qc: ReturnType<typeof useQueryClient>) => {
  qc.invalidateQueries({ queryKey: ["my-live"] });
  qc.invalidateQueries({ queryKey: ["live-staff"] });
};

/**
 * 앱 전체에서 한 번만(Layout) 돈다: 이 기기에서 「출장 위치 공유」를 켰고 정한 시각 전이면 내 위치를 보낸다.
 * 정한 시각이 되면 저절로 끄고, 다른 기기에서 끄면 다음 저장 때 알아채고 멈춘다.
 * 브라우저에서는 앱이 열려 있는 동안만, 안드로이드 설치 앱에서는 화면이 꺼져도 보낸다.
 * 저장은 가만히 있으면 5분에 한 번, 움직이면 2분에 한 번까지만 (src/lib/liveLocationPace.ts).
 */
export function useLiveLocationRunner() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const until = useSyncExternalStore(subscribeTrip, tripUntil, () => null);
  const last = useRef<LiveSaved | null>(null);

  useEffect(() => {
    if (!me || !until) { setShareStatus("idle"); return; }
    if (Date.now() >= until) {
      // 앱을 닫아 둔 사이에 끝난 출장: 정리만 한다
      setTripUntil(null);
      void stopLive(me).then(() => invalidateLive(qc));
      setShareStatus("idle");
      return;
    }
    const untilIso = new Date(until).toISOString();
    last.current = null;
    let ended = false;
    const end = (stoppedElsewhere = false) => {
      if (ended) return;
      ended = true;
      setTripUntil(null);
      if (stoppedElsewhere) invalidateLive(qc);
      else void stopLive(me).then(() => invalidateLive(qc));
    };
    const expired = () => { if (Date.now() >= until) { end(); return true; } return false; };
    const save = (pos: Pos, first: boolean) => {
      void publishLive(me, pos, untilIso).then((sharing) => {
        if (sharing === false) end(true);
        else if (first) invalidateLive(qc);
      });
    };
    const onFix = (here: { lat: number; lng: number }, accuracy: number | null) => {
      if (ended || expired()) return;
      setShareStatus("sharing");
      const now = Date.now();
      if (!shouldSaveLive(last.current, here, now)) return;
      const first = !last.current;
      last.current = { at: now, ...here };
      save({ ...here, accuracy }, first);
    };
    const timer = window.setTimeout(() => end(), Math.min(until - Date.now(), 2 ** 31 - 1));
    // 안드로이드 설치 앱: 화면이 꺼지거나 다른 앱을 써도 계속 보낸다
    if (isNativeApp()) {
      let stop: (() => void) | null = null;
      let cancelled = false;
      watchNativeLocation(
        (f) => onFix({ lat: f.lat, lng: f.lng }, f.accuracy),
        (code) => setShareStatus(code === "denied" ? "denied" : "idle"),
      ).then((s) => { if (cancelled) s(); else stop = s; }).catch(() => setShareStatus("unsupported"));
      return () => { cancelled = true; stop?.(); window.clearTimeout(timer); };
    }
    if (!navigator.geolocation) { setShareStatus("unsupported"); return () => window.clearTimeout(timer); }
    // 브라우저는 움직일 때만 위치를 준다: 가만히 있어도 5분마다 마지막 위치로 「지금도 여기」를 알린다
    let lastFix: Pos | null = null;
    const beat = window.setInterval(() => {
      if (ended || expired()) return;
      if (lastFix && last.current && Date.now() - last.current.at >= LIVE_STILL_MS) {
        last.current = { at: Date.now(), lat: lastFix.lat, lng: lastFix.lng };
        save(lastFix, false);
      }
    }, 30_000);
    const id = navigator.geolocation.watchPosition(
      (p) => {
        lastFix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy ?? null };
        onFix({ lat: p.coords.latitude, lng: p.coords.longitude }, p.coords.accuracy ?? null);
      },
      (e) => setShareStatus(e.code === 1 ? "denied" : "idle"),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 60_000 },
    );
    return () => { navigator.geolocation.clearWatch(id); window.clearInterval(beat); window.clearTimeout(timer); };
  }, [me, until, qc]);
}

/**
 * 화면용: 출장 위치 공유 상태와 켜기·끄기.
 * here = 이 기기에서 켠 공유의 끝 시각, elsewhere = 다른 기기에서 켜 둔 공유의 끝 시각 (서버 줄 기준).
 */
export function useTripShare() {
  const qc = useQueryClient();
  const { data: me, isLoading: meLoading } = useMe();
  const until = useSyncExternalStore(subscribeTrip, tripUntil, () => null);
  const status = useSyncExternalStore(subscribeStatus, () => shareStatus, () => "idle" as ShareStatus);
  const { data: mine } = useQuery<LiveRow>({
    queryKey: ["my-live", me?.id],
    enabled: !!me,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data } = await db.from("staff_live_locations").select("sharing, share_until").eq("employee_id", me!.id).maybeSingle();
      return (data as LiveRow) ?? null;
    },
  });
  const now = Date.now();
  const here = until && until > now ? until : null;
  const elsewhere = here ? null : serverTripUntil(mine, now);
  const start = (u: number) => setTripUntil(u);
  const stop = async () => {
    setTripUntil(null);
    if (me) await stopLive(me);
    invalidateLive(qc);
  };
  return { me, meLoading, here, elsewhere, status, start, stop };
}

/** rough: PC처럼 GPS 없이 인터넷 회선 위치로 잡혀 지점에서 먼 엉뚱한 곳 (지도에 안 찍는다) */
export type LiveStaff = { employee_id: string; name: string; lat: number; lng: number; accuracy: number | null; updated_at: string; rough: boolean };

/** 지금 위치를 공유 중인 직원들 (12시간 안에 갱신됐고 정한 공유 시각이 안 지난 것만). 바뀌면 바로 반영. */
export function useLiveStaff(enabled = true) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const ch = supabase.channel("staff_live_locations_live")
      .on("postgres_changes", { event: "*", schema: "public", table: "staff_live_locations" }, () => qc.invalidateQueries({ queryKey: ["live-staff"] }))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [qc, enabled]);
  return useQuery<LiveStaff[]>({
    queryKey: ["live-staff"],
    enabled,
    refetchInterval: 60_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 12 * 3600_000).toISOString();
      const nowIso = new Date().toISOString();
      const { data, error } = await db.from("staff_live_locations").select("employee_id, name, lat, lng, accuracy, updated_at")
        .eq("sharing", true).gte("updated_at", since).not("lat", "is", null)
        .or(`share_until.is.null,share_until.gt."${nowIso}"`);
      if (error) throw error;
      return ((data ?? []) as Omit<LiveStaff, "rough">[]).map((p) => ({ ...p, rough: isRoughFarFix(p) }));
    },
  });
}

export const minutesAgo = (iso: string) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
