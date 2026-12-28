import type { ComponentType } from "react";
import type { FlowRun, FlowStepRow } from "@/lib/flows";

/**
 * 업무마다 따로 필요한 화면 조각. 그 순서를 열었을 때만 받는다.
 * action = 「저장 버튼」 단계의 창(누르면 열리고, 저장이 끝나면 onDone), detail = 「자세히 보기」로 접어 둔 표.
 */
export type FlowPartProps = { run: FlowRun; row: FlowStepRow; onDone: () => void; onClose: () => void };
export type FlowParts = { action?: Record<string, ComponentType<FlowPartProps>>; detail?: Record<string, ComponentType<FlowPartProps>> };

export const FLOW_PARTS: Record<string, () => Promise<{ default: FlowParts }>> = {
  month_close: () => import("./month_close"),
  vat_prep: () => import("./vat_prep"),
  payday: () => import("./payday"),
  sale_close: () => import("./sale_close"),
  hire: () => import("./hire"),
  leave_job: () => import("./hire"),
};
