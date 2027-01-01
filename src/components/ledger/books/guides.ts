import type { GuideField } from "../frame";

/** 오른쪽 가이드 칸에 보이는 풀이: 조회 조건의 번호가 무엇을 뜻하는지 */
export const GUIDE: Record<"slips" | "journal" | "cash" | "account" | "partner" | "tradebook", GuideField> = {
  slips: { name: "구분", help: "찍을 전표의 종류를 골라요. 현금이 들어온 전표는 입금, 나간 전표는 출금, 현금이 없거나 섞인 전표는 대체예요.", codes: [{ code: "0", label: "전체" }, { code: "1", label: "출금 (현금이 나간 전표)" }, { code: "2", label: "입금 (현금이 들어온 전표)" }, { code: "3", label: "대체 (현금이 아닌 거래)" }, { code: "4", label: "현금 (입금과 출금)" }] },
  journal: { name: "전표", help: "일반 = 부가세 칸이 없는 전표, 매출매입 = 부가세 칸이 있는 전표예요. 선택은 출금, 입금, 대체로 걸러요.", codes: [{ code: "0", label: "전체" }, { code: "1", label: "일반" }, { code: "2", label: "매출매입" }, { code: "3", label: "매출" }, { code: "4", label: "매입" }] },
  cash: { name: "현금출납장", help: "차변에 적힌 현금은 입금 칸에, 대변에 적힌 현금은 출금 칸에 나와요. 잔액 = 전기이월 + 입금 − 출금. 줄을 고르면 그 전표의 분개가 아래에 보여요." },
  account: { name: "계정과목", help: "왼쪽에서 계정을 고르거나 위 칸에 번호나 이름을 쳐요 (F2 = 코드도움). 줄을 고르면 그 전표의 분개가 아래에 보여요." },
  partner: { name: "거래처원장", help: "잔액 = 계정 하나의 거래처마다 잔액, 내용 = 그 거래처의 줄, 총괄잔액 = 거래처 하나의 계정마다 잔액, 총괄내용 = 그 거래처의 모든 계정 줄이에요." },
  tradebook: { name: "구분 (과세유형)", help: "매출 11~24, 매입 51~62 번호예요. 전산이 만든 전표는 증빙(세금계산서, 카드, 현금영수증)을 보고 유형을 정하고, 아직 맞춰 보지 않았으면 「확인 전」이 붙어요.", codes: [{ code: "11", label: "과세 (세금계산서)" }, { code: "12", label: "영세" }, { code: "13", label: "면세 (계산서)" }, { code: "14", label: "건별" }, { code: "17", label: "카과 (카드)" }, { code: "22", label: "현과 (현금영수증)" }, { code: "51", label: "과세 매입" }, { code: "54", label: "불공" }, { code: "57", label: "카과 매입" }, { code: "61", label: "현과 매입" }] },
};
