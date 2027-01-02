/**
 * 업무 길잡이: 「무엇을 하시겠어요?」에서 고르는 일감 목록, 기계 한 대가 지나가는 길, 어려운 말 풀이.
 * 화면(src/lib/workGuide.ts가 다시 내보냄)과 물어보기(chat)가 같은 내용을 쓴다. 순수 파일: import 없음.
 * 버튼·화면 이름은 앱에 보이는 글자 그대로 쓰고, 말은 처음 쓰는 사람이 알아듣게 짧게 쓴다.
 */

export type GuideGroup = "machine" | "repair" | "part" | "money" | "fix" | "me";
export const GUIDE_GROUPS: { id: GuideGroup; label: string }[] = [
  { id: "machine", label: "기계" },
  { id: "repair", label: "수리" },
  { id: "part", label: "부품" },
  { id: "money", label: "돈 · 장부" },
  { id: "fix", label: "잘못 넣었을 때" },
  { id: "me", label: "내 일" },
];

/** need: 이 중 하나라도 있으면 할 수 있다 (관리자는 늘 된다, 비면 모든 직원) */
export type GuideStart = { label: string; to: string; need?: string[] };
export type WorkGuide = {
  id: string;
  group: GuideGroup;
  /** 하려는 일을 직원이 하는 말 그대로 */
  title: string;
  hint: string;
  /** 검색에서 같이 찾을 말 */
  say: string;
  need: string[];
  /** 바로 여는 화면 (앞에서부터 권한이 있는 첫 번째가 큰 버튼) */
  starts?: GuideStart[];
  /** 손님을 먼저 고르고 그 손님 화면의 이 자리로 간다 */
  pick?: "ledger" | "machines";
  steps: string[];
  /** 저장하면 전산이 저절로 하는 일 */
  auto: string[];
  careful?: string;
  /** 잘못 넣었을 때 */
  undo?: string;
  /** 이어서 할 일 */
  next?: string[];
  /** 이 일을 하는 창·화면 이름 (물어보기를 열면 이 순서를 먼저 보여 준다) */
  screens?: string[];
};

const SELL = ["add_machines", "edit_machines"];

