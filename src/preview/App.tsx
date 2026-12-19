import { useEffect, useState } from "react";
import {
  ArrowLeft,
  BellRing,
  BookOpen,
  CalendarDays,
  ChevronRight,
  CircleAlert,
  Package,
  Plus,
  Search,
} from "lucide-react";
import {
  type Branch,
  type Team,
  type Job,
  type Machine,
  type Part,
  sampleJobs,
  visitsOf,
  isUpcoming,
  machines,
  books,
  bookFor,
  matches,
  errors,
  won,
} from "./data";
import { Navigation, type Page } from "./Navigation";
import { Board, Queue, Schedule, Summary, Shortcuts, Revenue } from "./Work";
import { type Filter, type Action, defaults } from "./actions";
import {
  Modal,
  SearchAll,
  JobDetails,
  EditShortcuts,
  Repair,
  NewJob,
  Accounting,
  type Entry,
  type Posting,
} from "./Dialogs";
import { Diagram, type DiagramStart } from "./Diagram";
import { MachinePhoto } from "./Artwork";
import { TechnicianHome, type Design } from "./Home";
import { ShareControl, ShareOptions } from "./Trip";
import { useTrip } from "./useTrip";

type Popup =
  | "출장 위치 공유"
  | "작업 등록"
  | "작업 상세"
  | "바로가기 편집"
  | "통합 검색"
  | "업무 알림"
  | "도면 준비 중"
  | "수리 입력"
  | "보험수리"
  | "사진 검색"
  | Posting;
const dateLabel = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
  weekday: "long",
}).format(new Date());

