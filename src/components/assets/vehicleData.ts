import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface Vehicle {
  id: string; name: string; plate_number: string | null;
  purchase_date: string | null; purchase_price: number | null;
  current_mileage: number | null; status: string; notes: string | null; created_at: string;
  /** 자동차 정기검사 유효기간 만료일 */
  inspection_due: string | null;
  inspection_cycle_months: number | null;
  /** 알림 받을 직원 이름 「김영일, 마성수」 (관리자는 늘 받음) */
  inspection_notify: string | null;
}

export interface Maintenance {
  id: string; vehicle_id: string; maintenance_type: string; date: string;
  mileage: number | null; cost: number | null; notes: string | null; created_at: string;
  next_inspection_due: string | null; prev_inspection_due: string | null;
}

/** 매일 아침 보낸 정기검사 알림 기록 (차량·만료일·단계마다 한 줄) */
export interface InspectionAlert {
  vehicle_id: string; due: string; stage: string; sent_at: string;
  recipients: number; devices: number | null; delivered: number | null; error: string | null;
}

export const VEHICLES_KEY = ["assets_vehicles"] as const;
export const MAINTENANCE_KEY = ["assets_vehicle_maintenance"] as const;
export const ALERTS_KEY = ["vehicle_inspection_alerts"] as const;

export function useVehicles(enabled = true) {
  return useQuery({
    queryKey: VEHICLES_KEY,
    enabled,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).from("assets_vehicles").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data as Vehicle[];
    },
  });
}

export function useVehicleAlerts() {
  return useQuery({
    queryKey: ALERTS_KEY,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).from("vehicle_inspection_alerts")
        .select("vehicle_id, due, stage, sent_at, recipients, devices, delivered, error")
        .order("sent_at", { ascending: false }).limit(300);
      if (error) throw error;
      return data as InspectionAlert[];
    },
  });
}
