import { Bell, Building2, ChevronDown, House, Menu, Search, Sparkles, X } from "lucide-react";
import { Brand } from "./Artwork";
import { actions } from "./actions";
import { branches, teams, type Branch, type Team } from "./data";

const links = {
  "내 업무": ["홈", "작업현황판", "방문수리"],
  "고객 · 정비": ["고객관리", "부품 도면", "부품관리", "에러코드"],
  경영: ["거래 원장", "실적현황"],
} as const;
export type Page = (typeof links)[keyof typeof links][number];
const bottom: Page[] = ["홈", "작업현황판", "고객관리", "부품 도면"];
interface Props {
  team: Team;
  branch: Branch;
  page: Page;
  setTeam: (team: Team) => void;
  setBranch: (branch: Branch) => void;
  go: (page: Page) => void;
  search: () => void;
  alerts: () => void;
  menu: boolean;
  toggle: () => void;
  hasAlerts: boolean;
}
export function Navigation({
  page,
  team,
  branch,
  setBranch,
  setTeam,
  go,
  search,
  alerts,
  toggle,
  menu,
  hasAlerts,
}: Props) {
  function nav(key: Page) {
    const Icon = key === "홈" ? House : actions[key];
    return (
      <button key={key} aria-current={page === key ? "page" : undefined} onClick={() => go(key)}>
        <Icon />
        {key}
      </button>
    );
  }
  return (
    <>
      {menu && <button className="scrim" aria-label="메뉴 닫기" onClick={toggle} />}
      <aside className={menu ? "visible" : ""} aria-label="업무 메뉴">
        <div className="spread">
          <button onClick={() => go("홈")}>
            <Brand />
          </button>
          <button className="mobile icon" aria-label="닫기" onClick={toggle}>
            <X />
          </button>
        </div>
        <nav>
          {Object.entries(links).map(([group, items]) => (
            <div key={group}>
              <h3>{group}</h3>
              {items.map(nav)}
            </div>
          ))}
        </nav>
        <footer>
          <strong>
            <Sparkles />
            CSGM 2.0 시안
          </strong>
          <small>
            가상 데이터로 체험해요.
            <br />
            새로고침하면 초기화돼요.
          </small>
        </footer>
      </aside>
      <header className="top">
        <button onClick={() => go("홈")} className="mobile">
          <Brand />
        </button>
        <label className="picker branch">
          <Building2 />
          {branch}점<ChevronDown />
          <select aria-label="지점 변경" value={branch} onChange={(e) => setBranch(e.target.value as Branch)}>
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}점
              </option>
            ))}
          </select>
        </label>
        <button className="search" onClick={search} aria-label="통합 검색">
          <Search />
          <span>고객, 기계, 부품번호 통합 검색</span>
          <kbd>Ctrl K</kbd>
        </button>
        <button className="icon bell" onClick={alerts} aria-label="업무 알림">
          <Bell />
          {hasAlerts && <i />}
        </button>
        <label className="picker profile">
          <span className="avatar">A</span>
          <span>
            <b>직원A</b>
            {team}
          </span>
          <ChevronDown />
          <select aria-label="직무 변경" value={team} onChange={(e) => setTeam(e.target.value as Team)}>
            {teams.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </header>
      <nav className="bottom">
        {bottom.map(nav)}
        <button onClick={toggle}>
          <Menu />
          전체
        </button>
      </nav>
    </>
  );
}
