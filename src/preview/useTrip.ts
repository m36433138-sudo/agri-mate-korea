import { useEffect, useState } from "react";

// 시안의 타이머만 관리해요. 실제 기기 위치나 출근 상태는 읽지 않아요.
export interface Trip {
  jobId?: number;
  label: string;
  until: number;
}

export function useTrip() {
  const [trip, setTrip] = useState<Trip>();
  useEffect(() => {
    if (!trip) return;
    function expire() {
      if (Date.now() >= trip.until) setTrip(undefined);
    }
    const timer = window.setTimeout(expire, Math.max(0, trip.until - Date.now()));
    document.addEventListener("visibilitychange", expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [trip]);
  return { trip, setTrip };
}