export function App() {
  const [design, choose] = useState<Design>("A");
  const { trip, setTrip } = useTrip();
  const [team, setTeam] = useState<Team>("기사팀");
  const [branch, setBranch] = useState<Branch>("장흥");
  const [page, setPage] = useState<Page>("홈");
  const [popup, show] = useState<Popup | null>(null);
  const [menu, toggle] = useState(false);
  const [shortcutLists, customize] = useState(defaults);
  const [jobs, setJobs] = useState(sampleJobs);
  const [job, selectJob] = useState<Job>();
  const [filter, setFilter] = useState<Filter>("전체");
  const [own, setOwn] = useState(false);
  const [customer, setCustomer] = useState<Machine>();
  const [tab, setTab] = useState("보유 기계");
  const [query, setQuery] = useState("");
  const [start, setStart] = useState<DiagramStart>({ model: "YT5113AR" });
  const [part, setPart] = useState<Part>();
  const [baskets, setBaskets] = useState<Record<Branch, string[]>>({ 장흥: [], 강진: [] });
  const orders = baskets[branch];
  function toggleOrder(code: string) {
    const updated = orders.includes(code) ? orders.filter((c) => c !== code) : [...orders, code];
    setBaskets({ ...baskets, [branch]: updated });
  }
  const [entries, setEntries] = useState<Entry[]>([]);
  const [message, notify] = useState("");

  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !popup) {
        e.preventDefault();
        toggle(false);
        show("통합 검색");
      }
      if (e.key === "Escape") toggle(false);
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [popup]);
  useEffect(() => {
    if (!message) return;
    const id = window.setTimeout(() => notify(""), 2400);
    return () => window.clearTimeout(id);
  }, [message]);

  const site = jobs.filter((j) => j.machine.branch === branch);
  const customers = machines.filter((m) => m.branch === branch);
  const mine = site.filter((j) => j.worker === "직원A");
  const homeJobs = team === "기사팀" ? mine : site;
  const alerts = site.filter((j) => j.waiting || j.status === "출고대기");
  const transactions = entries.filter((e) => e.machine.branch === branch);
  const sum = (type: Posting) => transactions.filter((e) => e.type === type).reduce((acc, e) => acc + e.amount, 0);
  const remaining = (m: Machine) =>
    transactions.reduce(
      (n, e) =>
        m !== e.machine || e.type === "지출 등록" ? n : n + (e.type === "입금 등록" ? -e.amount : e.amount),
      Number(m.balance),
    );
  const totals = {
    balance: customers.reduce((n, m) => n + remaining(m), 0),
    sales: (branch === "장흥" ? 3650000 : 2450000) + sum("부품 판매"),
    received: (branch === "장흥" ? 2500000 : 1750000) + sum("입금 등록"),
    costs: (branch === "장흥" ? 700000 : 510000) + sum("지출 등록"),
  };

  function go(next: Page) {
    notify("");
    setPage(next);
    show(null);
    toggle(false);
    setQuery("");
    setCustomer(undefined);
    setFilter("전체");
    setOwn(false);
    if (next === "부품 도면") setStart({ model: "YT5113AR" });
    window.scrollTo(0, 0);
  }
  function openBoard(status: Filter) {
    go("작업현황판");
    setOwn(team === "기사팀");
    setFilter(status);
  }
  function openJob(j: Job) {
    selectJob(j);
    show("작업 상세");
  }
  function repair(j?: Job, p?: Part) {
    selectJob(j);
    setPart(p);
    show("수리 입력");
  }
  function save(j: Job) {
    setJobs((old) => (old.some((x) => x.id === j.id) ? old.map((x) => (x.id === j.id ? j : x)) : [j, ...old]));
    show(null);
    if (popup === "작업 등록" || part) openJob(j);
    else notify("시안에 저장했어요.");
  }
  function hub(m: Machine, initial = "보유 기계") {
    go("고객관리");
    if (branch !== m.branch) setTrip(undefined);
    setBranch(m.branch);
    setCustomer(m);
    setTab(initial);
  }
  function diagram(model: string, code?: string, machine?: Machine, selected?: Job) {
    if (!bookFor(model)) {
      show("도면 준비 중");
      return;
    }
    go("부품 도면");
    setStart({ model, code, machine, job: selected });
  }
  const jobDiagram = (j: Job) => diagram(j.machine.model, undefined, j.machine, j);
  function run(action: Action) {
    switch (action) {
      case "수리 입력":
        return repair();
      case "출고대기":
        return openBoard("출고대기");
      case "입금 등록":
      case "지출 등록":
      case "부품 판매":
      case "사진 검색":
      case "보험수리":
        return show(action);
      default:
        go(action);
    }
  }
  const title = customer?.customer ?? (page === "홈" ? "오늘의 업무" : page);
  const search = (
    <label className="query">
      <Search />
      <input
        aria-label="목록 검색"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={page === "부품관리" ? "부품명 또는 부품번호" : "고객, 모델 또는 제조번호"}
      />
    </label>
  );
  const people = customers.filter((m) => matches([m.customer, m.model, m.serial, m.area].join(" "), query));
  const inventory = books
    .flatMap((b) => b.parts.map((p) => ({ ...p, book: b })))
    .filter((p) => matches(p.code + p.label + p.book.maker, query));
  const partsJobs = site.filter(
    (j) => j.machine.model === start.model && (!start.machine || start.machine === j.machine),
  );

  const technicianHome = team === "기사팀" && page === "홈";
  const share = (
    <ShareControl
      trip={trip}
      begin={() => show("출장 위치 공유")}
      stop={() => {
        setTrip(undefined);
        notify("위치 공유를 종료했어요.");
      }}
    />
  );
  const shortcuts = <Shortcuts run={run} list={shortcutLists[team]} edit={() => show("바로가기 편집")} />;
  return (
    <div className="app">
      <Navigation
        {...{ team, branch, page, go, menu }}
        setTeam={(v) => {
          setTrip(undefined);
          setTeam(v);
          go("홈");
        }}
        setBranch={(v) => {
          setTrip(undefined);
          setBranch(v);
          go("홈");
        }}
        search={() => show("통합 검색")}
        alerts={() => show("업무 알림")}
        toggle={() => toggle(!menu)}
        hasAlerts={!!alerts.length}
      />
      {!technicianHome && (trip || page === "홈") && <div className="share-strip">{share}</div>}
      <main>
        {!technicianHome && (
          <div className="heading spread">
            <div className="row">
              {customer && (
                <button className="icon" aria-label="고객 목록" onClick={() => go("고객관리")}>
                  <ArrowLeft />
                </button>
              )}
              <h1>{title}</h1>
              {page === "홈" && (
                <span className="date">
                  <CalendarDays />
                  {dateLabel}
                </span>
              )}
            </div>
            {(page === "홈" || page === "작업현황판" || page === "방문수리") && (
              <button className="primary" onClick={() => show("작업 등록")}>
                <Plus />
                작업 등록
              </button>
            )}
            {page === "부품 도면" && (
              <button className="secondary" onClick={() => go("부품관리")}>
                <Package />
                주문 목록 {orders.length}
              </button>
            )}
            {page === "거래 원장" && (
              <button className="primary" onClick={() => show("입금 등록")}>
                <Plus />
                입금 등록
              </button>
            )}
            {page === "홈" && <span className="mobile demo">시안 · 가상 데이터</span>}
          </div>
        )}
        {technicianHome && (
          <TechnicianHome
            {...{ design, choose, trip, share, shortcuts, openBoard }}
            jobs={homeJobs}
            open={openJob}
            date={dateLabel}
            allVisits={() => go("방문수리")}
            register={() => show("작업 등록")}
          />
        )}
        {page === "홈" && !technicianHome && (
          <>
            <Summary {...{ team, run, openBoard, ...totals }} jobs={homeJobs} />
            {shortcuts}
            <div className="columns">
              <Queue jobs={homeJobs} open={openJob} seeAll={() => openBoard("전체")} />
              <Revenue {...totals} />
            </div>
          </>
        )}
        {page === "작업현황판" && (
          <>
            <div className="switch">
              <button aria-pressed={!own} onClick={() => setOwn(false)}>
                지점 전체
              </button>
              <button aria-pressed={own} onClick={() => setOwn(true)}>
                내 작업
              </button>
            </div>
            <Board
              jobs={own ? mine : site}
              open={openJob}
              filter={filter}
              select={setFilter}
              diagram={jobDiagram}
              repair={repair}
            />
          </>
        )}
        {page === "방문수리" && (
          <div className="columns">
            <Schedule jobs={site} open={openJob} />
            <section className="panel">
              <h2>방문 작업</h2>
              <p className="muted">일정을 누르면 약도에서 방문 순서를 확인할 수 있어요.</p>
              {site
                .filter((j) => j.visit)
                .map((j) => (
                  <button key={j.id} className="line" onClick={() => openJob(j)}>
                    <MachinePhoto machine={j.machine} />
                    <span>
                      {j.machine.customer} · {j.worker}
                      <small>{j.issue}</small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
            </section>
          </div>
        )}
        {page === "고객관리" && customer && (
          <>
            <div className="filters">
              {["보유 기계", "수리 이력", "거래 원장", "보험수리"].map((t) => (
                <button key={t} aria-pressed={t === tab} onClick={() => setTab(t)}>
                  {t}
                </button>
              ))}
            </div>
            {tab === "보유 기계" && (
              <section className="panel machine-detail">
                <MachinePhoto machine={customer} />
                <div>
                  <p>
                    {customer.maker} · {customer.type}
                  </p>
                  <h2>{customer.model}</h2>
                  <p>제조번호 {customer.serial}</p>
                  <button className="primary" onClick={() => diagram(customer.model, undefined, customer)}>
                    <BookOpen />이 기계 부품 도면
                  </button>
                </div>
              </section>
            )}
            {tab === "수리 이력" && (
              <Queue
                jobs={site.filter((j) => j.machine === customer)}
                open={openJob}
                seeAll={() => go("작업현황판")}
              />
            )}
            {tab === "거래 원장" && (
              <section className="panel">
                <h2>미수금 {won(remaining(customer))}</h2>
                <p>기존 미수금 {won(customer.balance)}</p>
                {transactions
                  .filter((e) => e.machine === customer && e.type !== "지출 등록")
                  .map((e, i) => (
                    <p key={i}>
                      {e.type} · {won(e.amount)}
                    </p>
                  ))}
              </section>
            )}
            {tab === "보험수리" && (
              <section className="panel">
                <h2>{customer.model}</h2>
                <p>{customer === customers[0] ? "보험수리 견적 검토 중" : "접수된 보험수리가 없어요."}</p>
              </section>
            )}
          </>
        )}
        {((page === "고객관리" && !customer) || page === "거래 원장") && (
          <section className="panel directory">
            {search}
            {people.map((m) => (
              <button
                className="line"
                key={m.serial}
                onClick={() => hub(m, page === "거래 원장" ? page : undefined)}
              >
                <MachinePhoto machine={m} />
                <span>
                  {m.customer} · {m.area}
                  <small>
                    {m.model} · {m.serial}
                  </small>
                </span>
                {page === "거래 원장" && <b>{won(remaining(m))}</b>}
                <ChevronRight />
              </button>
            ))}
            {!people.length && <p className="empty">일치하는 고객이 없어요.</p>}
          </section>
        )}
        {page === "부품 도면" && (
          <Diagram
            key={start.model + start.code}
            start={start}
            chooseModel={(model) => setStart({ model })}
            orders={orders}
            order={toggleOrder}
            repair={(p, j) => repair(j, p)}
          />
        )}
        {page === "부품관리" && (
          <section className="panel directory">
            <h2>
              주문 목록 <em>{orders.length}</em>
            </h2>
            {orders.map((code) => (
              <div key={code} className="spread">
                <b>{code}</b>
                <button className="text" onClick={() => toggleOrder(code)}>
                  빼기
                </button>
              </div>
            ))}
            <p className="muted">목록에 담아도 실제로 발주되지 않아요.</p>
            {search}
            {inventory.map((p) => (
              <button className="line" key={p.code} onClick={() => diagram(p.book.models[0], p.code)}>
                <Package />
                <span>
                  {p.label}
                  <small>
                    {p.book.maker} · {p.code}
                  </small>
                </span>
                <small>
                  장흥 {p.stock[0]}개 · 강진 {p.stock[1]}개
                </small>
                <ChevronRight />
              </button>
            ))}
            {!inventory.length && <p className="empty">일치하는 부품이 없어요.</p>}
          </section>
        )}
        {page === "에러코드" && (
          <section className="panel directory">
            <h2>에러코드 예시</h2>
            {errors.map((e) => (
              <button key={e.code} className="line" onClick={() => diagram(e.model)}>
                <CircleAlert />
                <span>
                  {e.code} · {e.label}
                  <small>{e.detail}</small>
                </span>
                도면
                <ChevronRight />
              </button>
            ))}
          </section>
        )}
        {page === "실적현황" && (
          <div className="columns">
            <Revenue {...totals} />
            <section className="panel directory">
              <h2>{branch}점 작업 배정</h2>
              {["직원A", "직원B"].map((worker) => (
                <p className="spread" key={worker}>
                  {worker}
                  <b>{site.filter((j) => j.worker === worker).length}건</b>
                </p>
              ))}
              <button className="secondary" onClick={() => go("작업현황판")}>
                작업현황판
                <ChevronRight />
              </button>
            </section>
          </div>
        )}
      </main>
      {popup && (
        <Modal key={popup} title={popup} close={() => show(null)}>
          {popup === "출장 위치 공유" && (
            <ShareOptions
              visits={visitsOf(mine).filter(isUpcoming)}
              start={(value) => {
                setTrip(value);
                show(null);
              }}
            />
          )}
          {popup === "통합 검색" && <SearchAll customer={(m) => hub(m)} diagram={diagram} />}
          {popup === "작업 상세" && (
            <JobDetails
              job={job}
              customer={() => hub(job.machine)}
              repair={() => repair(job)}
              diagram={() => jobDiagram(job)}
            />
          )}
          {popup === "작업 등록" && <NewJob branch={branch} save={save} />}
          {popup === "수리 입력" && (
            <Repair jobs={part ? partsJobs : site} initial={job} part={part} save={save} />
          )}
          {popup === "바로가기 편집" && (
            <EditShortcuts
              list={shortcutLists[team]}
              save={(list) => {
                customize({ ...shortcutLists, [team]: list });
                show(null);
              }}
            />
          )}
          {popup === "업무 알림" &&
            (alerts.length ? (
              alerts.map((j) => (
                <button key={j.id} className="line" onClick={() => openJob(j)}>
                  <BellRing />
                  <span>
                    {j.machine.customer} · {j.machine.model}
                    <small>{j.waiting ? "부품대기" : j.status}</small>
                  </span>
                  <ChevronRight />
                </button>
              ))
            ) : (
              <p>새 알림이 없어요.</p>
            ))}
          {popup === "도면 준비 중" && (
            <p>이 모델은 예시 도면이 없어요. 얀마 YT5113AR 또는 존디어 6155M으로 체험해 보세요.</p>
          )}
          {popup === "보험수리" && (
            <button className="line" onClick={() => hub(customers[0], "보험수리")}>
              {customers[0].customer} · 견적 검토 중 <ChevronRight />
            </button>
          )}
          {popup === "사진 검색" && (
            <>
              <p>예시 사진으로 관련 도면을 확인해 보세요. 사진을 전송하지 않아요.</p>
              {[machines[0], machines[4]].map((m) => (
                <button className="line" key={m.serial} onClick={() => diagram(m.model)}>
                  <MachinePhoto machine={m} />
                  {m.model} 도면 보기
                  <ChevronRight />
                </button>
              ))}
            </>
          )}
          {(popup === "입금 등록" || popup === "지출 등록" || popup === "부품 판매") && (
            <Accounting
              type={popup}
              options={customers}
              remaining={remaining}
              save={(entry) => {
                setEntries([entry, ...entries]);
                show(null);
                notify("시안에 반영했어요.");
              }}
            />
          )}
        </Modal>
      )}
      {message && !popup && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </div>
  );
}
