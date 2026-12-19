import { useState } from "react";
import {
  ChartNoAxesCombined,
  CheckCheck,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Clock3,
  MapPin,
  Package,
  Settings2,
  Truck,
  Wallet,
  Wrench,
} from "lucide-react";
import { OP_STATUS_ORDER } from "@/lib/operationStatus";
import type { OperationStatus } from "@/types/operations";
import { type Job, type Team, visitsOf, won } from "./data";
import { Landscape, MachinePhoto, VisitMap } from "./Artwork";

import { actions, type Action, type ViewJob, type Filter } from "./actions";

function filterJobs(jobs: Job[], filter: Filter) {
  if (filter === "전체") return jobs;
  return jobs.filter((job) => (filter === "부품대기" ? job.waiting : job.status === filter));
}

interface SummaryProps {
  team: Team;
  jobs: Job[];
  openBoard: (status: Filter) => void;
  run: (action: Action) => void;
  balance: number;
  sales: number;
  received: number;
}

export function Summary({ team, jobs, run, balance, sales, received, openBoard }: SummaryProps) {
  const amount = (value: number) => +(value / 10000).toFixed(1);
  const task = (label: string, icon: typeof Wrench, filter: Filter) => ({
    label,
    icon,
    value: filterJobs(jobs, filter).length,
    unit: "건",
    click: () => openBoard(filter),
  });
  const money = (label: string, icon: typeof Wrench, value: number) => ({
    label,
    icon,
    value: amount(value),
    unit: "만원",
    click: () => run(label === "미수금" ? "거래 원장" : "실적현황"),
  });
  const fields =
    team === "기사팀"
      ? [
          task("내 작업", ClipboardList, "전체"),
          task("수리대기", Clock3, "수리대기"),
          task("수리중", Wrench, "수리중"),
          task("수리완료", CheckCheck, "수리완료"),
        ]
      : team === "사무팀"
        ? [
            task("출고대기", Truck, "출고대기"),
            task("부품대기", Package, "부품대기"),
            money("오늘 입금", Wallet, received),
            money("미수금", CircleDollarSign, balance),
          ]
        : [
            money("오늘 매출", ChartNoAxesCombined, sales),
            money("오늘 입금", Wallet, received),
            money("미수금", CircleDollarSign, balance),
            task("수리중", Wrench, "수리중"),
          ];
  return (
    <section className="summary" aria-label="업무 요약">
      <Landscape />
      <div className="metrics">
        {fields.map(({ label, icon: Icon, value, unit, click }) => (
          <button key={label} onClick={click}>
            <span>
              <Icon />
              {label}
            </span>
            <strong>{value}</strong>
            {unit}
          </button>
        ))}
      </div>
    </section>
  );
}

