import { num, type Flow } from "./types.ts";

/** 월급날: 금액은 이 화면·알림에 넣지 않는다. 사람 수와 할 일만 */
export const payday: Flow = {
  key: "payday", title: "월급날", hint: "달마다 한 번, 근태를 확인하고 월급을 줘요", group: "사람", need: [], private: true,
  steps: [
    { key: "work", kind: "auto", title: "근태 확정", button: "근태 확정하러 가기",
      ready: () => "지문·휴가·공휴일로 하루하루 시간을 나눠 뒀어요",
      ask: "이상한 날만 답해 주고 「이 달 확정」을 누르면 저절로 넘어가요.",
      go: { label: "근태 확정", url: "/payroll?tab=work" }, undo: "급여를 확정하기 전이면 근태 확정 화면에서 이유를 적고 다시 열어요" },
    { key: "lines", kind: "confirm", title: "수당·공제 확인", button: "맞아요, 다음",
      ready: (f) => (f.made ? (f.first ? `${num(f, "people")}명을 처음 계산했어요` : num(f, "changed") > 0 ? `${num(f, "people")}명 가운데 ${num(f, "changed")}명이 지난달과 달라요` : `${num(f, "people")}명 모두 지난달과 같아요`) : "근태와 급여 조건으로 계산할 준비가 됐어요"),
      ask: "지난달과 다른 사람만 보면 돼요. 바뀐 까닭이 맞나요?", undo: "「확인 풀기」로 다시 볼 수 있어요" },
    { key: "confirm", kind: "action", title: "금액 확정", button: "금액 확정하기",
      ready: (f) => `${num(f, "people")}명 월급을 이대로 잠가요`,
      ask: "합계가 지난달과 크게 다르지 않은지 한 번만 더 봐 주세요.", undo: "명세서를 보내기 전이면 급여대장에서 이유를 적고 풀어요. 보낸 뒤에는 「정정 명세서」로 고쳐요" },
    { key: "issue", kind: "action", title: "명세서 보내기", button: "명세서 보내기",
      ready: (f) => (num(f, "left") > 0 ? `${num(f, "left")}명에게 아직 안 보냈어요${num(f, "paper") > 0 ? ` (${num(f, "paper")}명은 종이로)` : ""}` : "모두에게 보냈어요"),
      ask: "본인 화면에만 보이고, 알림에는 금액이 안 들어가요.", undo: "아무도 안 봤으면 급여대장의 「명세서 거두기」, 본 뒤에는 「정정 명세서」" },
    { key: "pay", kind: "action", title: "이체", button: "이체하기",
      ready: (f) => (num(f, "left") > 0 ? `아직 ${num(f, "left")}명에게 보내야 해요` : "모두 보냈어요"),
      ask: "돈은 은행에서 직접 보내고, 보낸 뒤에 여기서 「보냈어요」만 눌러 주세요.", undo: "급여대장에서 이유를 적고 이체 표시를 풀어요. 통장과 이어진 것은 통장·자금에서 먼저 풀어요" },
    { key: "remit", kind: "outside", title: "세금·보험 자료", button: "자료를 넘겼어요", dateLabel: "넘긴 날",
      ready: (f) => (num(f, "left") > 0 ? `낼 세금·보험 ${num(f, "left")}가지를 모아 뒀어요` : "낼 세금·보험이 없어요"),
      ask: "합계 엑셀을 세무사에게 보내 주세요. 신고와 납부는 세무사와 은행에서 해요.",
      go: { label: "세금·보험 보기", url: "/payroll?tab=remits" }, undo: "「확인 풀기」로 다시 적을 수 있어요" },
  ],
};
