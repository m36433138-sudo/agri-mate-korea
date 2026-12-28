import { num, type Flow, type FlowFacts, type FlowStep } from "./types.ts";

/** 남은 할 일 가짓수. 이름과 급여는 넣지 않는다 */
const left = (f: FlowFacts, none: string) => (f.total == null ? "할 일을 모아 뒀어요" : num(f, "left") === 0 ? none : `${num(f, "left")}가지 남았어요${num(f, "late") > 0 ? ` (${num(f, "late")}가지는 날짜가 지났어요)` : ""}`);
const step = (key: string, title: string, ask: string, button: string): FlowStep => ({ key, kind: "action", title, ask, button, ready: (f) => left(f, "다 했어요"), undo: "인사관리 › 서류 › 입사·퇴사 목록의 ⋯ 「할 일 모두 보기」에서 되돌려요" });

export const hire: Flow = {
  key: "hire", title: "새 직원", hint: "새로 온 직원의 계약서·보험·교육을 차례로 해요", group: "사람", need: [], private: true,
  steps: [
    step("info", "기본 정보", "전화·주소·비상 연락처를 채우면 저절로 넘어가요.", "빈칸 채우기"),
    step("contract", "계약서", "일을 시작하는 날 안에 계약서를 쓰고 한 부를 줘요.", "계약서 쓰기"),
    step("papers", "받을 서류", "동의서를 받아요. 지문이 싫으면 다른 방법을 적어요.", "서류 받기"),
    step("insurance", "보험 신고", "신고는 공단이나 세무사가 해요. 한 날짜만 적어 주세요.", "신고한 날 적기"),
    step("start", "교육과 계정", "채용 때 안전교육을 하고 전산 계정을 만들어요.", "교육·계정 하기"),
  ],
};
export const leaveJob: Flow = {
  key: "leave_job", title: "그만두는 직원", hint: "그만두는 직원의 일·물건·계정을 차례로 정리해요", group: "사람", need: [], private: true,
  steps: [
    step("reason", "퇴사일과 사유", "본인과 날짜와 사유를 맞춰요.", "날짜·사유 맞추기"),
    step("handover", "남은 일 넘기기", "맡은 일의 담당을 다른 사람으로 바꿔요.", "일 넘기기"),
    step("close", "계정·물건", "열쇠와 공구를 돌려받고, 지문 단말기와 전산 계정을 닫아요.", "돌려받고 닫기"),
    step("settle", "마지막 정산", "금액은 급여 담당이 정해요. 여기에는 준 날만 적어요.", "정산한 날 적기"),
    step("insurance", "보험·세금", "신고는 공단이나 세무사가 해요. 한 날짜만 적어 주세요.", "신고한 날 적기"),
    step("keep", "서류 보관", "언제까지 보관하는지 보고 끝내요. 저절로 지우지 않아요.", "보관 날짜 보기"),
  ],
};
