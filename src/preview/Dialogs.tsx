import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, Check, ChevronRight, CircleAlert, Package, Search, Wrench, X } from "lucide-react";
import { OP_STATUS_ORDER } from "@/lib/operationStatus";
import { type Branch, type Job, type Machine, type Part, books, errors, machines, matches, won } from "./data";
import { Status } from "./Work";
import { actions, type Action, type ViewJob } from "./actions";
import { MachinePhoto } from "./Artwork";

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>("[data-focus]")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        <div className="spread">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="닫기">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function SearchAll({
  customer,
  diagram,
}: {
  customer: (machine: Machine) => void;
  diagram: (model: string, code?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const found = machines.filter((m) =>
    matches([m.customer, m.model, m.serial, m.maker, m.area, m.type].join(" "), query),
  );
  const parts = books.flatMap((book) =>
    book.parts.filter((p) => matches([p.code, p.label, book.maker].join(" "), query)).map((p) => ({ ...p, book })),
  );
  const codes = errors.filter((e) => matches(e.code + e.label, query));
  return (
    <>
      <label className="query">
        <Search />
        <input
          data-focus
          aria-label="통합 검색어"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="고객, 모델, 제조번호, 부품번호, 에러코드"
        />
      </label>
      {!query && (
        <div className="filters">
          {["YT5113AR", "740692", "AL12345", "E01"].map((q) => (
            <button key={q} onClick={() => setQuery(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
      {!found.length && !parts.length && !codes.length && <p className="empty">일치하는 예시가 없어요.</p>}
      {found.map((m) => (
        <button key={m.serial} className="line" onClick={() => customer(m)}>
          <MachinePhoto machine={m} />
          <span>
            {m.customer} · {m.model}
            <small>
              {m.branch} · {m.serial}
            </small>
          </span>
          <ChevronRight />
        </button>
      ))}
      {parts.map((p) => (
        <button key={p.code} className="line" onClick={() => diagram(p.book.models[0], p.code)}>
          <Package />
          <span>
            {p.label}
            <small>
              {p.book.maker} · {p.code}
            </small>
          </span>
          <ChevronRight />
        </button>
      ))}
      {codes.map((e) => (
        <button key={e.code} className="line" onClick={() => diagram(e.model)}>
          <CircleAlert />
          <span>
            {e.label}
            <small>{e.code} · 관련 도면 보기</small>
          </span>
          <ChevronRight />
        </button>
      ))}
    </>
  );
}

export function EditShortcuts({ list, save }: { list: Action[]; save: (list: Action[]) => void }) {
  const [draft, set] = useState(list);
  return (
    <>
      <p>선택한 순서대로 최대 6개까지 표시해요.</p>
      <div className="pair">
        {(Object.keys(actions) as Action[]).map((k) => {
          const index = draft.indexOf(k);
          const Icon = actions[k];
          return (
            <button
              key={k}
              disabled={index < 0 && draft.length === 6}
              className={index < 0 ? "secondary" : "tint"}
              aria-pressed={index >= 0}
              onClick={() => set(index < 0 ? [...draft, k] : draft.filter((a) => a !== k))}
            >
              <Icon />
              {k} {index >= 0 && index + 1}
            </button>
          );
        })}
      </div>
      <button className="primary" disabled={!draft.length} onClick={() => save(draft)}>
        <Check />
        적용하기
      </button>
    </>
  );
}

export function JobDetails({
  job,
  customer,
  repair,
  diagram,
}: {
  job: Job;
  customer: () => void;
  repair: () => void;
  diagram: () => void;
}) {
  const m = job.machine;
  return (
    <>
      <button className="line" onClick={customer}>
        <MachinePhoto machine={m} />
        <span>
          {m.customer} · {m.model}
          <small>
            {m.area} · {m.serial}
          </small>
        </span>
        <ChevronRight />
      </button>
      <div className="spread">
        <Status job={job} />
        <span>
          {job.worker} · {job.days}일째 {job.visit && " · 방문 " + job.visit}
        </span>
      </div>
      <h3>{job.issue}</h3>
      {job.waiting && <div className="notice">부품 입고를 기다리고 있어요.</div>}
      {job.notes && <p>{job.notes}</p>}
      {job.parts?.map((code) => <p key={code}>{code}</p>)}
      <div className="pair">
        <button className="secondary" onClick={diagram}>
          <BookOpen />
          부품 도면
        </button>
        <button className="primary" onClick={repair}>
          <Wrench />
          수리 입력
        </button>
      </div>
    </>
  );
}

export function NewJob({ branch, save }: { branch: Branch; save: ViewJob }) {
  const options = machines.filter((m) => m.branch === branch);
  const [machine, set] = useState<Machine>(options[0]);
  const [issue, setIssue] = useState("");
  const [visit, setVisit] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (issue.trim())
          save({
            id: Date.now(),
            machine,
            issue: issue.trim(),
            visit,
            worker: "직원A",
            days: 1,
            status: "수리대기",
          });
      }}
    >
      <p className="notice">가상 작업이에요. 실제 고객 정보는 입력하지 마세요.</p>
      <label>
        고객과 기계
        <select onChange={(e) => set(options[+e.target.value])}>
          {options.map((m, i) => (
            <option key={m.serial} value={i}>
              {m.customer} · {m.model}
            </option>
          ))}
        </select>
      </label>
      <label>
        요청 사항
        <input
          placeholder="예시) 엔진 소음 점검"
          required
          maxLength={70}
          value={issue}
          onChange={(e) => setIssue(e.target.value)}
        />
      </label>
      <label>
        오늘 방문 시간 (선택)
        <input type="time" value={visit} onChange={(e) => setVisit(e.target.value)} />
      </label>
      <button className="primary" disabled={!issue.trim()}>
        작업 등록
      </button>
    </form>
  );
}

export function Repair({ jobs, initial, part, save }: { jobs: Job[]; initial?: Job; part?: Part; save: ViewJob }) {
  const [job, setJob] = useState(jobs.find((j) => j.id === initial?.id) ?? jobs[0]);
  if (!job) return <p>이 모델에 등록된 작업이 없어요. 지점과 모델을 확인해 주세요.</p>;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const completed = job.status === "수리완료" || job.status === "출고대기";
        save({
          ...job,
          waiting: !completed && !!job.waiting,
          parts: part ? Array.from(new Set([...(job.parts ?? []), part.code])) : job.parts,
        });
      }}
    >
      <label>
        작업 선택
        <select value={job.id} onChange={(e) => setJob(jobs.find((j) => j.id === +e.target.value))}>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.machine.customer} · {j.machine.model} · {j.issue}
            </option>
          ))}
        </select>
      </label>
      <label>
        작업 상태
        <select
          aria-label="작업 상태"
          value={job.status}
          onChange={(e) => setJob({ ...job, status: e.target.value as Job["status"] })}
        >
          {OP_STATUS_ORDER.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {!["수리완료", "출고대기"].includes(job.status) && (
        <label className="row">
          <input
            type="checkbox"
            checked={!!job.waiting}
            onChange={(e) => setJob({ ...job, waiting: e.target.checked })}
          />
          부품대기 표시
        </label>
      )}
      {part && (
        <div className="notice">
          {part.label} · {part.code}
          <br />
          시연용 부품이에요. 호환 여부는 원본에서 확인해 주세요.
        </div>
      )}
      <label>
        수리 내용
        <textarea
          placeholder="시연용 내용만 입력해 주세요."
          maxLength={250}
          value={job.notes ?? ""}
          onChange={(e) => setJob({ ...job, notes: e.target.value })}
        />
      </label>
      <button className="primary">시안에 저장</button>
    </form>
  );
}

