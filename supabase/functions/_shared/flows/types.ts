/**
 * 「순서대로 하기」 화면의 글. 진행 상태는 DB(flow_state)가 정하고, 여기에는 사람이 읽을 말만 둔다.
 * 다른 것을 가져오지 않는 순수 파일이라 화면(src/lib/flows.ts)과 도우미 함수가 같이 쓴다.
 */
export type FlowFacts = Record<string, unknown>;
export type FlowStepKind = "auto" | "confirm" | "action" | "outside";
export type FlowState = "done" | "ready" | "blocked" | "stale" | "waiting";

export type FlowStep = {
  /** SQL _flow_facts_<업무> 의 key 와 같아야 한다 (flows.test.ts 가 지킨다) */
  key: string;
  /** auto 자료가 맞으면 저절로 · confirm 본 숫자를 확인 · action 저장 버튼 · outside 밖에서 한 일을 날짜와 함께 */
  kind: FlowStepKind;
  /** 열 자 안팎 */
  title: string;
  /** 전산이 미리 채워 둔 것 한 줄 (숫자는 셋까지) */
  ready: (f: FlowFacts) => string;
  /** 사람이 볼 것 하나 */
  ask?: string;
  /** 정리하러 가는 화면. 순서로 돌아오는 표시(?back=)는 화면이 붙인다 */
  go?: { label: string; url: string };
  /** 큰 버튼 글자 */
  button: string;
  /** 되돌리는 방법 한 줄 */
  undo: string;
  /** 건너뛸 수 있는지 (이유를 꼭 적는다) */
  canSkip?: boolean;
  /** 날짜 칸 이름 (outside 에서 씀) */
  dateLabel?: string;
};

export type Flow = {
  /** flow_kinds.key 와 같다 */
  key: string;
  title: string;
  /** 언제 하는 일인지 한 줄 */
  hint: string;
  group: "돈" | "사람" | "현장";
  /** 이 권한 중 하나면 볼 수 있다 (SQL _flow_can_<업무> 와 같게). 관리자는 늘 된다 */
  need: string[];
  steps: FlowStep[];
  /** 업무 길잡이 id (「처음이면 설명 보기」) */
  guide?: string;
  /** 도우미 AI에 화면 내용을 보내지 않는다 (월급) */
  private?: boolean;
};

/** facts 의 숫자 (없으면 0) */
export const num = (f: FlowFacts, k: string): number => Number(f[k] ?? 0) || 0;
/** 「입금 3건, 출금 5건」 — 0건은 빼고, 모두 0이면 none */
export function counts(f: FlowFacts, list: [string, string, string?][], none: string): string {
  const on = list.filter(([k]) => num(f, k) > 0).map(([k, label, unit = "건"]) => `${label} ${num(f, k).toLocaleString("ko-KR")}${unit}`);
  return on.length ? on.join(", ") : none;
}