export const WORK_GUIDES: WorkGuide[] = [
  // ───────── 기계 ─────────
  {
    id: "sell", group: "machine", title: "기계를 팔았어요", hint: "손님과 금액만 고르면 나머지는 전산이 해요",
    say: "기계 판매 매출 기계매출 출고 나가면 나갔어요 판매처리 팔림 신규판매 트랙터 콤바인 이앙기 계약",
    need: SELL, starts: [{ label: "판 기계 고르기", to: "/machines?sell=1", need: SELL }],
    steps: ["판 기계를 목록에서 눌러요 (모델명이나 제조번호로 찾아요)", "누구에게 팔았는지 손님을 골라요. 처음 온 분이면 「새 고객 등록」을 눌러 이름만 적어도 돼요", "판매가와 판매일을 적어요", "맨 위 「판매 완료」를 눌러요", "「판매 마무리 이어서 하기」를 눌러 인수증과 농기계 신고까지 끝내요"],
    auto: ["기계가 재고에서 빠져요", "그 손님의 보유 기계로 등록돼요", "손님 거래 원장에 판매가가 적히고 받을 돈(미수금)이 늘어요", "새 얀마 트랙터·콤바인은 「50시간 A/S」 대상에 올라가요", "중고 매물이었으면 판매완료로 바뀌어요"],
    careful: "손님에게 돈을 받았으면 「손님이 돈을 냈어요」로 따로 한 번 넣어요. 판매만 넣으면 받을 돈으로 남아 있어요.",
    undo: "잘못 넣었으면 그 기계 상세 「소유 · 판매 이력」 줄의 ⋯ → 「잘못 넣은 기록 지우기」. 손님만 틀렸으면 「다른 손님으로 옮기기」.",
    next: ["money-in", "ledger"], screens: ["판매 처리", "기계 판매"],
  },
  {
    id: "sell-trade", group: "machine", title: "팔면서 손님 헌 기계를 받았어요", hint: "판매와 보상 중고를 한 창에서 같이 넣어요",
    say: "보상 중고 대물 맞교환 헌기계 보상판매 인수 받아왔어요",
    need: SELL, starts: [{ label: "판 기계 고르기", to: "/machines?sell=1", need: SELL }],
    steps: ["우리가 파는 기계(새로 나가는 기계)를 골라요", "손님과 판매가를 적어요", "3번 「손님이 쓰던 기계도 받아요?」에서 받은 기계를 골라요. 먼저 「중고 인수」로 받아 둔 중고는 저절로 떠 있어요", "쳐 준 값(보상가)을 적어요", "맨 위 「판매 완료」를 눌러요"],
    auto: ["판 기계는 손님 기계가 되고, 받은 기계는 중고 재고로 들어와요", "손님이 낼 돈은 판매가에서 보상가를 뺀 만큼만 남아요", "받은 기계의 중고 매물이 「판매 준비」로 생기고 전 주인이 적혀요"],
    careful: "순서는 상관없어요. 헌 기계를 먼저 받았으면 그 기계 화면의 「중고 인수」를 누르고, 새 기계는 나중에 팔아도 돼요. 이미 따로 저장했으면 「소유 · 판매 이력」 줄의 ⋯ → 「판 기계에 잇기 (보상 중고)」로 이어요.",
    undo: "판 기계 상세 「소유 · 판매 이력」 줄의 ⋯ → 「잘못 넣은 기록 지우기」를 누르면 받은 기계까지 같이 되돌아가요.",
    next: ["money-in"], screens: [],
  },
  {
    id: "machine-in", group: "machine", title: "새 기계가 들어왔어요", hint: "명세서가 있으면 매입으로, 없으면 기계만 등록해요",
    say: "입고 신차 새기계 기계 등록 제조번호 명판 매입 들어옴 얀마 입고",
    need: ["manage_purchases", "add_machines"],
    starts: [{ label: "매입으로 넣기 (산 값까지)", to: "/purchases?new=1", need: ["manage_purchases"] }, { label: "기계만 등록하기", to: "/machines?new=1", need: ["add_machines"] }],
    steps: ["산 값을 같이 적을 수 있으면 「매입으로 넣기」, 기계만 먼저 올리려면 「기계만 등록하기」를 눌러요", "매입이면 종류에서 「기계」를 골라요", "산 곳(거래처)은 이름을 적고 아래에 나온 것을 눌러요", "모델명과 제조번호(명판에 있는 번호), 산 값을 적어요", "맨 위 「등록」을 눌러요"],
    auto: ["기계관리에 재고 한 대로 올라가요", "매입으로 넣으면 지출이 적히고, 외상이면 거래처에 줄 돈도 늘어요"],
    careful: "둘 중 하나만 해요. 둘 다 하면 같은 기계가 두 대로 올라가요.",
    undo: "매입으로 넣었으면 매입 관리에서 그 매입을 지워요(기계도 같이 빠져요). 기계만 등록했으면 기계관리에서 지워요. 지운 것은 「휴지통」에서 되살려요.",
    next: ["sell"], screens: ["기계 등록"],
  },
  {
    id: "used-in", group: "machine", title: "중고 기계를 사 왔어요", hint: "재고로 올리고 팔 준비를 해요",
    say: "중고 입고 매입 사왔어요 인수 중고기계 전주인 매물 마켓",
    need: SELL, starts: [{ label: "중고 입고 시작", to: "/used-machines?new=1", need: SELL }],
    steps: ["모델명과 기종, 제조번호, 산 값, 전 주인을 적어요 (전 주인은 몰라도 돼요)", "「재고로 등록」을 누르면 매물 창이 열려요", "사진과 팔 가격을 넣고 저장해요"],
    auto: ["중고 재고 한 대로 올라가요", "중고 매물이 「판매 준비」로 저절로 생겨요"],
    careful: "손님 이름으로 이미 등록된 기계를 받은 거면 그 기계 상세의 「중고 인수」를 눌러요. 그래야 예전 수리 기록이 그대로 이어져요. 새 기계를 팔면서 받는 거면 그 창에서 「지금 같이 팔아요」를 골라요.",
    next: ["stock-repair", "sell"], screens: ["중고 입고", "중고 매물"],
  },
  {
    id: "sale-cancel", group: "machine", title: "판 기계를 손님이 돌려줬어요", hint: "판매를 없던 일로 하고 재고로 되돌려요",
    say: "반납 판매취소 환불 반품 돌려받음 계약취소",
    need: ["edit_machines"], starts: [{ label: "판 기계 찾기", to: "/machines?status=판매완료", need: ["edit_machines"] }],
    steps: ["돌려받은 기계를 찾아 눌러요", "「판매 취소」를 누르고 「손님이 기계를 돌려줬어요」를 골라요", "돌려받은 날과 이유를 적고, 환불할 돈을 확인해요", "맨 위 「판매 취소」를 눌러요"],
    auto: ["기계가 다시 재고로 돌아와요", "손님 거래 원장에서 판매가가 빠져요", "보상으로 받았던 기계를 돌려줄지도 같이 물어봐요"],
    careful: "정말 돌려받은 게 아니라 잘못 누른 판매라면 같은 창에서 「판매 처리를 잘못 눌렀어요」를 골라요.",
    next: ["sale-mistake"], screens: ["판매 취소(반납)"],
  },
  {
    id: "customer-machine", group: "machine", title: "손님이 쓰는 기계를 등록해요", hint: "다른 데서 산 기계도 수리하려면 등록해 둬요",
    say: "타사기계 구보다 대동 손님기계 기계 추가 보유기계 기계 없음",
    need: ["add_machines"], pick: "machines",
    steps: ["손님을 골라요", "「기계 추가」를 눌러요", "모델명과 제조사를 적어요. 제조번호를 모르면 얀마 말고는 비워도 돼요", "「등록」을 눌러요"],
    auto: ["그 손님의 보유 기계로 보여요", "수리 등록할 때 이 기계를 고를 수 있어요", "판매 실적에는 안 들어가요"],
    next: ["repair-in", "repair-done"], screens: ["기계 추가"],
  },

  // ───────── 수리 ─────────
  {
    id: "repair-in", group: "repair", title: "수리할 기계가 들어왔어요", hint: "작업현황판에 올려 두면 모두가 봐요",
    say: "수리 접수 입고 작업 추가 작업현황판 맡기고 갔어요 현황판",
    need: ["manage_operations"], starts: [{ label: "작업 추가", to: "/dashboard/operations?new=1", need: ["manage_operations"] }],
    steps: ["손님 이름을 적고 아래에 나온 손님을 눌러요. 전화번호와 주소가 저절로 들어가요", "기계 종류와 모델, 어디가 아픈지 적어요", "담당 기사를 고르고 맨 아래 「추가」를 눌러요"],
    auto: ["장흥·강진 작업현황판에 보여요", "담당 기사에게 알림이 가고 「내 업무」에도 떠요"],
    careful: "여기까지는 돈이나 재고가 안 바뀌어요. 다 고치고 「수리를 끝냈어요」를 해야 장부에 적혀요.",
    next: ["parts-wait", "repair-done"], screens: ["새 작업 추가", "작업 수정"],
  },
  {
    id: "promise-day", group: "repair", title: "손님께 언제까지 된다고 했어요", hint: "약속한 날을 적으면 잊지 않게 알려 줘요",
    say: "약속 날짜 언제 찾아가 완성일 납기 급해요", need: ["view_operations"], starts: [{ label: "작업현황판 열기", to: "/dashboard/operations", need: ["view_operations"] }],
    steps: ["그 손님 카드의 색 줄을 눌러요", "약속한 날을 골라요", "맡을 기사를 골라요"],
    auto: ["맡은 기사의 「내 업무」와 홈 「이번 주에 할 일」에 나와요"],
    careful: "부품이 약속한 날보다 늦게 오면 카드에 알려 줘요. 그때는 손님께 미리 말씀드리세요.",
    next: ["day-plan", "ask-price"], screens: ["작업 챙기기"],
  },
  {
    id: "day-plan", group: "repair", title: "오늘 할 일을 나눠요", hint: "기사마다 오늘 할 수리와 방문수리를 봐요",
    say: "하루 일감 배정 누가 오늘 일정 나누기 기사 맡기기", need: ["view_operations"], starts: [{ label: "하루 일감 열기", to: "/dashboard/operations?view=day", need: ["view_operations"] }],
    steps: ["날짜를 골라요", "아래 「아직 언제 할지 안 정한 일」에서 「오늘」을 눌러요", "맡을 기사를 골라요"],
    auto: ["새로 맡은 기사에게 알림이 가요"], next: ["promise-day"],
  },
  {
    id: "ask-price", group: "repair", title: "고장을 봤어요, 손님께 금액을 여쭤 봐요", hint: "손님이 뭐라고 하셨는지 남겨 둬요",
    say: "견적 예상 금액 진단 고칠까요 허락 동의 문자", need: ["view_operations"], starts: [{ label: "작업현황판 열기", to: "/dashboard/operations", need: ["view_operations"] }],
    steps: ["그 손님 카드의 색 줄을 눌러요", "「어디가 고장이에요?」에 고장과 예상 금액을 적고 저장해요", "「손님께 알리기」에서 「예상 금액」 글을 문자 앱으로 열거나 복사해 보내요", "답을 들으면 「고쳐 달래요」나 「안 고친대요」를 눌러요"],
    auto: ["카드에 손님 답이 보여요"], careful: "예상 금액은 장부에 안 들어가요. 금액을 바꾸면 답을 다시 받아야 해요. 문자는 저절로 나가지 않아요.",
    undo: "「다시 적기」를 누르면 답을 지워요", next: ["repair-done"],
  },
  {
    id: "parts-wait", group: "repair", title: "고치는데 부품이 없어요", hint: "조달 메모를 남기면 사무실에 알림이 가요",
    say: "조달 필요사항 부품 주문 발주 부품요청 부품 시켜주세요",
    need: ["view_operations"], starts: [{ label: "작업현황판 열기", to: "/dashboard/operations", need: ["view_operations"] }],
    steps: ["작업현황판에서 그 작업의 「조달」을 눌러요", "부품번호나 이름, 필요한 개수를 적어요", "「추가」를 눌러요"],
    auto: ["고른 사람(보통 사무팀)에게 알림이 가요", "장흥·강진 창고에 몇 개 있고 어디 있는지 보여 줘요"],
    next: ["part-find"], screens: ["조달"],
  },
  {
    id: "repair-done", group: "repair", title: "수리를 끝냈어요", hint: "수리 이력으로 남겨야 돈과 재고가 맞아요",
    say: "수리 등록 수리이력 수리비 공임 완료 고쳤어요 수리 올리기 전환 정비",
    need: ["manage_repairs"],
    starts: [{ label: "작업현황판에 올린 작업", to: "/dashboard/operations", need: ["view_operations"] }, { label: "바로 수리 적기", to: "/repairs?new=1", need: ["manage_repairs"] }],
    steps: ["작업현황판에 있는 작업이면 그 카드의 「수리내역」을 눌러 한 일과 부품을 적고 「수리이력으로 전환」을 눌러요. 없으면 「바로 수리 적기」를 눌러요", "손님과 기계를 골라요 (목록에서 꼭 눌러야 골라져요)", "한 일, 쓴 부품, 공임을 적어요", "돈을 받았는지 골라요. 안 받았으면 「외상」 그대로 두면 돼요", "저장을 눌러요"],
    auto: ["쓴 부품이 고른 창고 재고에서 빠져요", "손님 거래 원장에 수리비가 적혀요", "그 기계의 수리 기록으로 남아요", "받은 돈을 적었으면 받을 돈에서 바로 빠져요"],
    careful: "같은 수리를 「거래 입력」으로 또 적지 않아요. 두 번 잡혀요. 인터넷이 끊겼다고 나오면 창을 닫지 말고 저장을 다시 눌러요. 두 번 들어가지 않아요.",
    undo: "수리이력에서 그 줄의 ⋯ → 수정이나 삭제. 지우면 부품 재고와 장부가 같이 되돌아가요.",
    next: ["money-in"], screens: ["수리 이력 추가", "수리 이력 수정"],
  },
  {
    id: "visit-in", group: "repair", title: "방문 수리 전화를 받았어요", hint: "주소를 넣으면 지도에 표시돼요",
    say: "출장 접수 방문수리 추가 현장 전화 와주세요",
    need: ["manage_onsite"], starts: [{ label: "방문수리 추가", to: "/onsite-repairs?new=1", need: ["manage_onsite"] }],
    steps: ["손님을 고르고 전화번호와 주소를 확인해요", "어떤 기계가 어떻게 아픈지 적어요", "갈 날짜와 사람을 고르고 맨 위 「추가」를 눌러요"],
    auto: ["방문수리 목록과 지도에 보여요", "담당 기사에게 알림이 가고 「내 업무」에 떠요"],
    next: ["visit-done"], screens: ["방문수리 추가", "방문수리 수정"],
  },
  {
    id: "visit-done", group: "repair", title: "방문 수리를 다녀왔어요", hint: "「완료」를 누르고 수리 이력까지 남겨요",
    say: "출장 완료 다녀옴 방문완료 수리기록 없음 현장수리 끝",
    need: ["view_onsite"], starts: [{ label: "방문수리 열기", to: "/onsite-repairs", need: ["view_onsite"] }],
    steps: ["다녀온 방문 카드의 「완료」를 눌러요", "이어서 뜨는 창에서 「수리 이력 새로 넣기」를 눌러요", "쓴 부품과 공임을 적고 저장해요", "돈 받을 일이 아니면 이유만 골라 「기록 없이 정리」해요"],
    auto: ["쓴 부품이 재고에서 빠져요", "손님 거래 원장에 수리비가 적혀요", "방문 카드에 「수리 이력에 올림」이 붙어요"],
    careful: "「완료」만 누르고 닫으면 수리비가 장부에 안 적혀요. 카드에 「수리 기록 없음」이 보이면 아직 덜 끝난 거예요.",
    next: ["money-in"], screens: ["수리 기록 남기기"],
  },
  {
    id: "stock-repair", group: "repair", title: "팔려고 중고 기계를 고쳤어요", hint: "손님 청구 없이 기계 원가에 들어가요",
    say: "재고 수리 상품화 중고 수리 어디 원가 정비 부품대금 공임 자동 작업현황판 수리 기록 확인 안 보여요",
    need: SELL, starts: [{ label: "중고기계 열기", to: "/used-machines", need: SELL }],
    steps: ["고친 중고 기계를 눌러요", "「정비 · 원가」에서 「부품·공임 넣기」를 눌러요", "쓴 부품과 공임을 적고 저장해요", "작업현황판에 올린 기계면 「수리완료」를 누르고(한 번 더 물어봐요), 열리는 창에서 기록을 보고 「맞아요, 확인했어요」를 눌러요"],
    auto: ["부품이 재고에서 빠져요", "작업현황판·수리이력·중고기계 어디서 적어도 같은 기록이 보여요", "그 기계의 원가에 더해져서 얼마에 팔아야 남는지 보여 줘요", "손님 장부에는 아무것도 안 적혀요"],
    careful: "수리하려고 판매 처리를 했다가 다시 인수하지 않아도 돼요. 매물 창의 「작업현황판에 올리기」를 눌러요. 같은 수리는 한 곳에서 한 번만 적어요.",
    next: ["sell"], screens: [],
  },
  {
    id: "first-service", group: "repair", title: "50시간 점검을 해 줬어요", hint: "첫 점검을 적고 얀마 YCMS에도 올려요",
    say: "50시간 첫점검 엔진오일 필터 ycms 무상점검",
    need: ["manage_first_service"], starts: [{ label: "50시간 A/S 열기", to: "/first-service", need: ["view_first_service"] }],
    steps: ["점검한 기계를 찾아 「받음 기록」을 눌러요", "날짜와 사용시간, 한 사람을 적어요", "얀마 YCMS에 등록했으면 표시하고 「저장」을 눌러요"],
    auto: ["안 받은 명단에서 빠져요", "YCMS에 안 올린 기계는 따로 모아 보여 줘요 (올려야 얀마가 필터·오일 값을 줘요)"],
    screens: [],
  },

  // ───────── 부품 ─────────
  {
    id: "part-find", group: "part", title: "부품을 찾아요", hint: "도면에서 번호를 찾고 창고 위치를 봐요",
    say: "부품번호 도면 위치 로케이션 재고 어디 있어요 단가 가격 품번 조회 예취부 일자 T자",
    need: ["view_diagrams", "view_parts"],
    starts: [{ label: "부품 도면에서 찾기", to: "/diagrams", need: ["view_diagrams"] }, { label: "번호·위치로 찾기", to: "/parts", need: ["view_parts"] }, { label: "이앙기 3D에서 찾기 (8조 YR8D·YR08)", to: "/diagrams/yr8d3d", need: ["view_diagrams"] }, { label: "이앙기 3D에서 찾기 (6조 YR6D·YR06)", to: "/diagrams/yr6d3d", need: ["view_diagrams"] }, { label: "이앙기 3D에서 찾기 (VP60 계열·YR60D)", to: "/diagrams/vp60-3d", need: ["view_diagrams"] }, { label: "이앙기 3D에서 찾기 (VP80DX)", to: "/diagrams/vp80-3d", need: ["view_diagrams"] }, { label: "콤바인 3D에서 찾기 (YH 6·5·4조)", to: "/diagrams/yh6115-3d", need: ["view_diagrams"] }, { label: "콤바인 3D에서 찾기 (YH1150)", to: "/diagrams/yh1150-3d", need: ["view_diagrams"] }, { label: "콤바인 3D에서 찾기 (YH700M)", to: "/diagrams/yh700m-3d", need: ["view_diagrams"] }, { label: "트랙터 3D에서 찾기 (YT490·5101·5113·488)", to: "/diagrams/yt490-3d", need: ["view_diagrams"] }, { label: "트랙터 3D에서 찾기 (YM359A)", to: "/diagrams/ym359-3d", need: ["view_diagrams"] }, { label: "트랙터 3D에서 찾기 (존디어)", to: "/diagrams/jd6m-3d", need: ["view_diagrams"] }, { label: "반전집초기 3D에서 찾기 (SRF6000)", to: "/diagrams/srf6000-3d", need: ["view_diagrams"] }, { label: "윙해로우 3D에서 찾기 (WLZ6100NX)", to: "/diagrams/wlz6100-3d", need: ["view_diagrams"] }],
    steps: ["번호를 모르면 「부품 도면」에서 기종을 고르고 그림에서 부품을 눌러요. 이앙기(YR8D·YR6D, 뒤에 A·AG가 붙은 모델, 신모델 YR08·YR06, VP60 계열, YR60D, VP80DX)와 콤바인(YH6115·YH6140·YH5101·YH570·YH470·AW6114·AW7114·AW573·AW465·AW473·YH1150·YH700M), 트랙터(YT490·YT5101·YT5113·YT488·YM359A), 삼원 반전집초기(SRF6000), 니프로 윙해로우(WLZ6100NX)는 3D에서 부위를 눌러 그 도면으로 갈 수 있어요. 존디어는 기종을 고르면 엔진 · 미션 · 뒤차축처럼 부위 그림이 나와서 묶음 → 부품 그림으로 골라 들어가요. 모델은 3D 위쪽에서 골라요. 부품이 뭉쳐 있어 누르기 어려우면 3D 아래 「분해한 모습」을 눌러요", "번호를 알면 「부품관리」 검색칸에 적어요. 「Q1-4」처럼 위치를 적으면 그 칸 부품이 나와요", "장흥·강진에 몇 개 있고 어느 칸인지 확인해요"],
    auto: ["보기만 하는 거라 재고는 안 바뀌어요"],
    next: ["part-sell"], screens: [],
  },
  {
    id: "wiring", group: "part", title: "배선 · 회로를 찾아요", hint: "선 색, 퓨즈·릴레이, 유압밸브, 점검값을 봐요",
    say: "배선도 회로도 전기 배선 선 색 색깔 퓨즈 릴레이 센서 커넥터 솔레노이드 유압 밸브 코일 저항값 점검값 정비 자료 기술매뉴얼 조임 토크",
    need: ["view_diagrams"],
    starts: [{ label: "콤바인 배선 찾기", to: "/diagrams?notes=yh6115", need: ["view_diagrams"] }, { label: "트랙터 배선 찾기 (YT490·5101·5113)", to: "/diagrams?notes=yt490a", need: ["view_diagrams"] }, { label: "에러코드로 찾기", to: "/error-codes", need: ["view_error_codes"] }],
    steps: ["「부품 도면」의 「배선·정비」에서 기종을 골라요", "선 색(「빨강/흰」처럼 바탕색부터), 선 번호(「F45」), 부품 이름을 적거나 부위 그림을 골라요", "자료를 누르면 책의 회로도와 선 색이 같이 나와요. 선을 누르면 회로도의 그 선에 표시가 돼요", "아래 도면 그림을 누르면 그 부품 도면으로 가요"],
    auto: ["부품 도면을 열어도 위쪽 「정비 자료」 단추에 그 자리의 배선·주의점이 모여 있어요"],
    careful: "다른 기종은 선 색이 다를 수 있어요. 기종을 꼭 맞게 고르세요.",
    next: ["service-values", "part-find"], screens: [],
  },
  {
    id: "service-values", group: "part", title: "벨트 장력 · 오일 양 · 교환 주기를 봐요", hint: "몇 시간에 갈고 얼마로 맞추는지, 어떤 번호인지 봐요",
    say: "벨트 장력 체인 장력 텐션 스프링 길이 mm 조절 오일 몇 리터 엔진오일 미션오일 용량 냉각수 필터 번호 소모품 교환 주기 몇 시간 급치 예취날 틈새 크롤러 탈거 분해 순서 커버 여는 법",
    need: ["view_diagrams"],
    starts: [{ label: "콤바인 YH6140·7140 점검값 찾기", to: "/diagrams?notes=yh6140", need: ["view_diagrams"] }, { label: "콤바인 YH6115·7115 점검값 찾기", to: "/diagrams?notes=yh6115", need: ["view_diagrams"] }, { label: "트랙터 점검값 찾기 (YT490·5101·5113)", to: "/diagrams?notes=yt490", need: ["view_diagrams"] }],
    steps: ["「부품 도면」의 「배선·정비」에서 기종을 골라요", "「커터벨트」, 「엔진오일」처럼 이름을 적거나 부위를 고르고 「점검」을 눌러요 (여는 순서는 「분해」)", "줄을 누르면 장력·양·교환 시간이 펼쳐지고, 아래 부품번호를 누르면 도면이, 「재고·위치 보기」를 누르면 창고 위치가 나와요"],
    auto: ["부품 도면에서 그 벨트나 필터를 눌러도 같은 자료가 부품 창에 나와요"],
    careful: "「○○ 책 기준」이 붙은 자료는 다른 기종의 값이에요. 장력과 양은 그 기계의 책으로 확인하세요.",
    next: ["part-find"], screens: [],
  },
  {
    id: "stock-count", group: "part", title: "재고를 세요 (재고 실사)", hint: "창고를 위치대로 돌면서 수량과 위치를 맞춰요",
    say: "재고 실사 재고 파악 재고조사 창고 정리 부품 개수 세기 수량 틀려요 위치 틀려요",
    need: ["view_parts"], starts: [{ label: "재고 실사 열기", to: "/parts?tab=count", need: ["view_parts"] }],
    steps: ["「실사 시작」에서 창고·기간·맡은 사람을 정해요 (관리자나 재고 조정 권한)", "「세기 시작」을 누르거나 열을 골라요", "물건을 세고 맞으면 「맞아요」, 다르면 숫자나 위치를 눌러 고쳐요", "눈앞에 있는데 목록에 없으면 「목록에 없어요」를 눌러요", "다 세면 「실사 마치기」를 눌러요"],
    auto: ["고치면 그 자리에서 재고가 바뀌고 누가 고쳤는지 남아요", "인터넷이 약해도 이어서 셀 수 있고 저장 안 된 것은 다시 보내요"],
    undo: "방금 누른 것은 아래 「되돌리기」로 되돌려요. 마친 실사는 ⋯ 「다시 열기」로 다시 열어요",
    next: ["stock-yanmar", "part-find"], screens: ["재고 실사 시작", "실사 계획 고치기"],
  },
  {
    id: "stock-yanmar", group: "part", title: "얀마 전산에 재고를 맞춰요", hint: "센 열을 얀마 양식 엑셀로 만들어 올려요",
    say: "얀마 재고조정 엑셀 업로드 파츠 익스프레스 Parts Xpress 얀마 전산 재고",
    need: ["adjust_inventory"], starts: [{ label: "재고 실사 열기", to: "/parts?tab=count", need: ["adjust_inventory"] }],
    steps: ["창고를 고르고 「얀마에 올리기」에서 A열부터 C열까지처럼 열을 골라요", "「엑셀 만들기」를 눌러 파일을 받아요 (처음에는 창고 코드 두 자리를 물어요)", "얀마 Parts Xpress → Parts Inventory → 「(+) 재고 조정」에서 파일을 고르고 「Upload」", "표를 확인하고 「다음」을 눌러 얀마 화면 안내대로 끝내요", "여기로 돌아와 「얀마에 올렸어요」를 눌러요"],
    auto: ["가격 칸(J열)은 비워 둬서 얀마 가격 개정이 저절로 따라가요", "올린 뒤 수량이 바뀐 부품을 알려 줘요"],
    careful: "장흥 파일과 강진 파일을 섞지 마세요",
    next: [], screens: [],
  },
  {
    id: "photo-match", group: "part", title: "실물 사진을 도면과 맞춰요", hint: "사진의 부품이 도면의 몇 번인지 쌓아 둬요",
    say: "사진 도면 맞추기 매칭 실물 사진 올리기 부품 사진 어느 부분 데이터 쌓기 분해 사진",
    need: ["manage_diagrams"],
    starts: [{ label: "사진 올리기", to: "/diagrams?addphoto=1", need: ["manage_diagrams"] }, { label: "올린 사진 이어서 맞추기", to: "/diagrams?photos=1", need: ["view_diagrams"] }],
    steps: ["기종을 고르고 사진을 여러 장 골라 올려요", "사진에서 부품을 하나 누르고, 네모 모서리를 끌어 부품 크기에 맞춰요", "도면에서 같은 부품의 번호나 그림을 눌러요. 이름으로 찾아도 돼요", "실물과 도면 그림을 나란히 비교하고, 맞으면 「확실해요」, 짐작이면 「아마 맞아요」를 눌러요"],
    auto: ["누가 언제 맞췄는지 남아요", "도면 아래와 부품 상세에 그 사진이 바로 보여요. 부품번호가 같으면 다른 기종 도면에도 나와요", "재고와 도면 그림은 안 바뀌어요"],
    careful: "모양만 비슷한 부품은 「아마 맞아요」로 두세요. 나중에 확인한 사람이 바꿀 수 있어요.",
    undo: "사진의 번호를 누르고 「크게 비교 · 고치기」를 누르면 부품이나 자리를 바꿀 수 있어요. 지울 수도 있어요.",
    next: ["part-find"], screens: ["사진 올리기"],
  },
  {
    id: "part-sell", group: "part", title: "부품만 팔았어요", hint: "카운터에서 부품만 사 간 경우예요",
    say: "부품 판매 카운터 매출 부품매출 소매 부품 사갔어요 거래명세서",
    need: ["manage_part_sales"], starts: [{ label: "부품 판매 등록", to: "/part-sales?new=1", need: ["manage_part_sales"] }],
    steps: ["어느 창고에서 나갔는지 지점을 골라요", "손님을 골라요 (지나가는 손님이면 이름만 적어도 돼요)", "부품을 찾아 개수를 적어요", "돈을 받았는지 고르고 저장해요"],
    auto: ["그 창고 재고에서 빠져요", "손님을 골랐으면 거래 원장에 적혀요", "안 받은 돈은 미수금으로 남아요"],
    undo: "부품 판매에서 그 줄을 눌러 「판매 취소」. 재고와 받은 돈 기록이 같이 되돌아가요. 일부만 돌려받았으면 「반납」.",
    next: ["money-in", "part-return"], screens: ["부품 판매 등록"],
  },
  {
    id: "part-in", group: "part", title: "부품이 들어왔어요", hint: "명세서를 넣고, 온 개수를 확인하면 재고가 늘어요",
    say: "부품 입고 매입 명세서 거래명세서 얀마 부품 입고대기 물건 왔어요",
    need: ["manage_purchases", "view_parts"],
    starts: [{ label: "명세서 넣기 (매입)", to: "/purchases?new=1", need: ["manage_purchases"] }, { label: "온 개수 확인 (부품 입고)", to: "/parts?tab=receiving", need: ["view_parts"] }],
    steps: ["매입 관리에서 「명세서」를 눌러 사진이나 PDF를 올려요. 없으면 「매입 등록」에 직접 적어요", "읽은 내용이 맞는지 보고 저장해요", "부품관리 → 「부품 입고」에서 실제로 온 개수와 놓을 자리를 확인해요", "「입고 완료」를 눌러요"],
    auto: ["매입을 저장하면 지출이 적히고, 외상이면 거래처에 줄 돈이 늘어요", "「입고 완료」까지 눌러야 재고 개수가 늘어요"],
    careful: "매입만 저장하면 아직 「입고 대기」예요. 부품 입고까지 해야 재고가 늘어요.",
    undo: "아직 입고 전이면 매입 관리에서 지워요. 이미 입고했으면 「반품」으로 돌려요.",
    next: ["vendor-pay"], screens: ["매입 등록", "명세서로 매입 등록"],
  },
  {
    id: "part-return", group: "part", title: "손님이 부품을 돌려줬어요", hint: "장부에서 빼고 재고로 되돌려요",
    say: "부품 반납 반품 환불 돌려줌 반납 어디",
    need: ["manage_receivables"], pick: "ledger",
    steps: ["손님을 골라요", "거래 원장의 「반납」을 눌러요", "돌려준 부품과 개수를 골라요", "돈을 돌려줬으면 그 금액도 적고 저장해요"],
    auto: ["그 부품이 나갔던 창고 재고로 돌아가요", "손님이 낼 돈에서 빠져요"],
    screens: ["부품 반납"],
  },
  {
    id: "part-move", group: "part", title: "다른 창고로 부품을 옮겨요", hint: "장흥 ↔ 강진",
    say: "창고 이동 지점이동 장흥 강진 보냄 부품 보내기",
    need: ["view_parts"], starts: [{ label: "창고 이동 열기", to: "/parts?tab=transfer", need: ["view_parts"] }],
    steps: ["어디에서 어디로 보내는지 봐요. 반대면 가운데 화살표를 눌러요", "부품을 찾아 담고 개수를 맞춰요", "「강진으로 옮기기」(또는 「장흥으로 옮기기」)를 눌러요"],
    auto: ["보낸 창고는 줄고 받은 창고는 늘어요", "누가 언제 옮겼는지 남아요"],
    screens: [],
  },

  // ───────── 돈 · 장부 ─────────
  {
    id: "money-in", group: "money", title: "손님이 돈을 냈어요", hint: "받은 돈을 넣으면 받을 돈이 줄어요",
    say: "입금 수금 받았어요 외상값 결제 송금 입금전표 미수 갚음 할인 통장",
    need: ["manage_receivables"], starts: [{ label: "입금 등록", to: "/receivables?pay=1", need: ["manage_receivables"] }],
    steps: ["손님을 골라요. 지금 줄 돈이 바로 보여요", "받은 금액을 적어요. 깎아 줬으면 할인도 적어요", "통장·현금·카드 중에 고르고 저장해요"],
    auto: ["손님이 줄 돈(미수금)이 줄어요", "거래 원장에 입금 줄이 적혀요", "입금 약속을 적어 뒀으면 받은 만큼 저절로 채워져요"],
    careful: "통장 문자로 들어온 입금은 미수금 관리 「입금 확인」에서 승인만 하면 돼요. 여기서 또 넣으면 두 번 잡혀요. 계약금은 「계약금을 받았어요」로 적어 주세요.",
    undo: "손님 거래 원장에서 그 입금 줄을 누르고 「지우기」를 눌러요.",
    next: ["ledger"], screens: ["입금전표"],
  },
  {
    id: "advance", group: "money", title: "계약금을 받았어요", hint: "팔기 전에 받은 돈은 따로 맡아 둬요",
    say: "계약금 예약금 선금 선수금 맡아 먼저 받은 돈 돌려줌",
    need: ["manage_receivables"], starts: [{ label: "맡아 둔 계약금 열기", to: "/receivables?tab=advance", need: ["manage_receivables"] }],
    steps: ["「계약금 받기」를 누르고 손님을 골라요", "금액과 무엇을 위한 돈인지, 어떻게 받았는지 골라요", "기계를 팔 때 「계약금 쓰기」를 켜요"],
    auto: ["미수금과 따로 손님 화면에 보여요", "쓰면 그만큼 줄 돈이 줄고 원장에 적혀요"],
    careful: "통장으로 들어온 계약금은 「입금 확인」에서 「계약금·맡은 돈」으로 골라요. 여기서 또 적으면 두 번 잡혀요.",
    undo: "손님 화면의 「맡아 둔 계약금」에서 되돌려요.",
    next: ["sell"], screens: ["계약금 받기", "계약금 쓰기", "계약금 돌려주기"],
  },
  {
    id: "old-debt", group: "money", title: "오래 못 받은 돈이 있어요", hint: "급한 손님부터 할 일을 알려 줘요",
    say: "시효 독촉 내용증명 잔액 확인서 안 갚는 떼인 돈 밀린 미수 외상 오래된",
    need: ["view_receivables", "manage_receivables"], starts: [{ label: "못 받은 돈 정리 열기", to: "/receivables?tab=limits", need: ["view_receivables", "manage_receivables"] }],
    steps: ["급한 손님을 눌러요", "「지금 할 일」부터 해요", "한 일을 적어요"],
    auto: ["다음에 할 일과 날짜를 알려 줘요", "문자에 쓸 글과 잔액 확인서를 만들어 줘요"],
    careful: "시효 날짜는 참고예요. 지난 거래는 변호사와 상의한 뒤에 말해요. 문자는 저절로 나가지 않아요.",
    next: ["money-in", "ledger"], screens: ["못 받은 돈 정리"],
  },
  {
    id: "bank-out", group: "money", title: "통장에서 나간 돈을 정리해요", hint: "월급·세금·대출·거래처 값을 골라요",
    say: "출금 정리 통장 월급 세금 보험 대출 이자 어음 카드대금 밀린",
    need: ["manage_bank"], starts: [{ label: "출금 정리 열기", to: "/bank", need: ["manage_bank"] }],
    steps: ["「뚜렷한 N건 한꺼번에」를 눌러 목록을 보고 저장해요", "남은 것은 「하나씩 이어서」로 무슨 돈인지 골라요", "여러 돈이 섞였으면 나눠서 적어요"],
    auto: ["대출은 대출 탭에, 어음은 어음 표시에 같이 적혀요", "같은 곳에 또 보내면 지난번처럼 추천해요"],
    careful: "이미 적은 매입이나 지출이 있으면 새로 만들지 말고 그것과 이어요.",
    undo: "「거래 내역」에서 그 줄을 눌러 되돌려요.",
    screens: ["출금 정리"],
  },
  {
    id: "ledger", group: "money", title: "손님이 줄 돈이 얼마인지 봐요", hint: "거래 원장에 산 것과 낸 돈이 다 있어요",
    say: "거래원장 미수금 잔액 외상 장부 얼마 거래내역 거래명세서 원장 어디",
    need: [], pick: "ledger",
    steps: ["손님을 골라요", "거래 원장에서 「지금 잔액」을 봐요. 그게 손님이 줄 돈이에요", "날짜를 체크하면 아래에 「거래명세서」 버튼이 떠요. 눌러서 인쇄해요"],
    auto: ["판매·수리·부품·입금이 날짜 순서로 저절로 모여요"],
    next: ["money-in", "balance-fix"], screens: [],
  },
  {
    id: "credit-trade", group: "money", title: "그 밖의 외상을 장부에 적어요", hint: "기계·수리·부품 판매가 아닌 거래만",
    say: "거래 입력 외상 매출 전표 직접 입력 운임 기타 미수 등록",
    need: ["manage_receivables"], starts: [{ label: "거래 입력", to: "/receivables?slip=1", need: ["manage_receivables"] }],
    steps: ["손님을 골라요", "품목과 금액을 적어요", "저장해요"],
    auto: ["손님 거래 원장에 적히고 받을 돈이 늘어요", "창고 부품을 골라 넣으면 재고도 빠져요"],
    careful: "기계 판매, 수리, 부품 판매로 넣은 것은 이미 장부에 적혀 있어요. 여기서 또 넣으면 두 번 잡혀요.",
    undo: "손님 거래 원장에서 그 줄을 누르고 「지우기」를 눌러요.",
    screens: ["거래 입력"],
  },
  {
    id: "vendor-pay", group: "money", title: "거래처에 돈을 보냈어요", hint: "외상으로 산 값을 갚은 경우예요",
    say: "출금 업체 입금 송금 미지급 외상값 줬어요 대금 지급",
    need: ["manage_purchases"], starts: [{ label: "미지급 열기", to: "/purchases?tab=payable", need: ["view_purchases", "manage_purchases"] }],
    steps: ["돈을 보낸 거래처를 찾아요", "「출금」을 눌러 금액과 날짜를 적어요", "저장해요"],
    auto: ["그 거래처에 줄 돈(미지급)이 줄어요", "거래처 원장에 적혀요"],
    careful: "살 때 이미 계좌이체나 카드로 적은 매입은 줄 돈이 아니에요. 출금을 또 넣지 않아요.",
    screens: ["출금 처리"],
  },
  {
    id: "expense", group: "money", title: "영수증·카드로 쓴 돈을 넣어요", hint: "사진을 올리면 내용을 읽어 줘요",
    say: "지출 경비 식대 기름값 법인카드 영수증 비용",
    need: ["manage_expenses"], starts: [{ label: "지출 관리 열기", to: "/expenses", need: ["view_expenses", "manage_expenses"] }],
    steps: ["「영수증 올리기」를 눌러 사진을 골라요", "읽은 날짜와 금액이 맞는지 봐요", "「표에 추가」를 눌러 저장해요", "목록에서 그 영수증을 누르고 「증빙 고르기」에서 받은 증빙과 공제를 골라요. 접대면 누구와 먹었는지도 적어요"],
    auto: ["지출 내역과 카드별 사용 금액에 들어가요", "부가세 계산에도 들어가요"],
    careful: "부품이나 기계를 산 것은 매입으로 넣어요. 그래야 재고와 줄 돈이 같이 맞아요.",
    screens: ["지출 직접 입력", "증빙과 부가세"],
  },
  {
    id: "tax-pack", group: "money", title: "세무사에게 자료를 보내요", hint: "사업자와 기간만 고르면 파일 하나로 나와요",
    say: "세무사 자료 꾸러미 더존 전표 엑셀 보내기 부가세 결산 회계사무소",
    need: ["view_accounting"], starts: [{ label: "세무사 꾸러미 열기", to: "/accounting?tab=pack", need: ["view_accounting"] }],
    steps: ["사업자와 기간을 골라요", "「꾸러미 받기」를 눌러요", "받은 파일을 메일이나 카카오톡으로 직접 보내요", "「보냈어요」를 눌러요", "세무사가 물어보면 「물어본 것 적기」에 적어 둬요"],
    auto: ["전표·부가세·손익·자산·급여 합계·재고가 엑셀로 묶여요", "주민등록번호는 가려져요"],
    careful: "마감하기 전이면 숫자가 바뀔 수 있어요. 전산이 보내지는 않아요.",
    undo: "「보냈어요」는 되돌릴 수 있어요.",
    next: ["vat"], screens: ["세무사 꾸러미"],
  },
  {
    id: "asset-book", group: "money", title: "회사 차량·기계를 장부에 넣어요", hint: "비싼 것은 여러 해로 나눠 비용이 돼요",
    say: "고정자산 감가상각 차량 지게차 압축기 장비 장부 자산 내용연수",
    need: ["view_accounting"], starts: [{ label: "장부 자산 열기", to: "/accounting?tab=assets", need: ["view_accounting"] }],
    steps: ["적어 둔 것을 누르거나 「넣기」를 눌러요", "산 날과 산 값을 적어요 (부가세를 돌려받았으면 뺀 값)", "나누는 방법과 햇수를 골라요. 모르면 「아직 몰라요」", "저장해요"],
    auto: ["달마다 비용으로 나뉘어 월 손익과 전표에 들어가요"],
    careful: "살 때 지출로 적었으면 비용이 두 번 들어가요. 몇 해로 나눌지는 세무사에게 물어보세요.",
    undo: "빼면 「되살리기」가 떠요.",
    next: ["tax-pack"], screens: ["장부 자산"],
  },
  {
    id: "gl-entry", group: "money", title: "회계 전표를 직접 쳐요", hint: "다른 화면에 없는 거래만 적어요",
    say: "일반전표 분개 차변 대변 대체전표 출금전표 입금전표 직접 전표 치기 결산 정리",
    need: ["manage_accounting"], starts: [{ label: "일반전표입력 열기", to: "/books?tab=entry", need: ["manage_accounting"] }],
    steps: ["위에서 달, 사업자, 지점을 골라요", "일을 치고 Enter, 구분은 1 출금 2 입금 3 차변 4 대변", "계정은 번호나 이름을 치고, 모르면 F2 나 「무엇을 적나요?」", "거래처, 적요, 금액을 치고 Enter. 차변과 대변이 맞으면 저장돼요", "관리자가 「승인」에서 승인해요"],
    auto: ["출금과 입금은 현금 줄이 저절로 생겨요", "승인하면 모든 장부와 재무제표에 들어가요"],
    careful: "수리, 판매, 매입, 지출, 통장, 급여는 그 화면에서 저장하면 전표가 생겨요. 여기 또 적으면 두 번 잡혀요.",
    undo: "쓰는 중이면 지우고, 승인된 것은 관리자가 승인을 풀어 고쳐요.",
    next: ["tax-pack"], screens: ["일반전표입력"],
  },
  {
    id: "fund-day", group: "money", title: "오늘 자금을 한 장으로 봐요", hint: "경리일보와 앞으로 나갈 돈",
    say: "경리일보 자금일보 통장 잔액 오늘 돈 얼마 자금계획 나갈 돈 결재",
    need: ["view_bank"], starts: [{ label: "일일자금명세 열기", to: "/books?tab=fund", need: ["view_bank"] }, { label: "자금계획 열기", to: "/books?tab=plan", need: ["view_bank"] }],
    steps: ["날짜를 골라요", "통장과 금고의 전날 잔액, 들고 난 돈, 오늘 잔액을 봐요", "「경리일보」를 누르면 결재 칸이 있는 종이로 뽑혀요", "임차료처럼 전산이 모르는 돈은 「자금계획」에서 「계획 적기」로 적어요"],
    auto: ["입금 약속, 결제일, 얀마 어음, 대출 이자는 저절로 들어 있어요"],
    careful: "통장 거래가 아직 안 들어왔으면 잔액이 실제와 달라요. 세무·마감 권한도 있어야 열려요.",
    undo: "계획은 고치거나 지울 수 있어요. 장부에는 아무것도 적지 않아요.",
    next: ["tax-pack"], screens: ["일일자금명세"],
  },
  {
    id: "keep-paper", group: "machine", title: "맡아 둔 물건의 보관증을 써요", hint: "손님이 휴대폰에 바로 서명해요",
    say: "보관증 인수증 맡김 맡아둔 계약서 서명 사인 동의서 넘겨드림", need: [],
    starts: [{ label: "문서 쓰기", to: "/documents?tab=sign&new=1" }],
    steps: ["「보관증」이나 「인수증」을 고르기", "손님을 찾고 물건과 날짜를 적기", "휴대폰을 손님께 드리고 파란 줄을 읽고 누르게 하기", "손가락으로 서명받고 「서명 끝내기」"],
    auto: ["문서 번호가 붙고 내용이 잠겨요", "고객 화면과 기계 화면에서 다시 볼 수 있어요"],
    careful: "「연습용」 글은 변호사가 아직 안 본 글이에요. 큰 약속에는 확인받은 뒤에 써 주세요.",
    undo: "서명한 문서를 열고 「고쳐서 새로 쓰기」나 「무효로 하기」를 눌러요", screens: ["보관증", "인수증", "어떤 문서를 쓸까요?"],
  },
  {
    id: "put-document", group: "money", title: "계약서·보험증권을 넣어 두고 만기를 챙겨요", hint: "찍어서 넣으면 끝나기 전에 알려 드려요",
    say: "문서함 보험 만기 갱신 임대차 등록증 허가증 증권 서류", need: ["manage_documents"],
    starts: [{ label: "서류 넣기", to: "/documents?up=1", need: ["manage_documents"] }],
    steps: ["사진을 찍거나 PDF 고르기", "종류를 고르기", "끝나는 날 적기 (없으면 「끝나는 날이 없어요」)", "보는 사람을 확인하고 저장"],
    auto: ["끝나기 전에 「다가오는 기한」과 아침 알림에 나와요"], careful: "신분증·진단서·등본은 올리지 마세요.",
    undo: "서류를 열고 맨 아래 「잘못 올렸어요」", screens: ["서류 넣기"],
  },
  {
    id: "sign-mine", group: "me", title: "내 계약서·동의서·교육에 서명해요", hint: "내 휴대폰으로 읽고 서명해요",
    say: "내서류 근로계약서 지문동의 안전교육 서명", need: [], starts: [{ label: "내 서류", to: "/my-docs" }],
    steps: ["「서명해 주세요」에서 하나를 누르기", "읽고 파란 줄을 하나씩 누르기", "서명하고 「서명 끝내기」"], auto: ["관리자의 직원 서류에 「있어요」로 바뀌어요"],
    careful: "안 받은 교육이면 서명하지 말고 관리자에게 말해 주세요.", screens: ["교육 서명"],
  },
  { id: "vat", group: "money", title: "부가세 신고를 준비해요", hint: "사업자마다 세무사에게 줄 자료를 모아요",
    say: "부가세 신고 세무사 자료 홈택스 계산서 환급",
    need: ["view_accounting"], starts: [{ label: "세무·마감 열기", to: "/accounting", need: ["view_accounting"] }],
    steps: ["「지금 할 일」에서 사업자의 부가세 「시작」을 눌러요", "홈택스에서 받은 매출·매입 파일을 올려요", "빠진 매입·농민 확인·기름값을 정리해요", "「세무사 엑셀 받기」로 자료를 보내고, 알려 준 금액을 적어요"],
    auto: ["계산서와 장부를 견주어 예상 금액을 세 줘요", "낼 돈을 적으면 세무 달력과 통장 정리에 이어져요"],
    careful: "화면의 금액은 예상이에요. 신고와 납부는 세무사와 홈택스에서 해요.", screens: ["신고·납부 적기", "농민 확인"] },
  {
    id: "quote", group: "money", title: "견적서를 만들어요", hint: "기계 견적과 부품 견적이 따로 있어요",
    say: "견적 견적서 얼마예요 가격 제안",
    need: ["manage_quotes"], starts: [{ label: "기계 견적서", to: "/quotes/new", need: ["manage_quotes"] }, { label: "부품 견적서", to: "/quotes/parts/new", need: ["manage_quotes"] }],
    steps: ["손님을 골라요", "제품이나 부품을 담고 금액을 확인해요", "저장하고 인쇄하거나 이미지로 보내요"],
    auto: ["견적은 약속일 뿐이라 재고와 장부는 안 바뀌어요"],
    careful: "팔리면 「기계를 팔았어요」나 「부품만 팔았어요」로 따로 넣어야 해요.",
    next: ["sell"], screens: [],
  },

  // ───────── 잘못 넣었을 때 ─────────
  {
    id: "undo", group: "fix", title: "잘못 넣었어요. 지우고 싶어요", hint: "지워도 다시 되살릴 수 있어요",
    say: "취소 삭제 잘못올렸어요 잘못 올린 지우기 되돌리기 취소하려면 중복 두번",
    need: ["manage_receivables"], pick: "ledger",
    steps: ["손님을 골라 거래 원장을 열어요", "잘못 넣은 거래 줄을 누르고 「지우기」를 눌러요. 여러 건이면 날짜를 체크하고 아래 「지우기」를 눌러요", "잔액이 어떻게 바뀌는지 보고 「지우기」를 눌러요", "원장에 안 보이는 기계 판매는 그 기계 상세 「소유 · 판매 이력」 줄의 ⋯에서 지워요"],
    auto: ["재고와 받을 돈이 넣기 전으로 되돌아가요", "지운 것은 「고치고 옮기고 지운 기록」이나 「휴지통」에서 되살려요"],
    careful: "금액이나 날짜만 틀렸으면 지우지 말고 「고치기」를 쓰세요. 천년경영에서 온 줄은 천년경영에서도 지워 두면 가장 깔끔해요.",
    next: ["ledger-edit", "restore", "wrong-customer"], screens: ["잘못 넣은 거래 지우기"],
  },
  {
    id: "sale-mistake", group: "fix", title: "판매 처리를 잘못 눌렀어요", hint: "팔기 전 그대로 되돌려요",
    say: "판매 취소 판매취소 잘못 팔았어요 잘못눌렀어요 1원 판매처리 취소 되돌리기 팔기 전으로",
    need: ["add_machines", "edit_machines"], starts: [{ label: "판 기계 찾기", to: "/machines?status=판매완료", need: ["add_machines", "edit_machines"] }],
    steps: ["방금 판매했으면 결과 창 맨 아래 「잘못 눌렀어요 · 판매 취소」를 눌러요. 지난 판매는 그 기계를 찾아 「판매 취소」를 눌러요", "「판매 처리를 잘못 눌렀어요」를 골라요", "무엇이 되돌아가는지 보고 「판매 기록 지우기」를 눌러요"],
    auto: ["기계가 재고로 돌아오고 보관 위치·매입가도 팔기 전대로 돌아와요", "손님 거래 원장에서 판매가가 빠져요", "판 날 바로 다시 중고 인수한 기록도 같이 지워져요"],
    careful: "우리 중고를 수리하려고 1원에 팔 필요는 없어요. 중고 매물에서 「작업현황판에 올리기」를 쓰면 돼요. 잘못 취소했으면 기계 화면 「지운 기록」에서 되살려요.",
    next: ["stock-repair", "sale-cancel"], screens: ["판매 취소", "판매 처리 전으로 되돌리기"],
  },
  {
    id: "ledger-edit", group: "fix", title: "금액·날짜를 잘못 적었어요", hint: "거래 원장에서 그 줄을 눌러 고쳐요",
    say: "거래 원장 수정 고치기 금액 틀림 수량 단가 날짜 바꾸기 잘못 적음",
    need: ["manage_receivables"], pick: "ledger",
    steps: ["손님을 골라 거래 원장을 열어요", "잘못 적힌 거래 줄을 누르고 「고치기」를 눌러요", "날짜·수량·금액을 바꾸고 잔액이 어떻게 되는지 본 뒤 「고치기」를 눌러요"],
    auto: ["받을 돈이 고친 금액으로 바로 맞춰져요", "「고치고 옮기고 지운 기록」에서 되돌릴 수 있어요"],
    careful: "수리한 줄은 부품값과 공임에서 금액이 나와서 「수리 이력 고치기」로 고쳐요.",
    next: ["undo", "wrong-customer"], screens: ["거래 고치기"],
  },
  {
    id: "wrong-customer", group: "fix", title: "다른 손님한테 올렸어요", hint: "지우지 않고 맞는 손님으로 옮겨요",
    say: "손님 잘못 고름 옮기기 이동 다른 고객 이름 잘못 법인",
    need: ["manage_receivables"], pick: "ledger",
    steps: ["지금 잘못 올라가 있는 손님을 골라요", "거래 원장에서 그 거래 줄을 누르고 「다른 고객으로 옮기기」를 눌러요. 여러 건이면 날짜를 체크하고 아래 「다른 고객으로」를 눌러요", "맞는 손님을 고르고 두 분 잔액을 확인한 뒤 「옮기기」를 눌러요"],
    auto: ["두 손님 잔액이 같이 맞춰져요", "기계 판매를 옮기면 기계 주인도 바뀌어요", "「고치고 옮기고 지운 기록」에서 되돌릴 수 있어요"],
    next: ["undo"], screens: ["다른 고객으로 옮기기"],
  },
  {
    id: "balance-fix", group: "fix", title: "미수금이 안 맞아요", hint: "맞는 금액만 적으면 차이를 맞춰 줘요",
    say: "미수금 정정 잘못기재 잔액 틀림 수정 금액 고치기 안맞아",
    need: ["manage_receivables"], pick: "ledger",
    steps: ["손님을 골라요", "거래 원장에서 빠졌거나 두 번 적힌 줄이 있는지 먼저 봐요", "금액이 틀렸으면 그 줄을 눌러 고치고, 두 번 적혔으면 지워요", "이유를 알지만 줄이 없으면 「정정」을 눌러 맞는 잔액과 이유를 적어요"],
    auto: ["차이만큼 거래가 한 줄 적혀 나중에도 왜 바뀌었는지 보여요"],
    next: ["undo", "ledger"], screens: ["미수 정정"],
  },
  {
    id: "restore", group: "fix", title: "실수로 지웠어요", hint: "180일 동안 휴지통에 있어요",
    say: "되살리기 복원 휴지통 삭제복원 지운거 살리기",
    need: [], starts: [{ label: "휴지통 열기", to: "/trash" }],
    steps: ["지운 것을 찾아요 (내가 지운 것만 보여요. 관리자는 모두 봐요)", "「되살리기」를 눌러요"],
    auto: ["같이 지워진 부품·사진도 함께 돌아와요", "재고와 거래 원장도 다시 맞춰져요"],
    screens: [],
  },

  // ───────── 내 일 ─────────
  {
    id: "ai-books", group: "money", title: "AI에게 장부를 맡겨요", hint: "AI가 무슨 돈인지 먼저 보고 쉬운 말로 물어요",
    say: "통장정리 출금정리 지출정리 회계 경리 전표 장부 자동 회계 몰라",
    need: ["manage_bank", "manage_expenses", "manage_accounting"], starts: [{ label: "AI 경리 열기", to: "/ai-books" }],
    steps: ["「통장 돈」에서 거의 확실한 것을 한 번에 보고 정리해요", "AI가 묻는 말에 맞는 답을 눌러요. 모르면 「나중에」를 눌러요", "「쓴 돈」에서 영수증 분류와 부가세를 확인해요", "「이달 점검」을 위에서부터 하나씩 해요"],
    auto: ["누른 대로 통장과 지출이 정리돼요", "한 번 본 거래는 다시 묻지 않아요", "전표는 관리자가 승인해야 장부에 들어가요"],
    undo: "정리한 뒤 나오는 「되돌리기」를 누르거나, 통장·자금 거래 내역에서 되돌려요",
    screens: [],
  },
  {
    id: "leave", group: "me", title: "휴가를 내요", hint: "신청하면 관리자가 승인해요",
    say: "연차 반차 휴가신청 쉬는날",
    need: [], starts: [{ label: "내 휴가 열기", to: "/leave" }],
    steps: ["「휴가 신청」을 눌러요", "날짜와 종류를 고르고 신청해요"],
    auto: ["관리자에게 신청이 가요", "승인되면 회사 달력에 보여요"],
    screens: [],
  },
  {
    id: "payslip", group: "me", title: "내 월급명세서를 봐요", hint: "내 것만 보이고 PDF로 저장할 수 있어요",
    say: "급여명세서 월급 명세서 임금명세서 봉급 연장수당",
    need: [], starts: [{ label: "내 급여 열기", to: "/my-pay" }],
    steps: ["보고 싶은 달을 눌러요", "저장하려면 「인쇄 · PDF로 저장」을 눌러요", "이상하면 「물어보기」로 급여 담당에게 물어요"],
    auto: ["다른 사람 명세서는 서로 볼 수 없어요"],
    screens: [],
  },
  {
    id: "due-write", group: "me", title: "잊으면 안 되는 날을 적어 둬요", hint: "며칠 전부터 홈과 아침 알림에 나와요",
    say: "기한 마감일 납부일 알림 매달 매년 되풀이 잊어버려요 날짜 적기",
    need: [], starts: [{ label: "기한 적기", to: "/due?new=1", need: [] }],
    steps: ["「기한 적기」를 눌러요", "할 일과 날짜를 적어요. 매달·매년이면 되풀이를 골라요", "저장해요"],
    auto: ["며칠 전부터 홈의 「이번 주에 할 일」과 아침 알림에 나와요", "매달·매년인 것은 「끝냄」을 누르면 다음 것이 저절로 생겨요"],
    undo: "줄을 눌러 고치거나 지워요", next: ["schedule"], screens: ["기한 적기"],
  },
  {
    id: "schedule", group: "me", title: "회사 일정을 올려요", hint: "교육, 출장, 행사처럼 같이 봐야 하는 일",
    say: "달력 일정 교육 행사 출장 회의",
    need: [], starts: [{ label: "일정 올리기", to: "/calendar?new=1" }],
    steps: ["무슨 일정인지와 날짜를 적어요", "같이 갈 사람을 골라요", "저장해요"],
    auto: ["회사 달력과 홈에 보여요", "고른 사람에게 알림이 가요"],
    screens: ["일정 올리기"],
  },
];

