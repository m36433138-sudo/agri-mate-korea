import { useState } from "react";
import { LocateFixed, MapPinOff, Radio, ShieldCheck } from "lucide-react";
import type { Job } from "./data";

import type { Trip } from "./useTrip";

export function ShareOptions({ visits, start }: { visits: Job[]; start: (trip: Trip) => void }) {
  const [id, setId] = useState(visits[0]?.id ?? 0);
  const [hours, setHours] = useState(2);
  const stop = visits.find((j) => j.id === id);
  return (
    <div className="trip-dialog">
      <div className="sim">
        <ShieldCheck />
        시안에서는 실제 위치를 수집하거나 보내지 않아요.
      </div>
      <label>
        출장지
        <select aria-label="출장지" value={id} onChange={(e) => setId(+e.target.value)}>
          {visits.map((j) => (
            <option key={j.id} value={j.id}>
              {j.visit} · {j.machine.area} · {j.machine.customer}
            </option>
          ))}
          <option value={0}>일정에 없는 출장</option>
        </select>
      </label>
      <fieldset>
        <legend>자동 종료</legend>
        <div className="switch">
          {[1, 2, 4].map((n) => (
            <button key={n} aria-pressed={hours === n} onClick={() => setHours(n)}>
              {n}시간 후
            </button>
          ))}
        </div>
      </fieldset>
      <p>위치 조회 권한이 있는 직원에게만 공유하는 방식이에요. 복귀하면 바로 종료할 수 있어요.</p>
      <button
        className="primary"
        onClick={() =>
          start({
            jobId: stop?.id,
            label: stop ? stop.machine.area + " · " + stop.machine.customer : "일정 외 출장",
            until: Date.now() + hours * 3600000,
          })
        }
      >
        <LocateFixed />
        공유 시작
      </button>
    </div>
  );
}

export function ShareControl({ trip, begin, stop }: { trip?: Trip; begin: () => void; stop: () => void }) {
  if (!trip)
    return (
      <div className="share-control">
        <span>
          <MapPinOff />
          위치 공유 꺼짐
        </span>
        <button className="primary" onClick={begin}>
          <LocateFixed />
          출장 위치 공유
        </button>
      </div>
    );
  const until = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(trip.until);
  return (
    <div className="share-control live">
      <Radio />
      <div role="status">
        <strong>
          위치 공유 중 <small>시안</small>
        </strong>
        <span>
          {trip.label} · {until} 종료
        </span>
      </div>
      <button className="secondary" onClick={stop}>
        공유 종료
      </button>
    </div>
  );
}