export type Posting = "입금 등록" | "부품 판매" | "지출 등록";
export type Entry = { machine: Machine; type: Posting; amount: number };

export function Accounting({
  type,
  options,
  remaining,
  save,
}: {
  type: Posting;
  options: Machine[];
  remaining: (m: Machine) => number;
  save: (e: Entry) => void;
}) {
  const [m, set] = useState(options[0]);
  const [amount, change] = useState(10000);
  const payment = type === "입금 등록";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save({ machine: m, type, amount });
      }}
    >
      {type !== "지출 등록" && (
        <label>
          고객
          <select onChange={(e) => set(options[+e.target.value])}>
            {options.map((o, i) => (
              <option key={o.serial} value={i}>
                {o.customer}
              </option>
            ))}
          </select>
        </label>
      )}
      {payment && <p>현재 미수금 {won(remaining(m))}</p>}
      <label>
        {type === "부품 판매" ? "외상 판매 금액" : "금액"} (원)
        <input
          type="number"
          required
          min={1}
          max={payment ? remaining(m) : 9999999}
          value={amount || ""}
          onChange={(e) => change(+e.target.value)}
        />
      </label>
      <p className="notice">가상 지점 실적에만 반영돼요. 실제 거래와 재고에는 영향이 없어요.</p>
      <button className="primary" disabled={amount <= 0 || (payment && amount > remaining(m))}>
        시안에 저장
      </button>
    </form>
  );
}
