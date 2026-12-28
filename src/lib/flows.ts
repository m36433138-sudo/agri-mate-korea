/** 「순서대로 하기」 화면 쪽 규칙 (글은 supabase/functions/_shared/flows, 진행은 DB flow_state) */
import { FLOWS } from "../../supabase/functions/_shared/flows/index";
import type { Flow, FlowFacts, FlowState, FlowStep, FlowStepKind } from "../../supabase/functions/_shared/flows/types";

export * from "../../supabase/functions/_shared/flows/types";
export { FLOWS };

export type FlowReason = { text: string; url?: string | null };
export type FlowMark = { mark: "confirm" | "outside" | "skip"; by: string | null; at: string; note: string | null; done_on: string | null };
export type FlowStepRow = { key: string; kind: FlowStepKind; state: FlowState; hash: string; facts: FlowFacts; blocked: FlowReason[]; warn: FlowReason[]; mark: FlowMark | null };
export type FlowRunHead = { id: string; flow: string; subject: string; company: string | null; can: boolean; title: string; due_on: string | null; status: "doing" | "done" | "cancelled"; now: string | null; done: number; total: number };
export type FlowRun = FlowRunHead & { steps: FlowStepRow[] };
export type FlowSuggest = { subject: string; title: string; company?: string | null; due_on?: string | null };
export type FlowBoardKind = { key: string; title: string; can: boolean; runs: FlowRunHead[]; suggest: FlowSuggest[]; last: { id: string; title: string; at: string | null } | null };

export const flowOf = (key: string | null | undefined): Flow | undefined => FLOWS.find((f) => f.key === key);
export const stepOf = (flow: Flow | undefined, key: string): FlowStep | undefined => flow?.steps.find((s) => s.key === key);
export const runPath = (id: string) => `/flow/run/${id}`;

/** 정리하러 가는 주소에 돌아올 곳을 붙인다 */
export function withBack(url: string, run: Pick<FlowRunHead, "id" | "title">): string {
  const [path, qs] = url.split("?");
  const p = new URLSearchParams(qs ?? "");
  p.set("back", run.id);
  p.set("backTitle", run.title);
  return `${path}?${p}`;
}

/** 끝난 단계 오른쪽에 붙는 말: 「직원가 · 1월 4일」 「저절로 끝」 「건너뜀 · 이유」 */
export function doneBy(row: FlowStepRow): string {
  const m = row.mark;
  if (!m) return row.kind === "action" ? "끝" : "저절로 끝";
  const at = m.done_on ?? new Date(new Date(m.at).getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  const day = `${Number(at.slice(5, 7))}월 ${Number(at.slice(8, 10))}일`;
  return [m.mark === "skip" ? "건너뜀" : m.by, day].filter(Boolean).join(" · ");
}

/** 되돌릴 수 있는 단계인지: 사람이 누른 확인만. 저장 버튼으로 끝난 것은 그 화면에서 되돌린다 */
export const canUndo = (run: FlowRun, row: FlowStepRow): boolean =>
  run.can && row.state === "done" && !!row.mark
  && !run.steps.slice(run.steps.indexOf(row) + 1).some((s) => s.state === "done" && (s.kind === "action" || !!s.mark));

/** 기한까지 남은 날 */
export function dueText(due: string | null | undefined, today: string): string | null {
  if (!due) return null;
  const n = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return n === 0 ? "오늘까지" : n > 0 ? `${n}일 남음` : `${-n}일 지남`;
}