/** 기계 한 대가 지나가는 길: 사람이 하는 일은 하나씩, 나머지는 전산이 */
export type FlowStep = { id: string; title: string; you: string; auto: string[]; guides: string[] };
export const MACHINE_FLOW: FlowStep[] = [
  { id: "in", title: "들어와요", you: "기계를 한 번 등록해요", auto: ["재고 한 대로 올라가요", "매입으로 넣으면 산 값과 거래처에 줄 돈도 적혀요"], guides: ["machine-in", "used-in"] },
  { id: "sell", title: "팔려요", you: "손님과 금액만 골라요", auto: ["재고에서 빠져요", "그 손님 기계로 등록돼요", "손님 장부에 받을 돈이 적혀요", "새 트랙터·콤바인은 50시간 점검 명단에 올라가요"], guides: ["sell", "sell-trade"] },
  { id: "money", title: "돈을 받아요", you: "받은 금액을 넣어요", auto: ["받을 돈이 줄어요", "장부에 입금이 적혀요"], guides: ["money-in", "ledger"] },
  { id: "repair", title: "고쳐요", you: "한 일과 쓴 부품을 적어요", auto: ["창고에서 부품이 빠져요", "손님 장부에 수리비가 적혀요", "그 기계의 수리 기록으로 남아요"], guides: ["repair-in", "repair-done", "visit-done"] },
  { id: "back", title: "다시 들어와요", you: "기계 상세에서 「중고 인수」를 눌러요", auto: ["중고 재고가 되고 매물이 저절로 생겨요", "예전 수리 기록이 그대로 따라와요", "그 손님에게 새 기계를 팔 때 보상 중고로 저절로 떠요"], guides: ["sell-trade", "stock-repair"] },
];

