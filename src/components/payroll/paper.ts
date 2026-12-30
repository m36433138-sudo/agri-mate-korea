import type { BookCol } from "@/components/ledger/frame";

/**
 * 종이에 찍을 열: 글 열의 너비를 넉넉히 넓힌다. 화면은 13px 글씨에 맞춘 좁은 너비라, 그대로 찍으면 「12월 10일까지」 같은 글이 두 줄이 된다.
 * 글이 긴 열은 widths 에 열쇠마다 너비를 따로 적는다.
 * 금액 열(num)과 남는 자리를 쓰는 열(grow)은 인쇄 틀이 알아서 잡으므로 그대로 둔다.
 */
export function forPaper<Row>(cols: BookCol<Row>[], k = 1.25, widths: Record<string, string> = {}): BookCol<Row>[] {
  return cols.map((c) => (widths[c.key] ? { ...c, width: widths[c.key] } : c.num || c.grow || !c.width?.endsWith("rem") ? c : { ...c, width: `${Math.round(parseFloat(c.width) * k * 100) / 100}rem` }));
}
