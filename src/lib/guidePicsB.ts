import type { GuidePics } from "@/lib/guidePics";

/**
 * 부품 · 돈 · 장부 · 내 일 쪽 일감의 실제 화면 사진 (public/guide/work/).
 * 모두 지어낸 자료로 끝까지 저장해 보며 찍었다. 단추 이름이나 순서가 바뀌면 그 일감을 다시 찍는다.
 */
export const GUIDE_PICS_B: GuidePics = {
  "part-find": [
    { file: "part-find-1.webp", title: "부품관리를 열어요", marks: [
      { n: 1, say: "어느 창고를 볼지 골라요" },
      { n: 2, say: "부품번호나 이름을 적어요. 「Q1-4」처럼 위치를 적어도 돼요" },
    ] },
    { file: "part-find-2.webp", title: "창고 자리와 개수가 바로 나와요", marks: [
      { n: 3, say: "창고에 놓인 자리예요" },
      { n: 4, say: "지금 남은 개수예요" },
      { n: 5, say: "그림으로 보고 싶으면 「도면」을 눌러요" },
    ] },
    { file: "part-find-3.webp", title: "도면에서 번호를 눌러요", marks: [
      { n: 6, say: "그림에서 찾는 부품의 번호를 눌러요. 두 손가락으로 벌리면 커져요" },
    ] },
    { file: "part-find-4.webp", title: "두 창고의 재고와 자리가 나와요", marks: [
      { n: 7, say: "강진 창고 자리예요. 여기로 가면 있어요" },
      { n: 8, say: "장흥에 몇 개 있는지도 같이 보여요" },
    ] },
  ],
  "service-values": [
    { file: "service-values-1.webp", title: "기종을 고르고 찾아요", marks: [
      { n: 1, say: "기종을 먼저 골라요" },
      { n: 2, say: "「커터벨트」처럼 이름을 적어 찾아요" },
      { n: 3, say: "이름을 모르면 부위 그림을 눌러요" },
    ] },
    { file: "service-values-2.webp", title: "줄을 눌러요", marks: [
      { n: 4, say: "「점검」을 누르면 장력·오일·가는 때만 남아요" },
      { n: 5, say: "보고 싶은 줄을 눌러요" },
    ] },
    { file: "service-values-3.webp", title: "값과 부품번호를 봐요", marks: [
      { n: 6, say: "맞출 값이 나와요 (사진의 값은 연습용이에요)" },
      { n: 7, say: "부품번호를 누르면 그 도면을 찾아요" },
      { n: 8, say: "창고에 몇 개, 어디 있는지 봐요" },
    ] },
  ],
  "stock-count": [
    { file: "stock-count-1.webp", title: "창고를 고르고 실사를 시작해요", marks: [
      { n: 1, say: "셀 창고를 골라요" },
      { n: 2, say: "「실사 시작」을 눌러요" },
    ] },
    { file: "stock-count-2.webp", title: "언제까지, 누가 셀지 정해요", marks: [
      { n: 3, say: "기간을 골라요" },
      { n: 4, say: "같이 셀 사람을 골라요. 혼자면 비워 둬요" },
      { n: 5, say: "「시작」을 눌러요" },
    ] },
    { file: "stock-count-3.webp", title: "물건을 세면서 눌러요", marks: [
      { n: 6, say: "적힌 개수와 같으면 「맞아요」" },
      { n: 7, say: "다르면 숫자를 눌러 고쳐요" },
      { n: 8, say: "자리가 다르면 위치를 눌러 고쳐요" },
      { n: 9, say: "눈앞에 있는데 목록에 없으면 눌러요" },
    ] },
    { file: "stock-count-4.webp", title: "다르면 숫자를 고쳐요", marks: [
      { n: 10, say: "센 개수를 눌러요. 하나도 없으면 「없어요」" },
      { n: 11, say: "누르는 순간 재고가 바뀌어요" },
    ] },
    { file: "stock-count-5.webp", title: "한 열을 다 세면 다음 열로", marks: [
      { n: 12, say: "다음 열로 넘어가요. 내일 이어서 세도 돼요" },
      { n: 13, say: "방금 잘못 눌렀으면 여기서 되돌려요" },
    ] },
  ],
  "stock-yanmar": [
    { file: "stock-yanmar-1.webp", title: "센 창고에서 「얀마에 올리기」", marks: [
      { n: 1, say: "창고를 골라요" },
      { n: 2, say: "「얀마에 올리기」를 눌러요" },
    ] },
    { file: "stock-yanmar-2.webp", title: "올릴 열을 고르고 엑셀을 만들어요", marks: [
      { n: 3, say: "다 센 열을 눌러 골라요" },
      { n: 4, say: "「엑셀 만들기」를 누르면 파일이 받아져요" },
    ] },
    { file: "stock-yanmar-3.webp", title: "처음 한 번만 창고 코드를 물어요", marks: [
      { n: 5, say: "얀마가 그 창고에 붙인 두 자리 번호를 적어요" },
      { n: 6, say: "저장하고 「엑셀 만들기」를 다시 눌러요" },
    ] },
    { file: "stock-yanmar-4.webp", title: "얀마에 올린 뒤 표시해요", marks: [
      { n: 7, say: "얀마 전산에 파일을 올린 뒤 눌러요. 그 뒤 바뀐 부품을 알려 줘요" },
    ] },
  ],
  "part-sell": [
    { file: "part-sell-1.webp", title: "부품 판매 등록", marks: [
      { n: 1, say: "부품이 나간 창고를 골라요" },
      { n: 2, say: "손님 이름을 적고 목록에서 눌러요. 지나가는 손님이면 이름만 적어요" },
      { n: 3, say: "부품번호 뒷자리나 이름으로 찾아요" },
    ] },
    { file: "part-sell-2.webp", title: "찾은 부품을 눌러 담아요", marks: [
      { n: 4, say: "나온 부품을 누르면 아래에 담겨요. 자리와 남은 개수도 보여요" },
    ] },
    { file: "part-sell-3.webp", title: "개수와 돈 받은 것을 맞추고 저장해요", marks: [
      { n: 5, say: "「+」로 개수를 맞춰요" },
      { n: 6, say: "돈을 받았는지 골라요. 안 받았으면 「외상」" },
      { n: 7, say: "「판매 저장」을 눌러요" },
    ] },
    { file: "part-sell-4.webp", title: "저장하면 이렇게 돼요", marks: [
      { n: 8, say: "재고가 저절로 빠져요" },
      { n: 9, say: "손님 장부에도 저절로 적혀요" },
      { n: 10, say: "종이가 필요하면 여기서 인쇄해요" },
    ] },
  ],
  "part-in": [
    { file: "part-in-1.webp", title: "매입 등록에 산 부품을 적어요", marks: [
      { n: 1, say: "산 곳을 골라요. 명세서 사진이 있으면 「명세서」로 올려도 돼요" },
      { n: 2, say: "물건이 들어올 창고를 골라요" },
      { n: 3, say: "부품을 찾아 눌러 담아요" },
    ] },
    { file: "part-in-2.webp", title: "외상인지 고르고 저장해요", marks: [
      { n: 4, say: "온 개수와 단가를 적어요" },
      { n: 5, say: "나중에 줄 돈이면 「외상」이에요" },
      { n: 6, say: "「등록」을 눌러요" },
    ] },
    { file: "part-in-3.webp", title: "물건이 오면 「입고하기」", marks: [
      { n: 7, say: "부품관리 → 「부품 입고」에서 방금 산 것의 「입고하기」를 눌러요" },
    ] },
    { file: "part-in-4.webp", title: "온 개수를 세어 보고 마쳐요", marks: [
      { n: 8, say: "실제로 온 개수를 적어요. 안 왔으면 0" },
      { n: 9, say: "어디에 뒀는지 적어요" },
      { n: 10, say: "「입고 완료」까지 눌러야 재고가 늘어요" },
    ] },
  ],
  "part-return": [
    { file: "part-return-1.webp", title: "손님 거래 원장에서 시작해요", marks: [
      { n: 1, say: "손님을 고르고 「거래 원장」의 「반납」을 눌러요" },
    ] },
    { file: "part-return-2.webp", title: "돌려받은 개수를 골라요", marks: [
      { n: 2, say: "산 부품이 저절로 나와요. 「+」로 돌려받은 개수를 맞춰요" },
      { n: 3, say: "「거래 입력으로 넘기기」를 눌러요" },
    ] },
    { file: "part-return-3.webp", title: "빼기 줄을 확인하고 저장해요", marks: [
      { n: 4, say: "빼기 줄이 저절로 채워져 있어요. 부품은 재고로 돌아가요" },
      { n: 5, say: "그 자리에서 돈을 돌려줬으면 눌러요. 아니면 그대로 두세요" },
      { n: 6, say: "「거래 넣기」를 눌러요" },
    ] },
    { file: "part-return-4.webp", title: "원장에 빼기 줄이 적혀요", marks: [
      { n: 7, say: "돌려받은 값이 빼기(−)로 적혔어요" },
      { n: 8, say: "남은 돈도 그만큼 줄었어요" },
    ] },
  ],
  "part-move": [
    { file: "part-move-1.webp", title: "어디서 어디로 보내는지 보고 부품을 찾아요", marks: [
      { n: 1, say: "보내는 창고가 반대면 가운데를 눌러 바꿔요" },
      { n: 2, say: "부품번호나 이름으로 찾아요" },
      { n: 3, say: "나온 부품을 눌러 담아요" },
    ] },
    { file: "part-move-2.webp", title: "개수를 맞추고 옮겨요", marks: [
      { n: 4, say: "「+」로 옮길 개수를 맞춰요" },
      { n: 5, say: "둘 자리가 바뀌면 적어요. 비우면 그대로예요" },
      { n: 6, say: "「강진으로 옮기기」를 눌러요" },
    ] },
    { file: "part-move-3.webp", title: "이동 기록이 남아요", marks: [
      { n: 7, say: "누가 언제 몇 개를 옮겼는지 남아요. 두 창고 개수도 바로 바뀌어요" },
    ] },
  ],
  "money-in": [
    { file: "money-in-1.webp", title: "누가 냈는지 골라요", marks: [
      { n: 1, say: "돈을 낸 손님 이름을 적어요" },
      { n: 2, say: "나온 이름을 눌러요. 줄 돈이 바로 나와요" },
    ] },
    { file: "money-in-2.webp", title: "받은 금액을 적고 저장해요", marks: [
      { n: 3, say: "현금인지 통장인지 골라요" },
      { n: 4, say: "받은 금액을 적어요. 깎아 줬으면 아래 할인 칸에 적어요" },
      { n: 5, say: "저장하면 남을 돈이 미리 보여요" },
      { n: 6, say: "「저장」을 눌러요" },
    ] },
    { file: "money-in-3.webp", title: "저장하면 이렇게 돼요", marks: [
      { n: 7, say: "받을 돈이 저절로 줄어요" },
      { n: 8, say: "손님이 이제 낼 돈이에요" },
    ] },
  ],
  "advance": [
    { file: "advance-1.webp", title: "맡아 둔 계약금을 열어요", marks: [
      { n: 1, say: "「계약금 받기」를 눌러요" },
    ] },
    { file: "advance-2.webp", title: "누구에게, 얼마를, 왜 받았는지", marks: [
      { n: 2, say: "손님을 골라요" },
      { n: 3, say: "받은 금액을 적어요" },
      { n: 4, say: "무엇을 위한 돈인지 눌러요" },
      { n: 5, say: "「맡아 두기」를 눌러요" },
    ] },
    { file: "advance-3.webp", title: "미수금과 따로 맡아 둬요", marks: [
      { n: 6, say: "아직 안 쓴 계약금이에요. 미수금은 그대로예요" },
      { n: 7, say: "기계를 팔거나 줄 돈에서 뺄 때 눌러요" },
    ] },
  ],
  "old-debt": [
    { file: "old-debt-1.webp", title: "급한 손님부터 보여요", marks: [
      { n: 1, say: "맨 위 손님이 가장 급해요. 이름을 눌러요" },
    ] },
    { file: "old-debt-2.webp", title: "지금 할 일을 알려 줘요", marks: [
      { n: 2, say: "무엇부터 할지 여기 나와요" },
      { n: 3, say: "보낼 글이 미리 적혀 있어요. 고쳐도 돼요" },
      { n: 4, say: "문자는 저절로 안 나가요. 눌러서 직접 보내요" },
    ] },
    { file: "old-debt-3.webp", title: "한 일을 적어 둬요", marks: [
      { n: 5, say: "갚기로 한 날이 있으면 적어요" },
      { n: 6, say: "「연락했어요」를 누르면 다음에 할 일이 바뀌어요" },
    ] },
    { file: "old-debt-4.webp", title: "다음 할 일로 넘어가요", marks: [
      { n: 7, say: "다음에 할 일을 다시 알려 줘요" },
    ] },
  ],
  "bank-out": [
    { file: "bank-out-1.webp", title: "나간 돈을 정리할 차례예요", marks: [
      { n: 1, say: "추천이 뚜렷한 것부터 한꺼번에 해요" },
      { n: 2, say: "남은 것은 「하나씩 이어서」로 해요" },
    ] },
    { file: "bank-out-2.webp", title: "한꺼번에 정리", marks: [
      { n: 3, say: "파란 글씨가 아닌 것 같으면 표시를 빼요" },
      { n: 4, say: "맞으면 눌러요" },
    ] },
    { file: "bank-out-3.webp", title: "남은 것은 하나씩", marks: [
      { n: 5, say: "무슨 돈인지 골라요" },
      { n: 6, say: "지출이면 무엇에 썼는지도 골라요" },
      { n: 7, say: "누르면 바로 다음 것이 나와요" },
    ] },
  ],
  "ledger": [
    { file: "ledger-1.webp", title: "손님을 골라요", marks: [
      { n: 1, say: "손님 이름이나 전화번호를 적어요" },
      { n: 2, say: "나온 이름을 누르면 거래 원장으로 가요" },
    ] },
    { file: "ledger-2.webp", title: "거래 원장에서 잔액을 봐요", marks: [
      { n: 3, say: "이 금액이 손님이 줄 돈이에요" },
      { n: 4, say: "산 것(매출)과" },
      { n: 5, say: "낸 돈(입금)이 따로 보여요" },
    ] },
    { file: "ledger-3.webp", title: "거래명세서를 뽑으려면", marks: [
      { n: 6, say: "뽑을 날짜를 체크해요" },
      { n: 7, say: "아래에 뜬 「거래명세서」를 눌러요" },
    ] },
    { file: "ledger-4.webp", title: "사업장을 고르고 인쇄해요", marks: [
      { n: 8, say: "명세서에 찍을 우리 사업장을 골라요" },
      { n: 9, say: "「인쇄」를 눌러요" },
    ] },
  ],
  "credit-trade": [
    { file: "credit-trade-1.webp", title: "손님을 골라요", marks: [
      { n: 1, say: "손님 이름을 적어요" },
      { n: 2, say: "나온 이름을 눌러요" },
    ] },
    { file: "credit-trade-2.webp", title: "무엇을 얼마에 했는지 적어요", marks: [
      { n: 3, say: "무슨 값인지 적어요. 위의 「+ 운반비」 같은 단추를 눌러도 돼요" },
      { n: 4, say: "금액을 적어요" },
    ] },
    { file: "credit-trade-3.webp", title: "받은 돈이 있으면 적고 저장해요", marks: [
      { n: 5, say: "안 받았으면 「외상」 그대로 두세요" },
      { n: 6, say: "「거래 넣기」를 눌러요" },
    ] },
    { file: "credit-trade-4.webp", title: "손님 장부에 적혔어요", marks: [
      { n: 7, say: "방금 적은 거래예요. 틀렸으면 눌러서 고치거나 지워요" },
    ] },
  ],
  "vendor-pay": [
    { file: "vendor-pay-1.webp", title: "돈을 보낸 거래처를 찾아요", marks: [
      { n: 1, say: "그 거래처에 아직 줄 돈이에요" },
      { n: 2, say: "「출금」을 눌러요" },
    ] },
    { file: "vendor-pay-2.webp", title: "보낸 돈을 적어요", marks: [
      { n: 3, say: "보낸 금액이에요. 일부만 보냈으면 고쳐요" },
      { n: 4, say: "어떻게 보냈는지 골라요" },
      { n: 5, say: "오래된 외상부터 저절로 갚아져요" },
      { n: 6, say: "「출금」을 눌러 저장해요" },
    ] },
    { file: "vendor-pay-3.webp", title: "줄 돈이 줄고 기록이 남아요", marks: [
      { n: 7, say: "보낸 돈은 「출금 내역」에 남아요" },
      { n: 8, say: "방금 적은 출금이에요" },
    ] },
  ],
  "expense": [
    { file: "expense-1.webp", title: "지출 관리에서 시작해요", marks: [
      { n: 1, say: "영수증 사진을 골라요. 그 자리에서 찍으려면 옆의 「촬영」" },
      { n: 2, say: "영수증이 없으면 「직접 입력」으로 적어요" },
    ] },
    { file: "expense-2.webp", title: "읽은 내용을 확인해요", marks: [
      { n: 3, say: "날짜와 가게가 맞는지 봐요" },
      { n: 4, say: "금액이 다르면 바로 고쳐요" },
      { n: 5, say: "맞으면 「표에 추가」를 눌러 저장해요" },
    ] },
    { file: "expense-3.webp", title: "부가세 때문에 물어보는 것만 골라요", marks: [
      { n: 6, say: "영수증을 눌러 펼치고 「증빙 고르기」를 누르면 묻는 창이 열려요" },
    ] },
    { file: "expense-4.webp", title: "증빙과 부가세를 적어요", marks: [
      { n: 7, say: "받은 증빙을 골라요" },
      { n: 8, say: "트럭이면 「공제돼요」, 승용차면 「공제 안 돼요」" },
      { n: 9, say: "「저장」을 눌러요" },
    ] },
  ],
  "tax-pack": [
    { file: "tax-pack-1.webp", title: "누구 것, 언제 것인지 골라요", marks: [
      { n: 1, say: "사업자를 골라요" },
      { n: 2, say: "기간을 골라요" },
      { n: 3, say: "「꾸러미 받기」를 눌러요" },
    ] },
    { file: "tax-pack-2.webp", title: "받은 파일을 직접 보내고 표시해요", marks: [
      { n: 4, say: "메일이나 카카오톡으로 직접 보낸 다음 눌러요" },
    ] },
    { file: "tax-pack-3.webp", title: "세무사가 물어보면 적어 둬요", marks: [
      { n: 5, say: "물어본 것을 적어요" },
      { n: 6, say: "눌러 두면 다음 꾸러미에 같이 들어가요" },
    ] },
  ],
  "asset-book": [
    { file: "asset-book-1.webp", title: "장부 자산에서 시작해요", marks: [
      { n: 1, say: "자산관리에 적어 둔 것은 누르면 바로 넣을 수 있어요" },
      { n: 2, say: "없는 것은 「넣기」를 눌러요" },
    ] },
    { file: "asset-book-2.webp", title: "산 날과 산 값을 적어요", marks: [
      { n: 3, say: "산 날이에요" },
      { n: 4, say: "산 값이에요. 부가세를 돌려받았으면 뺀 값을 적어요" },
    ] },
    { file: "asset-book-3.webp", title: "몇 해로 나눌지 골라요", marks: [
      { n: 5, say: "나누는 방법을 골라요" },
      { n: 6, say: "모르면 「아직 몰라요」. 세무사에게 물어본 뒤 고쳐요" },
      { n: 7, say: "「저장」을 눌러요" },
    ] },
    { file: "asset-book-4.webp", title: "달마다 저절로 나뉘어요", marks: [
      { n: 8, say: "달마다 이만큼 비용으로 들어가요" },
      { n: 9, say: "눌러서 고치거나 뺄 수 있어요" },
    ] },
  ],
  "keep-paper": [
    { file: "keep-paper-1.webp", title: "어떤 문서인지 골라요", marks: [
      { n: 1, say: "물건을 맡아 둘 때는 「보관증」" },
      { n: 2, say: "물건을 넘겨드릴 때는 「인수증」" },
    ] },
    { file: "keep-paper-2.webp", title: "맡은 물건을 적어요", marks: [
      { n: 3, say: "손님을 찾아 골라요" },
      { n: 4, say: "맡은 물건을 적어요" },
      { n: 5, say: "왜 맡았는지 골라요" },
      { n: 6, say: "「다음」을 눌러요" },
    ] },
    { file: "keep-paper-3.webp", title: "휴대폰을 손님께 드려요", marks: [
      { n: 7, say: "손님이 읽고 파란 줄을 하나씩 눌러요" },
      { n: 8, say: "다 누르면 「다 읽었어요」를 눌러요" },
    ] },
    { file: "keep-paper-4.webp", title: "손가락으로 서명받아요", marks: [
      { n: 9, say: "손가락으로 이름을 써요" },
      { n: 10, say: "「서명 끝내기」를 누르면 내용이 잠겨요" },
    ] },
    { file: "keep-paper-5.webp", title: "끝나면 이렇게 보여요", marks: [
      { n: 11, say: "인쇄해서 손님께도 한 부 드려요" },
      { n: 12, say: "「확인」으로 닫아요. 고객 화면의 ⋯에서 다시 봐요" },
    ] },
  ],
  "put-document": [
    { file: "put-document-1.webp", title: "서류를 찍어서 올려요", marks: [
      { n: 1, say: "사진을 찍거나 PDF를 골라요. 여러 장도 돼요" },
      { n: 2, say: "주민등록번호 뒷자리가 안 보이는지 확인하고 켜요" },
      { n: 3, say: "「다음」을 눌러요" },
    ] },
    { file: "put-document-2.webp", title: "어떤 서류인지 골라요", marks: [
      { n: 4, say: "큰 종류를 먼저 골라요" },
      { n: 5, say: "그중 맞는 것을 골라요" },
    ] },
    { file: "put-document-3.webp", title: "끝나는 날을 적어요", marks: [
      { n: 6, say: "끝나는 날을 적으면 그 전에 알려 줘요" },
      { n: 7, say: "없으면 이것을 눌러요" },
    ] },
    { file: "put-document-4.webp", title: "알릴 사람을 고르고 저장해요", marks: [
      { n: 8, say: "끝나기 전에 알림을 받을 사람이에요" },
      { n: 9, say: "「저장」을 눌러요" },
    ] },
  ],
  "vat": [
    { file: "vat-1.webp", title: "세무·마감 「지금 할 일」", marks: [
      { n: 1, say: "사업자의 부가세 「시작」을 눌러요. 사업자마다 따로 해요" },
    ] },
    { file: "vat-2.webp", title: "한 단계씩 물어봐요", marks: [
      { n: 2, say: "홈택스에서 받은 매출·매입 파일을 여기서 올려요" },
      { n: 3, say: "다 했으면 눌러 다음 단계로 가요" },
    ] },
    { file: "vat-3.webp", title: "세무사에게 보내기", marks: [
      { n: 4, say: "엑셀을 받아 세무사에게 직접 보내요. 화면 금액은 예상이에요" },
      { n: 5, say: "보낸 다음 눌러요" },
    ] },
    { file: "vat-4.webp", title: "세무사가 알려 준 금액을 적어요", marks: [
      { n: 6, say: "낼 돈인지 돌려받을 돈인지 골라요" },
      { n: 7, say: "알려 준 금액을 적어요" },
      { n: 8, say: "「저장」을 눌러요" },
    ] },
  ],
  "quote": [
    { file: "quote-1.webp", title: "손님을 고르고 부품을 담아요", marks: [
      { n: 1, say: "등록된 손님을 찾아 골라요" },
    ] },
    { file: "quote-2.webp", title: "부품을 담고 금액을 봐요", marks: [
      { n: 2, say: "도면에서 부품을 눌러 담아요" },
      { n: 3, say: "번호나 이름을 알면 여기서 찾아 담아요" },
      { n: 4, say: "금액이 맞는지 봐요" },
    ] },
    { file: "quote-3.webp", title: "저장하고 인쇄해요", marks: [
      { n: 5, say: "저장한 뒤 「인쇄」로 종이나 PDF를 만들어요" },
    ] },
  ],
  "ledger-edit": [
    { file: "ledger-edit-1.webp", title: "거래 원장에서 틀린 줄을 눌러요", marks: [
      { n: 1, say: "틀린 거래 줄을 눌러요" },
    ] },
    { file: "ledger-edit-2.webp", title: "무엇을 할지 골라요", marks: [
      { n: 2, say: "날짜나 금액이 틀렸으면 「고치기」" },
      { n: 3, say: "아예 없던 거래면 「지우기」를 눌러요" },
    ] },
    { file: "ledger-edit-3.webp", title: "맞는 값으로 고쳐요", marks: [
      { n: 4, say: "맞는 금액을 적어요" },
      { n: 5, say: "고치면 잔액이 얼마가 되는지 미리 보여요" },
      { n: 6, say: "「고치기」를 눌러요" },
    ] },
    { file: "ledger-edit-4.webp", title: "잔액이 바로 맞춰져요", marks: [
      { n: 7, say: "고친 줄에 「고침」이 붙어요" },
      { n: 8, say: "잘못 고쳤으면 여기서 되돌려요" },
    ] },
  ],
  "wrong-customer": [
    { file: "wrong-customer-1.webp", title: "잘못 올라간 거래를 눌러요", marks: [
      { n: 1, say: "다른 손님 거래인 줄을 눌러요" },
    ] },
    { file: "wrong-customer-2.webp", title: "다른 고객으로 옮기기", marks: [
      { n: 2, say: "「다른 고객으로 옮기기」를 눌러요" },
    ] },
    { file: "wrong-customer-3.webp", title: "맞는 손님을 고르고 옮겨요", marks: [
      { n: 3, say: "「고객 찾기」로 진짜 손님을 골라요" },
      { n: 4, say: "왜 옮기는지 눌러요" },
      { n: 5, say: "두 손님 잔액이 어떻게 바뀌는지 먼저 보여요" },
      { n: 6, say: "「옮기기」를 눌러요" },
    ] },
    { file: "wrong-customer-4.webp", title: "맞는 손님 장부로 옮겨졌어요", marks: [
      { n: 7, say: "진짜 손님 장부에 거래가 들어왔어요" },
      { n: 8, say: "잘못 옮겼으면 여기서 되돌려요" },
    ] },
  ],
  "balance-fix": [
    { file: "balance-fix-1.webp", title: "손님 거래 원장에서 시작해요", marks: [
      { n: 1, say: "지금 전산에 적힌 줄 돈이에요" },
      { n: 2, say: "안 맞으면 「정정」을 눌러요" },
    ] },
    { file: "balance-fix-2.webp", title: "맞는 금액과 까닭만 골라요", marks: [
      { n: 3, say: "진짜 맞는 잔액을 적어요" },
      { n: 4, say: "왜 다른지 하나 골라요" },
      { n: 5, say: "「정정하기」를 눌러요" },
    ] },
    { file: "balance-fix-3.webp", title: "잔액이 맞춰졌어요", marks: [
      { n: 6, say: "잔액이 바로 맞춰졌어요" },
      { n: 7, say: "깎아 준 돈이 「할인」으로 남아요" },
    ] },
  ],
  "restore": [
    { file: "restore-1.webp", title: "지운 것을 찾아요", marks: [
      { n: 1, say: "많으면 이름으로 찾아요" },
      { n: 2, say: "지운 줄의 「되살리기」를 눌러요" },
    ] },
    { file: "restore-2.webp", title: "무엇이 돌아오는지 보고 되살려요", marks: [
      { n: 3, say: "같이 돌아오는 것을 봐요" },
      { n: 4, say: "「되살리기」를 누르면 지우기 전으로 돌아가요" },
    ] },
  ],
  "sign-mine": [
    { file: "sign-mine-1.webp", title: "서명할 것이 여기 나와요", marks: [
      { n: 1, say: "「서명해 주세요」에서 하나를 눌러요" },
    ] },
    { file: "sign-mine-2.webp", title: "읽고 파란 줄을 눌러요", marks: [
      { n: 2, say: "읽고 파란 줄을 하나씩 눌러요" },
      { n: 3, say: "다 누르면 「다 읽었어요」" },
    ] },
    { file: "sign-mine-3.webp", title: "서명해요", marks: [
      { n: 4, say: "손가락으로 이름을 써요. 틀리면 「지우고 다시」" },
      { n: 5, say: "「서명 끝내기」를 눌러요" },
    ] },
  ],
  "leave": [
    { file: "leave-1.webp", title: "남은 연차를 보고 신청을 눌러요", marks: [
      { n: 1, say: "남은 연차를 먼저 봐요" },
      { n: 2, say: "「휴가 신청」을 눌러요" },
    ] },
    { file: "leave-2.webp", title: "날짜를 고르고 신청해요", marks: [
      { n: 3, say: "연차·반차·병가 중에 골라요" },
      { n: 4, say: "시작하는 날과 끝나는 날을 골라요" },
      { n: 5, say: "며칠이 빠지는지 봐요" },
      { n: 6, say: "「신청」을 눌러요" },
    ] },
    { file: "leave-3.webp", title: "신청이 올라갔어요", marks: [
      { n: 7, say: "관리자가 승인하면 「승인」으로 바뀌고 알림이 와요" },
      { n: 8, say: "잘못 올렸으면 「취소」를 눌러요" },
    ] },
  ],
  "due-write": [
    { file: "due-write-1.webp", title: "무엇을 언제까지 하는지 적어요", marks: [
      { n: 1, say: "할 일을 적어요" },
      { n: 2, say: "언제까지인지 골라요" },
      { n: 3, say: "되풀이되면 「매달」이나 「매년」을 골라요" },
      { n: 4, say: "며칠 전부터 알려 줄지 골라요" },
    ] },
    { file: "due-write-2.webp", title: "저장해요", marks: [
      { n: 5, say: "나만 볼지, 같이 볼지 골라요" },
      { n: 6, say: "「저장」을 눌러요" },
    ] },
    { file: "due-write-3.webp", title: "홈에도 보여요", marks: [
      { n: 7, say: "며칠 전부터 홈 「이번 주에 할 일」과 아침 알림에 나와요" },
    ] },
  ],
  "schedule": [
    { file: "schedule-1.webp", title: "무슨 일정인지 적어요", marks: [
      { n: 1, say: "어떤 일정인지 골라요" },
      { n: 2, say: "제목을 적어요" },
      { n: 3, say: "시작과 끝 날짜를 골라요" },
    ] },
    { file: "schedule-2.webp", title: "같이 볼 사람을 고르고 저장해요", marks: [
      { n: 4, say: "같이 갈 사람을 골라요. 비워 두면 전 직원이에요" },
      { n: 5, say: "「저장」을 눌러요. 고른 사람에게 알림이 가요" },
    ] },
    { file: "schedule-3.webp", title: "달력에 보여요", marks: [
      { n: 6, say: "일정이 그날 칸에 보여요. 누르면 고치거나 지울 수 있어요" },
    ] },
  ],
};