/** 어려운 말 풀이 (say: 같이 찾을 말) */
export const GLOSSARY: { word: string; mean: string; say?: string }[] = [
  { word: "미수금", mean: "손님이 아직 안 낸 돈. 우리가 받을 돈이에요.", say: "외상 잔액" },
  { word: "미지급", mean: "우리가 거래처에 아직 안 준 돈이에요." },
  { word: "거래 원장", mean: "손님 한 분과 주고받은 것을 날짜 순서로 모은 장부. 판매·수리·부품·입금이 저절로 적혀요.", say: "장부 원장" },
  { word: "외상", mean: "물건이나 수리는 해 줬는데 돈은 나중에 받기로 한 것. 미수금으로 남아요." },
  { word: "선수금", mean: "손님이 줄 돈보다 더 낸 돈. 다음 거래에서 빠져요.", say: "선수" },
  { word: "이월", mean: "앞 기간에서 넘어온 잔액. 장부 첫 줄의 「전기이월」이 그거예요.", say: "전기이월" },
  { word: "기표", mean: "천년경영이나 YDS에도 옮겨 적었다는 표시. 「미기표」는 아직 안 옮긴 거예요.", say: "미기표 posting" },
  { word: "장부 기준일", mean: "이 날부터는 이 전산이 장부이고, 그 전날까지는 천년경영이 장부예요. 천년경영과 같이 쓰는 동안 관리자가 옮겨요.", say: "전환일 천년경영 맞추기" },
  { word: "YDS", mean: "얀마 본사 전산. 얀마 기계 수리는 여기에도 올려요." },
  { word: "YCMS", mean: "얀마 본사의 고객 관리 전산. 50시간 점검을 여기 올려야 얀마가 필터·오일 값을 줘요." },
  { word: "매입", mean: "우리가 부품이나 기계를 사 온 것." },
  { word: "입고 대기", mean: "산 것은 적었지만 아직 개수를 확인하지 않은 부품. 「부품 입고」에서 확인해야 재고가 늘어요.", say: "입고" },
  { word: "조달", mean: "수리에 필요한데 없는 부품을 구해 달라고 부탁하는 것.", say: "발주 주문" },
  { word: "본기계 · 작업기", mean: "본기계는 트랙터·콤바인·이앙기처럼 혼자 가는 기계, 작업기는 로터리·시비기처럼 달아 쓰는 기계예요.", say: "작업기 본기계" },
  { word: "타사기계", mean: "우리가 팔지 않은 손님 기계. 수리는 하지만 판매 실적에는 안 들어가요." },
  { word: "중고 인수", mean: "손님 이름으로 등록된 기계를 우리 중고 재고로 받는 것. 새 기계를 팔면서 받은 거면 그 판매의 「보상 중고」로 이어요.", say: "인수" },
  { word: "보상 중고", mean: "새 기계를 팔면서 손님이 쓰던 기계를 값을 쳐서 받은 것.", say: "대물" },
  { word: "제조번호 「미확인-…」", mean: "번호를 몰라서 전산이 임시로 붙인 번호. 명판을 보고 나중에 고쳐요.", say: "미확인 시리얼" },
  { word: "무상(서비스)", mean: "돈을 안 받고 해 준 수리. 부품은 재고에서 빠지지만 손님 장부에는 0원이에요.", say: "무상 서비스 무료" },
  { word: "공임", mean: "사람이 일한 값. 부품값과 따로 적어요." },
  { word: "영세율", mean: "농업인에게 파는 농기계처럼 부가세가 0원인 거래예요.", say: "영세 부가세 면세" },
  { word: "월마감", mean: "그 달 장부를 잠그는 것. 잠근 달의 금액은 못 고쳐요.", say: "마감" },
  { word: "설계 변경", mean: "같은 부품인데 번호가 새로 바뀐 것. 옛 번호와 새 번호를 같이 보여 줘요." },
];