export function Shortcuts({ list, run, edit }: { list: Action[]; run: (key: Action) => void; edit: () => void }) {
  return (
    <section className="shortcuts">
      <div className="spread">
        <h2>바로가기</h2>
        <button className="text" onClick={edit}>
          <Settings2 />
          편집
        </button>
      </div>
      <div className="quick-grid">
        {list.map((key) => {
          const Icon = actions[key];
          return (
            <button key={key} onClick={() => run(key)}>
              <span>
                <Icon />
              </span>
              {key}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function Status({ job }: { job: Job }) {
  return (
    <span className="status" data-status={job.status}>
      {job.status}
    </span>
  );
}

export function Schedule({ jobs, open, all }: { jobs: Job[]; open: ViewJob; all?: () => void }) {
  const list = visitsOf(jobs);
  const [selected, setSelected] = useState(0);
  const focus = list[selected] ?? list[0];
  const start = Math.floor(list.indexOf(focus) / 3) * 3;
  return (
    <section className="panel schedule">
      <div className="spread">
        <h2>
          오늘 방문 일정 <em>{list.length}</em>
        </h2>
        {all && (
          <button className="text" onClick={all}>
            전체보기
            <ChevronRight />
          </button>
        )}
      </div>
      {list.length ? (
        <>
          <div className="timeline">
            {list.map((j, i) => (
              <button
                key={j.id}
                className="line"
                aria-pressed={j === focus}
                onClick={() => (all ? open(j) : setSelected(i))}
              >
                <time>{j.visit}</time>
                <span className="dot" />
                <span>
                  {j.machine.customer} · {j.machine.model}
                  <small>
                    <MapPin />
                    {j.machine.area} · {j.issue}
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
          <VisitMap
            current={list.indexOf(focus) - start}
            stops={list.slice(start, start + 3).map((j) => j.machine.area)}
          />
          {!all && (
            <button className="secondary" onClick={() => open(focus)}>
              {focus.machine.customer} 작업 보기
              <ChevronRight />
            </button>
          )}
        </>
      ) : (
        <p className="empty">오늘 예정된 방문이 없어요.</p>
      )}
    </section>
  );
}

export function Queue({ jobs, open, seeAll }: { jobs: Job[]; open: ViewJob; seeAll: () => void }) {
  return (
    <section className="panel queue">
      <div className="spread">
        <h2>
          작업 목록 <em>{jobs.length}</em>
        </h2>
        <button className="text" onClick={seeAll}>
          현황판 보기
          <ChevronRight />
        </button>
      </div>
      {jobs.map((j) => (
        <button key={j.id} className="line job" onClick={() => open(j)}>
          <MachinePhoto machine={j.machine} />
          <span className="job-name">
            {j.machine.model}
            <small>
              {j.machine.customer} · {j.machine.area}
            </small>
          </span>
          <span className="issue">
            {j.issue}
            {j.waiting && (
              <small className="warning">
                <Package />
                부품대기
              </small>
            )}
          </span>
          <Status job={j} />
          <ChevronRight />
        </button>
      ))}
      {!jobs.length && <p className="empty">배정된 작업이 없어요.</p>}
    </section>
  );
}

interface BoardProps {
  jobs: Job[];
  open: ViewJob;
  filter: Filter;
  select: (status: Filter) => void;
  diagram: ViewJob;
  repair: ViewJob;
}
export function Board({ jobs, open, filter, select, diagram, repair }: BoardProps) {
  const options: Filter[] = ["전체", ...OP_STATUS_ORDER, "부품대기"];
  const result = filterJobs(jobs, filter);
  const stages = OP_STATUS_ORDER.filter((s) => result.some((j) => j.status === s));
  return (
    <>
      <div className="filters">
        {options.map((s) => (
          <button key={s} aria-pressed={filter === s} onClick={() => select(s)}>
            {s} {filterJobs(jobs, s).length}
          </button>
        ))}
      </div>
      <div className="board">
        {stages.map((stage) => (
          <section key={stage}>
            <h2>
              <span className="status" data-status={stage}>
                {stage}
              </span>{" "}
              {filterJobs(result, stage).length}
            </h2>
            {filterJobs(result, stage).map((j) => (
              <article className="panel" key={j.id}>
                <button className="card-link" onClick={() => open(j)}>
                  <span className="spread">
                    {j.machine.model}
                    <ChevronRight />
                  </span>
                  <small>
                    {j.machine.customer} · {j.worker} · {j.days}일째
                  </small>
                  <p>{j.issue}</p>
                  {j.waiting && (
                    <small className="warning">
                      <Package /> 부품대기
                    </small>
                  )}
                </button>
                <div className="pair">
                  <button className="secondary" onClick={() => diagram(j)}>
                    부품 도면
                  </button>
                  <button className="tint" onClick={() => repair(j)}>
                    수리 입력
                  </button>
                </div>
              </article>
            ))}
          </section>
        ))}
        {!result.length && <p className="panel empty">이 조건에 맞는 작업이 없어요.</p>}
      </div>
    </>
  );
}

export function Revenue({
  sales,
  received,
  costs,
  balance,
}: {
  sales: number;
  received: number;
  costs: number;
  balance: number;
}) {
  return (
    <section className="panel revenue">
      <h2>오늘 지점 실적</h2>
      {[
        ["매출", sales],
        ["입금", received],
        ["미수금", balance],
        ["지출", costs],
      ].map(([key, amount]) => (
        <div key={key}>
          <div className="spread">
            {key}
            <b>{won(+amount)}</b>
          </div>
          <progress max={Math.max(sales, received, balance, costs, 1)} value={amount} />
        </div>
      ))}
      <div className="spread">
        매출에서 지출을 뺀 금액<b className="accent">{won(sales - costs)}</b>
      </div>
    </section>
  );
}
