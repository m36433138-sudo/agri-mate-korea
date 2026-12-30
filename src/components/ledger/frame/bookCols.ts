import type { ReactNode } from "react";

/** 줄의 종류: 묶음 머리(group), 소계(sub), 합계(total). 없으면 보통 줄 */
export type RowKind = "group" | "sub" | "total" | undefined;
/**
 * 표의 한 열. 화면(BookTable)·인쇄(printBook)·엑셀(bookExcel)이 같은 정의를 쓴다.
 * value 만 적으면 숫자는 금액 모양으로, 글은 그대로 보인다. 화면에서만 다르게 그리려면 cell 을 더한다.
 */
export type BookCol<Row> = {
  key: string;
  head: string;
  /** 인쇄·엑셀·휴대폰 카드에 쓰는 값. 숫자 열은 number 로 준다 (null = 모름·빈칸) */
  value: (row: Row) => string | number | null | undefined;
  /** 화면에 그릴 모양 (없으면 value) */
  cell?: (row: Row) => ReactNode;
  /** 금액 열: 오른쪽 맞춤, 같은 너비 숫자, 0 은 「-」 */
  num?: boolean;
  /** 열 너비 (CSS 값). 안 적으면 금액 열 8.5rem, 나머지 6.5rem */
  width?: string;
  /** 남는 자리를 다 쓰는 열 (적요·계정 이름). 길면 말줄임 */
  grow?: boolean;
  /** 합계줄의 값. 하나라도 있으면 합계줄이 생긴다 */
  foot?: string | number | null;
  /** 묶음 머리글: 같은 글이 이어진 열은 한 칸으로 묶인다 (시산표의 「차변 | 계정과목 | 대변」) */
  group?: string;
  /** 휴대폰 카드에서의 자리. 기본: grow 열 = title, 마지막 금액 열 = main, 다른 금액 열 = value(0 이면 감춤), 나머지 = sub */
  card?: "title" | "sub" | "main" | "value" | "hide";
  /** 인쇄에서 뺀다 */
  noPrint?: boolean;
  align?: "left" | "center" | "right";
  className?: string;
};
/** 줄마다 달라지는 것 (화면·인쇄 공통) */
export type BookRows<Row> = {
  cols: BookCol<Row>[];
  rows: Row[];
  /** 줄의 종류 */
  kind?: (row: Row) => RowKind;
  /** 들여쓰기 단계 0·1·2 (묶음 안의 줄) */
  indent?: (row: Row) => number;
  /** 합계줄 첫 칸의 글 */
  footLabel?: string;
};
export const hasFoot = <Row,>(cols: BookCol<Row>[]) => cols.some((c) => c.foot !== undefined);
/** 들여쓰기와 합계 글이 들어갈 열: 첫 grow 열, 없으면 첫 열 */
export const leadCol = <Row,>(cols: BookCol<Row>[]) => Math.max(0, cols.findIndex((c) => c.grow));
/** 묶음 머리글 줄. 묶음이 하나도 없으면 null */
export function headGroups<Row>(cols: BookCol<Row>[]): { label: string; span: number }[] | null {
  if (!cols.some((c) => c.group)) return null;
  const out: { label: string; span: number }[] = [];
  for (const c of cols) { const g = c.group ?? "", last = out[out.length - 1]; if (last && last.label === g && g) last.span += 1; else out.push({ label: g, span: 1 }); }
  return out;
}
export const colWidth = <Row,>(c: BookCol<Row>) => c.width ?? (c.num ? "8.5rem" : "6.5rem");
