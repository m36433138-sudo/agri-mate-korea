import type { GuidePics } from "@/lib/guidePics";

/** 업무 길잡이 사진: 연습용 전산(꾸민 자료)에서 직접 눌러 보며 찍은 것. 번호는 일감 안에서 이어진다 */
export const GUIDE_PICS_A: GuidePics = {
  sell: [
    { file: "sell-1.webp", title: "판 기계 고르기", marks: [{ n: 1, say: "판 기계를 눌러요" }] },
    { file: "sell-2.webp", title: "누구에게 팔았는지", marks: [{ n: 2, say: "손님 이름을 적어요" }, { n: 3, say: "아래에 나온 손님을 꼭 눌러요" }] },
    { file: "sell-3.webp", title: "얼마에 팔았는지", marks: [{ n: 4, say: "판매가를 적어요. 판매일은 오늘로 되어 있어요" }, { n: 5, say: "맨 위 「판매 완료」를 눌러요" }] },
    { file: "sell-4.webp", title: "판매 뒤 마무리", marks: [{ n: 6, say: "「판매 마무리 이어서 하기」를 눌러 인수증과 농기계 신고까지 끝내요" }] },
  ],
  "sell-trade": [
    { file: "sell-trade-1.webp", title: "새로 나가는 기계 고르기", marks: [{ n: 1, say: "우리가 파는 기계를 눌러요" }] },
    { file: "sell-trade-2.webp", title: "손님과 판매가, 보상 중고 켜기", marks: [{ n: 2, say: "손님을 골라요" }, { n: 3, say: "판매가를 적어요" }, { n: 4, say: "「손님이 쓰던 기계도 받아요?」를 켜요" }] },
    { file: "sell-trade-3.webp", title: "받은 기계와 쳐 준 값", marks: [{ n: 5, say: "받은 기계를 골라요" }, { n: 6, say: "쳐 준 값(보상가)을 적어요" }] },
    { file: "sell-trade-4.webp", title: "마치기", marks: [{ n: 7, say: "맨 위 「판매 완료」를 눌러요" }] },
  ],
  "machine-in": [
    { file: "machine-in-1.webp", title: "무엇을, 어디서 샀는지", marks: [{ n: 1, say: "「기계」를 골라요" }, { n: 2, say: "거래처(산 곳)를 적고, 아래에 나온 이름을 눌러요" }] },
    { file: "machine-in-2.webp", title: "기계 적기", marks: [{ n: 3, say: "모델명을 적어요" }, { n: 4, say: "한 대 산 값을 적어요" }, { n: 5, say: "명판에 있는 제조번호를 적어요" }] },
    { file: "machine-in-3.webp", title: "마치기", marks: [{ n: 6, say: "맨 위 「등록」을 눌러요" }] },
  ],
  "used-in": [
    { file: "used-in-1.webp", title: "어떤 기계를 얼마에", marks: [{ n: 1, say: "모델명을 적어요" }, { n: 2, say: "이앙기인지 트랙터인지 기종을 골라요" }, { n: 3, say: "제조번호를 적어요" }, { n: 4, say: "산 값을 적어요" }] },
    { file: "used-in-2.webp", title: "누구에게 샀는지", marks: [{ n: 5, say: "전 주인을 적어요 (몰라도 돼요)" }, { n: 6, say: "「재고로 등록」을 눌러요" }] },
    { file: "used-in-3.webp", title: "이어서 열리는 매물 창", marks: [{ n: 7, say: "팔 가격을 적어요. 사진은 아래쪽 「사진」에서 넣어요" }, { n: 8, say: "가격을 적었으면 「저장」을 눌러요" }] },
  ],
  "sale-cancel": [
    { file: "sale-cancel-1.webp", title: "돌려받은 기계 찾기", marks: [{ n: 1, say: "돌려받은 기계를 눌러요" }] },
    { file: "sale-cancel-2.webp", title: "기계 화면", marks: [{ n: 2, say: "「판매 취소」를 눌러요" }] },
    { file: "sale-cancel-3.webp", title: "왜 취소하는지", marks: [{ n: 3, say: "「손님이 기계를 돌려줬어요」를 골라요" }] },
    { file: "sale-cancel-4.webp", title: "이유와 돌려줄 돈", marks: [{ n: 4, say: "돌려준 이유를 골라요" }, { n: 5, say: "돌려줄 돈이 맞는지 봐요. 받은 돈이 없으면 0원이에요" }] },
    { file: "sale-cancel-5.webp", title: "마치기", marks: [{ n: 6, say: "맨 위 「판매 취소」를 눌러요" }] },
  ],
  "customer-machine": [
    { file: "customer-machine-1.webp", title: "손님 화면", marks: [{ n: 1, say: "손님 화면에서 「기계 추가」를 눌러요" }] },
    { file: "customer-machine-2.webp", title: "모델명과 제조사", marks: [{ n: 2, say: "모델명을 적어요" }, { n: 3, say: "제조사를 골라요. 얀마가 아니면 구분은 저절로 「타사기계」가 돼요" }] },
    { file: "customer-machine-3.webp", title: "마치기", marks: [{ n: 4, say: "제조번호를 모르면 비워 둬요 (얀마만 꼭 적어요)" }, { n: 5, say: "「등록」을 눌러요" }] },
  ],
  "repair-in": [
    { file: "repair-in-1.webp", title: "누구 기계인지", marks: [{ n: 1, say: "손님 이름을 적어요" }, { n: 2, say: "아래에 나온 손님을 누르면 전화번호와 주소가 저절로 들어가요" }] },
    { file: "repair-in-2.webp", title: "어떤 기계인지", marks: [{ n: 3, say: "기계 종류를 골라요" }, { n: 4, say: "모델명을 적어요" }] },
    { file: "repair-in-3.webp", title: "맡길 사람과 증상", marks: [{ n: 5, say: "담당 기사를 골라요" }, { n: 6, say: "어디가 아픈지 적어요" }] },
    { file: "repair-in-4.webp", title: "마치기", marks: [{ n: 7, say: "맨 아래 「추가」를 눌러요" }] },
  ],
  "promise-day": [
    { file: "promise-day-1.webp", title: "작업현황판", marks: [{ n: 1, say: "그 손님 카드의 색 줄을 눌러요" }] },
    { file: "promise-day-2.webp", title: "작업 챙기기 창", marks: [{ n: 2, say: "손님과 약속한 날을 눌러요. 바로 저장돼요" }, { n: 3, say: "맡을 기사를 골라요" }] },
    { file: "promise-day-3.webp", title: "카드에 보여요", marks: [{ n: 4, say: "약속한 날이 카드에 보여요. 바꿀 때도 여기를 눌러요" }] },
  ],
  "day-plan": [
    { file: "day-plan-1.webp", title: "하루 일감", marks: [{ n: 1, say: "작업현황판에서 「하루 일감」을 눌러요" }] },
    { file: "day-plan-2.webp", title: "아직 안 정한 일", marks: [{ n: 2, say: "맨 아래 「아직 언제 할지 안 정한 일」에서 「오늘」을 눌러요" }] },
    { file: "day-plan-3.webp", title: "이어서 열리는 창", marks: [{ n: 3, say: "맡을 기사를 골라요. 그 기사에게 알림이 가요" }] },
  ],
  "ask-price": [
    { file: "ask-price-1.webp", title: "작업현황판", marks: [{ n: 1, say: "그 손님 카드의 색 줄을 눌러요" }] },
    { file: "ask-price-2.webp", title: "고장과 예상 금액", marks: [{ n: 2, say: "살펴본 고장을 적어요" }, { n: 3, say: "예상 금액을 적어요 (장부에는 안 들어가요)" }, { n: 4, say: "맨 위 「저장」을 눌러요" }] },
    { file: "ask-price-3.webp", title: "손님께 알리기", marks: [{ n: 5, say: "「예상 금액」을 골라요" }, { n: 6, say: "휴대폰이면 「문자 앱 열기」, 카톡으로 보내려면 「글 복사」를 눌러요" }] },
    { file: "ask-price-4.webp", title: "손님 답", marks: [{ n: 7, say: "답을 들으면 「고쳐 달래요」나 「안 고친대요」를 눌러요" }] },
  ],
  "parts-wait": [
    { file: "parts-wait-1.webp", title: "작업현황판", marks: [{ n: 1, say: "그 작업의 「조달」을 눌러요" }] },
    { file: "parts-wait-2.webp", title: "필요한 부품 적기", marks: [{ n: 2, say: "부품번호나 이름을 적고 나온 것을 눌러요" }, { n: 3, say: "필요한 개수를 적어요" }, { n: 4, say: "「추가」를 눌러요. 고른 사람에게 알림이 가요" }] },
  ],
  "repair-done": [
    { file: "repair-done-1.webp", title: "작업현황판", marks: [{ n: 1, say: "그 작업의 「수리내역」을 눌러요" }] },
    { file: "repair-done-2.webp", title: "한 일과 쓴 부품", marks: [{ n: 2, say: "한 일을 적어요" }, { n: 3, say: "쓴 부품을 찾아 눌러요" }, { n: 4, say: "「추가」를 눌러요. 부품마다 되풀이해요" }] },
    { file: "repair-done-3.webp", title: "공임을 적고 넘기기", marks: [{ n: 5, say: "공임을 적고 「임시 저장」을 눌러요" }, { n: 6, say: "「수리이력으로 전환」을 눌러요" }] },
    { file: "repair-done-4.webp", title: "돈을 받았는지", marks: [{ n: 7, say: "안 받았으면 「외상」 그대로, 받았으면 「완납」을 골라요" }] },
    { file: "repair-done-5.webp", title: "마치기", marks: [{ n: 8, say: "맨 위 「저장」을 눌러요" }] },
  ],
  "visit-in": [
    { file: "visit-in-1.webp", title: "누구 집인지", marks: [{ n: 1, say: "손님 이름을 적어요" }, { n: 2, say: "나온 손님을 누르면 전화번호와 주소가 들어가요" }] },
    { file: "visit-in-2.webp", title: "어디가 아픈지", marks: [{ n: 3, say: "어떻게 아픈지 적어요" }] },
    { file: "visit-in-3.webp", title: "언제, 누가", marks: [{ n: 4, say: "가기로 한 날을 골라요" }, { n: 5, say: "갈 사람을 골라요" }] },
    { file: "visit-in-4.webp", title: "마치기", marks: [{ n: 6, say: "맨 위 「추가」를 눌러요" }] },
  ],
  "visit-done": [
    { file: "visit-done-1.webp", title: "방문수리", marks: [{ n: 1, say: "다녀온 카드의 「완료」를 눌러요" }] },
    { file: "visit-done-2.webp", title: "수리 기록 남기기", marks: [{ n: 2, say: "「수리 이력 새로 넣기」를 눌러요. 돈 받을 일이 아니면 아래에서 이유를 고르고 「기록 없이 정리」를 눌러요" }] },
    { file: "visit-done-3.webp", title: "한 일과 공임", marks: [{ n: 3, say: "한 일을 적어요. 쓴 부품은 아래 「사용 부품」에서 골라요" }, { n: 4, say: "공임을 적어요" }] },
    { file: "visit-done-4.webp", title: "마치기", marks: [{ n: 5, say: "맨 위 「저장」을 눌러요" }] },
  ],
  "stock-repair": [
    { file: "stock-repair-1.webp", title: "중고기계", marks: [{ n: 1, say: "고친 중고 기계를 눌러요" }] },
    { file: "stock-repair-2.webp", title: "매물 창의 「정비 · 원가」", marks: [{ n: 2, say: "「부품·공임 넣기」를 눌러요" }] },
    { file: "stock-repair-3.webp", title: "한 일과 공임", marks: [{ n: 3, say: "한 일을 적어요. 쓴 부품은 아래 「사용 부품」에서 골라요" }, { n: 4, say: "공임을 적고, 맨 위 「저장」을 눌러요" }] },
    { file: "stock-repair-4.webp", title: "작업현황판에도 올린 기계면", marks: [{ n: 5, say: "「수리완료」를 누르고, 나온 창에서 한 번 더 눌러요" }] },
    { file: "stock-repair-5.webp", title: "기록 확인", marks: [{ n: 6, say: "기록을 보고 「맞아요, 확인했어요」를 눌러요" }] },
  ],
  "first-service": [
    { file: "first-service-1.webp", title: "50시간 A/S", marks: [{ n: 1, say: "점검한 손님이나 기계를 찾아요" }, { n: 2, say: "「받음 기록」을 눌러요" }] },
    { file: "first-service-2.webp", title: "받음 기록", marks: [{ n: 3, say: "사용시간을 적어요" }, { n: 4, say: "점검한 사람을 골라요" }, { n: 5, say: "얀마 YCMS에 등록했으면 눌러 표시해요" }, { n: 6, say: "「저장」을 눌러요" }] },
  ],
  undo: [
    { file: "undo-1.webp", title: "거래 원장", marks: [{ n: 1, say: "잘못 넣은 거래 줄을 눌러요" }] },
    { file: "undo-2.webp", title: "줄을 누르면 열리는 창", marks: [{ n: 2, say: "「지우기」를 눌러요" }] },
    { file: "undo-3.webp", title: "지우기 전에 확인", marks: [{ n: 3, say: "잔액이 어떻게 바뀌는지 보고 「지우기」를 눌러요" }] },
  ],
  "sale-mistake": [
    { file: "sale-mistake-1.webp", title: "방금 판매했으면", marks: [{ n: 1, say: "결과 창 맨 아래 「잘못 눌렀어요 · 판매 취소」를 눌러요" }] },
    { file: "sale-mistake-2.webp", title: "왜 취소하는지", marks: [{ n: 2, say: "「판매 처리를 잘못 눌렀어요」를 골라요" }] },
    { file: "sale-mistake-3.webp", title: "되돌아가는 것 보기", marks: [{ n: 3, say: "무엇이 되돌아가는지 보고 「판매 기록 지우기」를 눌러요" }] },
  ],
};