// ───────── 물어보기(chat)에 붙이는 글 ─────────

/** 물어보기 설명서 뒤에 붙인다: 「어디서 해요?」 「저절로 들어가요?」에 같은 말로 답하게 */
export function guideText(): string {
  const group = (g: GuideGroup) => GUIDE_GROUPS.find((x) => x.id === g)!.label;
  const lines = WORK_GUIDES.map((g) => [
    `- [${group(g.group)}] 「${g.title}」: ${g.steps.map((s, i) => `${i + 1}) ${s}`).join(" ")}`,
    `저절로: ${g.auto.join(" / ")}`,
    g.careful ? `주의: ${g.careful}` : "",
    g.undo ? `잘못 넣었으면: ${g.undo}` : "",
  ].filter(Boolean).join(" · "));
  return [
    "",
    "## 업무 길잡이 (홈 「무엇을 하시겠어요?」, 메뉴 「업무 길잡이」, 모든 직원)",
    "- 하려는 일을 말 그대로 고르면 순서와 저장 뒤 저절로 되는 일을 보여 주고 「시작」을 누르면 그 화면이 바로 열린다. 맨 위 검색칸에 「기계 팔았어요」「입금」처럼 적어도 나온다. 어디서 하는지 묻는 질문에는 아래 일감 이름을 알려 주고 순서대로 답한다.",
    "- 저장하면 「전산이 이렇게 처리했어요」 창이 떠서 실제로 바뀐 것(재고·손님 기계·거래 원장·받을 돈)과 다음에 할 일을 보여 준다. 창 아래 「다음부터 안 보기」로 끄고, 업무 길잡이 맨 아래에서 다시 켠다.",
    ...lines,
    "### 어려운 말",
    ...GLOSSARY.map((w) => `- ${w.word}: ${w.mean}`),
    "",
  ].join("\n");
}
