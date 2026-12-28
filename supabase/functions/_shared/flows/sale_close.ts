import { num, type Flow } from "./types.ts";

const md = (d: unknown) => { const [, m, dd] = String(d ?? "").split("-"); return m && dd ? `${Number(m)}월 ${Number(dd)}일` : ""; };

/** 기계 판매 마무리: 판매를 저장한 뒤 손님께 넘기고 신고할 것까지. 법에서 확인된 것과 확인 전인 것을 말로 나눈다 */
export const saleClose: Flow = {
  key: "sale_close", title: "기계 판매 마무리", hint: "기계를 팔고 나서 넘겨주기, 신고, 면세유 카드까지", group: "현장", need: ["add_machines", "edit_machines"], guide: "sell",
  steps: [
    { key: "flaws", kind: "action", title: "알릴 고장·흠집", button: "손님께 알린 것 적기",
      ready: (f) => (num(f, "returns") > 0 ? "전에 팔렸다가 돌아온 적이 있는 기계예요. 돌아온 이유를 꼭 알려야 해요" : num(f, "repairs") > 0 ? `우리 재고일 때 고친 기록 ${num(f, "repairs")}건을 찾아 뒀어요` : "우리 재고일 때 고친 기록은 없어요"),
      ask: "넘기기 전에 생긴 고장·흠집과 고친 내용을 손님께 알렸나요?", undo: "단계 안의 「다시 적기」나 기계 화면 「판매 마무리」에서 고쳐요" },
    { key: "handover", kind: "action", title: "넘겨주기·인수증", button: "인수증 뽑고 적기",
      ready: (f) => (f.on ? `${md(f.on)}에 넘겨줬어요` : "모델·제조번호·같이 넘길 것을 인수증에 채워 뒀어요"),
      ask: "종이에 서명을 받고, 누가 언제 받았는지 적어 주세요.", undo: "기계 화면 「판매 마무리」에서 다시 적어요" },
    { key: "safety", kind: "outside", title: "사용·안전 설명", button: "설명했어요", dateLabel: "설명한 날", canSkip: true,
      ready: () => "시동과 정지, 비상 정지, 덮개와 돌아가는 곳, 도로 주행, 정비 주기를 알려 주세요",
      ask: "팔 때 꼭 해야 하는 교육이 법에 정해져 있는지는 아직 확인 전이에요. 다치지 않게 해 두는 일이에요.", undo: "「확인 풀기」로 다시 적을 수 있어요" },
    { key: "filing", kind: "action", title: "농기계 신고", button: "신고할 값 보고 적기",
      ready: (f) => (num(f, "left") > 0 ? `신고할 것 ${num(f, "left")}건${f.due ? `, ${md(f.due)}까지예요` : ""}` : num(f, "n") > 0 ? "신고한 것을 다 적었어요" : "신고할 것이 없는 판매예요"),
      ask: "신고는 농업기계 신고 누리집에서 직접 하고, 여기에는 한 날과 접수번호만 적어요.", undo: "기계관리 「농기계 신고」에서 「할 일로 되돌리기」를 눌러요" },
    { key: "fuel", kind: "action", title: "면세유 카드", button: "면세유 카드 정리하기",
      ready: (f) => (num(f, "left") > 0 ? `전 주인의 면세유 카드에서 아직 안 뺀 기계가 ${num(f, "left")}대 있어요` : num(f, "n") > 0 ? "면세유 카드 정리가 끝났어요" : "정리할 면세유 카드가 없어요"),
      ask: "전 주인이 지역농협에서 이 기계를 뺐는지 물어봐 주세요. 언제까지인지는 농협에 확인해 주세요.", undo: "중고 매물 창이나 이 단계에서 「정리 전」으로 바꿔요" },
  ],
};
