import { counts, num, type Flow } from "./types.ts";

export const monthClose: Flow = {
  key: "month_close", title: "월말 마감", hint: "달이 끝나면 한 번, 그달 숫자를 확정해요", group: "돈", need: ["view_accounting"],
  steps: [
    { key: "bank", kind: "auto", title: "통장 정리", button: "통장 정리하러 가기",
      ready: (f) => counts(f, [["in", "확인할 입금"], ["out", "확인할 출금"]], "통장 입출금을 모두 정리했어요"),
      ask: "남은 입금과 출금이 무엇인지 정해 주세요. 다 정리하면 저절로 넘어가요.",
      go: { label: "통장·자금", url: "/bank" }, canSkip: true, undo: "통장·자금에서 고치면 다시 열려요" },
    { key: "missing", kind: "confirm", title: "빠진 기록", button: "맞아요, 다음",
      ready: (f) => counts(f, [["onsite", "기록 없는 방문수리"], ["receipts", "입고 안 한 부품"]], "빠진 기록이 없어 보여요"),
      ask: "그대로 둬도 되는 것만 남았나요?", go: { label: "방문수리 보기", url: "/onsite-repairs?need=1" }, undo: "「확인 풀기」로 다시 볼 수 있어요" },
    { key: "papers", kind: "confirm", title: "계산서·부가세", button: "맞아요, 다음",
      ready: (f) => counts(f, [["no_invoice", "계산서 표시 없는 매입"], ["no_vat", "부가세 빈 지출"]], "계산서와 부가세가 다 적혀 있어요"),
      ask: "원래 계산서가 없는 것만 남았나요?", go: { label: "매입 관리 보기", url: "/purchases" }, undo: "「확인 풀기」로 다시 볼 수 있어요" },
    { key: "close", kind: "action", title: "마감하기", button: "마감하기",
      ready: (f) => {
        const sales = (f.sales ?? {}) as Record<string, unknown>, buy = (f.purchases ?? {}) as Record<string, unknown>;
        return f.sales ? `매출 ${num(sales, "n").toLocaleString("ko-KR")}줄, 매입 ${num(buy, "n").toLocaleString("ko-KR")}건을 확정해요` : "이 달은 마감했어요";
      },
      ask: "마감하면 그달 금액과 날짜를 고칠 수 없어요. 지금 잠가도 되나요?", undo: "세무·마감 「월마감」에서 이유를 적고 다시 열어요" },
    { key: "send", kind: "outside", title: "세무사에게 보내기", button: "보냈어요", dateLabel: "보낸 날",
      ready: () => "세무사 자료 화면에서 엑셀을 받아 보내면 돼요",
      go: { label: "세무사 자료 받기", url: "/accounting?tab=export" }, undo: "「확인 풀기」로 다시 적을 수 있어요" },
  ],
};
