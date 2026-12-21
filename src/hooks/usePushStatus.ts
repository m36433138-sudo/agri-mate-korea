import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { MyPushDevice, StaffPush } from "@/lib/pushNudge";

/** 직원마다 알림 기기 수 (staff_push_status, 직원 누구나. 마지막 받은 때·실패 이유는 관리자만 채워진다) */
export function useStaffPushStatus(enabled = true) {
  return useQuery<StaffPush[]>({
    queryKey: ["staff-push-status"],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("staff_push_status" as never);
      if (error) throw error;
      return ((data ?? []) as unknown) as StaffPush[];
    },
  });
}

/** 내 알림 기기들 (push_subscriptions 자기 줄만 읽힌다) */
export function useMyPushDevices(enabled = true) {
  return useQuery<MyPushDevice[]>({
    queryKey: ["push", "mine"],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("push_subscriptions").select("endpoint, kind, user_agent, fail_count, last_error");
      if (error) throw error;
      return (data ?? []) as MyPushDevice[];
    },
  });
}
