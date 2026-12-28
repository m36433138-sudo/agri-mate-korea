import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useUserRole } from "@/hooks/useUserRole";
import { useUnreadCount } from "@/hooks/useMessenger";
import { useMe } from "@/hooks/useMyAttendance";
import { useUnseenUpdates } from "@/lib/appUpdates";
import { defaultFavorites, resolveFavorites } from "@/lib/navFavorites";
import { staffNavGroups, type NavGroup, type NavItem } from "./navItems";
import { usePriceBookAccess } from "@/components/priceBook/priceBookData";
import { usePayrollAccess } from "@/components/payroll/payrollData";

const db = supabase as any;
const CACHE_KEY = "agrimate-nav-favorites-v1";

type Cached = { uid: string; urls: string[] | null };

function readCache(uid: string | null): string[] | null | undefined {
  if (!uid) return undefined;
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null") as Cached | null;
    return c && c.uid === uid ? c.urls : undefined;
  } catch {
    return undefined;
  }
}

function writeCache(uid: string, urls: string[] | null) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ uid, urls } satisfies Cached)); } catch { /* 저장 못 해도 동작 */ }
}

/**
 * 직원 메뉴 + 즐겨찾기. 즐겨찾기는 계정(nav_favorites)에 저장해 휴대폰·PC가 같고,
 * 고른 적이 없으면(null) 팀 기본값을 쓴다. 처음 그릴 때 깜빡이지 않게 이 기기에 마지막 값을 들고 있는다.
 */
export function useStaffNav() {
  const qc = useQueryClient();
  const { userId, role, isAdmin, isCustomer, hasPermission, permissions } = useUserRole();
  const unreadMessages = useUnreadCount();
  const unseenUpdates = useUnseenUpdates();
  const me = useMe();
  const priceBook = usePriceBookAccess(userId, !isCustomer).data === true;
  const payroll = !!usePayrollAccess(userId, !isCustomer).data;
  const staff = !!userId && !isCustomer;

  const saved = useQuery<string[] | null>({
    queryKey: ["nav-favorites", userId],
    enabled: staff,
    staleTime: 10 * 60_000,
    placeholderData: () => readCache(userId) ?? undefined,
    queryFn: async () => {
      const { data, error } = await db.from("nav_favorites").select("urls").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      const urls = (data?.urls as string[] | undefined) ?? null;
      writeCache(userId!, urls);
      return urls;
    },
  });

  const groups: NavGroup[] = useMemo(
    () => (isCustomer ? [] : staffNavGroups({ isAdmin, hasPermission, unreadMessages, unseenUpdates, priceBook, payroll })),
    // hasPermission은 렌더마다 새 함수라 권한 값이 바뀔 때만 다시 만든다
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [role, isAdmin, isCustomer, unreadMessages, unseenUpdates, priceBook, payroll, JSON.stringify(permissions)],
  );
  const all: NavItem[] = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const fallback = useMemo(() => defaultFavorites(me.data?.team, isAdmin), [me.data?.team, isAdmin]);
  const favorites = useMemo(() => resolveFavorites(saved.data, all, fallback), [saved.data, all, fallback]);

  const save = useMutation({
    mutationFn: async (urls: string[] | null) => {
      if (!userId) throw new Error("로그인이 필요해요");
      if (urls === null) {
        const { error } = await db.from("nav_favorites").delete().eq("user_id", userId);
        if (error) throw error;
      } else {
        const { error } = await db.from("nav_favorites").upsert({ user_id: userId, urls, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
        if (error) throw error;
      }
      return urls;
    },
    onSuccess: (urls) => {
      if (userId) writeCache(userId, urls);
      qc.setQueryData(["nav-favorites", userId], urls);
    },
  });

  return {
    groups,
    all,
    favorites,
    /** 고른 목록 (null이면 팀 기본값을 쓰는 중) */
    savedUrls: saved.data ?? null,
    fallback,
    team: me.data?.team ?? null,
    save,
    isCustomer,
  };
}
