import { type ReactNode } from "react";
import { ChevronRight, Clock3, Plus, Route } from "lucide-react";
import { type Job, visitsOf, isUpcoming } from "./data";
import { Queue, Schedule } from "./Work";
import { type Filter, type ViewJob } from "./actions";
import { ServiceTruck, RouteMap } from "./FieldArt";
import type { Trip } from "./useTrip";

const designs = { A: "출장 중심", B: "작업 중심", C: "지도 중심" };
export type Design = keyof typeof designs;

interface Props {
  jobs: Job[];
  open: ViewJob;
  openBoard: (filter: Filter) => void;
  register: () => void;
  allVisits: () => void;
  shortcuts: ReactNode;
  share: ReactNode;
  trip?: Trip;
  date: string;
  design: Design;
  choose: (design: Design) => void;
}

function Destination({ job, open, trip }: { job?: Job; open: ViewJob; trip?: Trip }) {
  return (
    <div className="destination">
      <ServiceTruck />
      {job ? (
        <button onClick={() => open(job)}>
          <span>
            <Clock3 />
            {trip ? "출장 중" : "다음 방문"} · {job.visit}
          </span>
          <strong>
            {job.machine.area} · {job.machine.customer}
            <ChevronRight />
          </strong>
          <span>
            {job.machine.model} · {job.issue}
          </span>
        </button>
      ) : (
        <div>
          <span>{trip ? "위치 공유 중" : "오늘의 방문 일정"}</span>
          <strong>{trip ? trip.label : "예정된 방문이 없어요"}</strong>
        </div>
      )}
    </div>
  );
}

function WorkProgress({ jobs, openBoard }: { jobs: Job[]; openBoard: Props["openBoard"] }) {
  const done = jobs.filter((j) => j.status === "수리완료").length;
  const ratio = jobs.length ? Math.round((100 * done) / jobs.length) : 0;
  return (
    <div className="work-progress">
      <button onClick={() => openBoard("수리완료")}>
        <span>오늘의 수리 진행률</span>
        <strong>
          {done}
          <small> / {jobs.length}건 완료</small>
        </strong>
        <svg width="100" height="100" viewBox="0 0 100 100" role="img" aria-label={"수리완료 " + ratio + "%"}>
          <circle cx="50" cy="50" r="42" stroke="#ffffff30" strokeWidth="9" fill="none" />
          <circle
            cx="50"
            cy="50"
            r="42"
            stroke="#78f4ce"
            strokeWidth="9"
            fill="none"
            strokeLinecap="round"
            transform="rotate(-90 50 50)"
            pathLength="100"
            strokeDasharray={ratio + " 100"}
          />
          <text fill="white" x="50" y="57" fontSize="22" fontWeight="700" textAnchor="middle">
            {ratio}%
          </text>
        </svg>
      </button>
      <Counters jobs={jobs} openBoard={openBoard} compact />
    </div>
  );
}

function Counters({
  jobs,
  openBoard,
  compact,
}: {
  jobs: Job[];
  openBoard: Props["openBoard"];
  compact?: boolean;
}) {
  const filters: Filter[] = compact
    ? ["수리대기", "수리중", "부품대기"]
    : ["전체", "수리대기", "수리중", "부품대기"];
  return (
    <div className="job-counts">
      {filters.map((k) => {
        const n =
          k === "전체" ? jobs.length : jobs.filter((j) => (k === "부품대기" ? j.waiting : j.status === k)).length;
        return (
          <button key={k} onClick={() => openBoard(k)}>
            <span>{k === "전체" ? "내 작업" : k}</span>
            <strong>{n}</strong>
          </button>
        );
      })}
    </div>
  );
}

function RoutePreview({
  visits,
  open,
  allVisits,
  trip,
}: {
  visits: Job[];
  open: ViewJob;
  allVisits: () => void;
  trip?: Trip;
}) {
  const selected = trip ? visits.findIndex((j) => j.id === trip.jobId) : visits.findIndex(isUpcoming);
  const start = Math.floor(Math.max(selected, 0) / 3) * 3;
  const stops = visits.slice(start, start + 3);
  return (
    <section className="route-preview">
      <div className="route-top">
        <RouteMap
          areas={stops.map((j) => j.machine.area)}
          selected={selected - start}
          pick={(i) => open(stops[i])}
        />
        <span>
          <Route />
          방문 순서 · 예시 약도
        </span>
      </div>
      <div className="route-list">
        <div className="spread">
          <h2>
            방문 일정 <em>{visits.length}</em>
          </h2>
          <button className="text" onClick={allVisits}>
            전체보기 <ChevronRight />
          </button>
        </div>
        {stops.map((j, i) => (
          <button className="stop" key={j.id} onClick={() => open(j)}>
            <b>{i + 1}</b>
            <time>{j.visit}</time>
            <span>
              {j.machine.area} · {j.machine.customer}
              <small>
                {j.machine.model} · {j.issue}
              </small>
            </span>
            <ChevronRight />
          </button>
        ))}
        {!stops.length && <p>오늘 예정된 방문이 없어요.</p>}
      </div>
    </section>
  );
}

export function TechnicianHome({
  jobs,
  open,
  openBoard,
  allVisits,
  register,
  shortcuts,
  share,
  trip,
  date,
  design,
  choose,
}: Props) {
  const visits = visitsOf(jobs);
  const upcoming = trip ? visits.find((j) => j.id === trip.jobId) : visits.find(isUpcoming);
  return (
    <div className={"home home-" + design}>
      <div className="home-head">
        <div className="home-heading">
          <div>
            <h1>{design === "C" ? "오늘의 방문" : "오늘의 업무"}</h1>
            <span>{date}</span>
          </div>
          <button className="primary" onClick={register}>
            <Plus />
            작업 등록
          </button>
        </div>
        <div className="choice" role="group" aria-label="홈 디자인 시안">
          <span>시안</span>
          {(Object.keys(designs) as Design[]).map((key) => (
            <button key={key} aria-pressed={design === key} onClick={() => choose(key)}>
              <b>{key}</b>
              {designs[key]}
            </button>
          ))}
        </div>
      </div>
      <div className="home-grid">
        <div className="feature">
          {design === "A" && <Destination job={upcoming} open={open} trip={trip} />}
          {design === "B" && <WorkProgress jobs={jobs} openBoard={openBoard} />}
          {design === "C" && <RoutePreview {...{ visits, open, trip, allVisits }} />}
          {share}
        </div>
        {design !== "B" && <Counters jobs={jobs} openBoard={openBoard} />}
        {shortcuts}
        <Queue jobs={jobs} open={open} seeAll={() => openBoard("전체")} />
        {design !== "C" && <Schedule jobs={jobs} open={open} all={allVisits} />}
      </div>
    </div>
  );
}
