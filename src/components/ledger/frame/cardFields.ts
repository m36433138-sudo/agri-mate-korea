import type { BookCol } from "./bookCols";

/** 휴대폰의 일반 거래 줄만 재배치한다. 지정한 잔액이 모름이거나 0이면 다른 금액으로 대체하지 않는다. */
export function cardFields<Row>(cols: BookCol<Row>[], row: Row, lead: number) {
  const visible = cols.filter((c) => c.card !== "hide");
  const present = visible.filter((c) => {
    const v = c.value(row);
    return v !== null && v !== undefined && v !== "";
  });
  const amounts = present.filter((c) => c.num);
  const main = present.find((c) => c.card === "main")
    ?? amounts.find((c) => c.value(row) !== 0)
    ?? amounts[amounts.length - 1];
  if (!main) return null;

  const metadata = present.filter((c) => c !== main && !c.num);
  const date = metadata.find((c) => /일자|날짜|거래일|작성일|만기일|시각/.test(c.head));
  const partner = metadata.find((c) => /거래처|상호|고객명|매입처|매출처/.test(c.head));
  const named = metadata.find((c) => c.card === "title"), title = named ?? metadata.find((c) => c === cols[lead]);
  // 분개장처럼 계정과목을 제목으로 정한 표는 거래처가 있어도 계정과목을 같이 보인다
  const line = [date, named, partner ?? title].filter((c, i, a): c is BookCol<Row> => !!c && a.indexOf(c) === i);
  const rest = present.filter((c) => c !== main && !line.includes(c));
  // 금액을 해석할 때 필요한 주의 글은 상세를 접어도 남긴다.
  const notes = rest.filter((c) => /예상|확정 아님|승인 전|확인 전|모름|기한 지남|만기 지남|모르는 통장|기초 잔액 없음/.test(c.head + " " + c.value(row)));
  return { main, line, notes, details: rest.filter((c) => !notes.includes(c)) };
}
