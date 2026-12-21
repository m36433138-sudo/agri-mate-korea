import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/pagination";
import { sendPush } from "@/lib/appPush";
import {
  EVENT_FIELDS, VISIT_FIELDS, eventPayload, eventPush,
  type CompanyEvent, type EventForm, type VisitLite,
} from "@/lib/companyCalendar";

/** 기간에 걸친 회사 일정 (직원 누구나 읽는다) */
export function useCompanyEvents(from: string, to: string) {
  return useQuery({
    queryKey: ["company-events", from, to],
    staleTime: 30_000,
    queryFn: async () => {
      const rows = await fetchAllRows((a, b) =>
        supabase.from("company_events").select(EVENT_FIELDS)
          .lte("start_date", to).gte("end_date", from)
          .order("start_date").order("id").range(a, b),
      );
      return rows as unknown as CompanyEvent[];
    },
  });
}

/** 기간의 방문수리 (잡은 날, 없으면 끝난 날). view_onsite 가 없으면 부르지 않는다 */
export function useCalendarVisits(from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: ["calendar-visits", from, to],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const rows = await fetchAllRows((a, b) =>
        supabase.from("onsite_visits").select(VISIT_FIELDS)
          .or(`and(scheduled_on.gte.${from},scheduled_on.lte.${to}),and(scheduled_on.is.null,completed_on.gte.${from},completed_on.lte.${to})`)
          .order("id").range(a, b),
      );
      return rows as unknown as VisitLite[];
    },
  });
}

/** 아직 날짜를 안 잡은 방문수리 수 (달력에 못 올라가는 것) */
export function useUndatedVisitCount(enabled: boolean) {
  return useQuery({
    queryKey: ["calendar-visits", "undated"],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { count, error } = await supabase.from("onsite_visits").select("id", { count: "exact", head: true })
        .is("scheduled_on", null).neq("status", "완료");
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
  });
}

function invalidate(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ["company-events"] });
}

/** 일정 저장 (새로 / 고치기). notify 면 이름 넣은 사람에게 알림 — 알림이 안 가도 저장은 끝났다 */
export function useSaveEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id?: string | null; form: EventForm; notify: boolean; myName?: string | null }) => {
      const row = eventPayload(v.form);
      const q = v.id
        ? supabase.from("company_events").update(row).eq("id", v.id).select(EVENT_FIELDS).single()
        : supabase.from("company_events").insert(row).select(EVENT_FIELDS).single();
      const { data, error } = await q;
      if (error) throw new Error(error.message.includes("row-level security") ? "올린 사람이나 관리자만 고칠 수 있어요" : error.message);
      const saved = data as unknown as CompanyEvent;
      if (v.notify) {
        const m = eventPush(saved, v.myName, !!v.id);
        if (m.to.length) {
          void sendPush("general", { employee_names: m.to }, { title: m.title, body: m.body, url: `/calendar?d=${saved.start_date}`, tag: `event-${saved.id}` });
        }
      }
      return saved;
    },
    onSuccess: () => invalidate(qc),
  });
}

export function useDeleteEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error, count } = await supabase.from("company_events").delete({ count: "exact" }).eq("id", id);
      if (error) throw new Error(error.message);
      if (!count) throw new Error("올린 사람이나 관리자만 지울 수 있어요");
    },
    onSuccess: () => invalidate(qc),
  });
}
