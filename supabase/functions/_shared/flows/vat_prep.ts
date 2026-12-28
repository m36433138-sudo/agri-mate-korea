import { counts, num, type Flow } from "./types.ts";

/** 2026h2 → 「2026년 2기」, 2026q4 → 「2026년 10~12월」 */
export function vatLabel(key: string): string {
  const m = /^(20\d\d)([hq])([1-4])$/.exec(key);
  return !m ? key : m[2] === "h" ? `${m[1]}년 ${m[3]}기` : `${m[1]}년 ${Number(m[3]) * 3 - 2}~${Number(m[3]) * 3}월`;
}
const md = (v: unknown) => { const d = String(v ?? ""); return d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : ""; };

export const vatPrep: Flow = {
  key: "vat_prep", title: "부가세 신고 준비", hint: "사업자마다 한 번, 세무사에게 줄 자료를 순서대로 모아요", group: "돈", need: ["view_accounting"],
  steps: [
    { key: "period", kind: "confirm", title: "기간과 사업자", button: "맞아요, 다음",
      ready: (f) => (f.from ? `${md(f.from)}부터 ${md(f.to)}까지 신고해요` : "신고할 기간을 확인해요"),
      ask: "이 사업자의 이 기간이 맞나요?", undo: "「확인 풀기」로 다시 볼 수 있어요" },
    { key: "hometax", kind: "confirm", title: "홈택스 계산서", button: "다 올렸어요, 다음",
      ready: (f) => (num(f, "sales") + num(f, "buys") ? `매출 ${num(f, "sales").toLocaleString("ko-KR")}장(마지막 ${md(f.sales_last) || "없음"}), 매입 ${num(f, "buys").toLocaleString("ko-KR")}장(마지막 ${md(f.buys_last) || "없음"})을 올렸어요` : "아직 올린 계산서가 없어요"),
      ask: "홈택스에서 매출과 매입 파일을 받아 모두 올렸나요? 다시 올려도 겹친 것은 저절로 빠져요.", go: { label: "계산서 올리러 가기", url: "/accounting?tab=invoice" }, undo: "「확인 풀기」로 다시 볼 수 있어요" },
    { key: "purchases", kind: "auto", title: "빠진 매입 찾기", button: "매입과 잇으러 가기",
      ready: (f) => counts(f, [["open", "매입·지출과 안 이은 계산서", "장"], ["only_book", "계산서를 못 찾은 매입"]], "받은 계산서를 모두 이었어요"),
      ask: "계산서마다 어느 매입인지 이어 주세요. 빠진 매입이 여기서 보여요.", go: { label: "계산서 화면", url: "/accounting?tab=invoice" }, canSkip: true, undo: "계산서 화면에서 이음을 풀면 다시 열려요" },
    { key: "farm", kind: "auto", title: "농민 확인", button: "농민 확인하러 가기",
      ready: (f) => counts(f, [["n", "농민 확인이 없는 영세율 고객", "명"]], "영세율 고객을 모두 확인했어요"),
      ask: "부가세 없이 판 고객이 농민인지 서류를 보고 적어 주세요.", go: { label: "영세율 고객", url: "/accounting?tab=farm" }, canSkip: true, undo: "영세율 화면에서 확인을 지우면 다시 열려요" },
    { key: "deduct", kind: "auto", title: "공제 안 되는 것", button: "지출 확인하러 가기",
      ready: (f) => counts(f, [["ask", "공제되는지 안 정한 지출"], ["no", "공제 안 되는 지출"], ["no_vat", "부가세가 안 적힌 카드"]], "접대·승용차 지출을 모두 골랐어요"),
      ask: "기름값과 차량 수리비가 트럭인지 승용차인지 골라 주세요.", go: { label: "지출 확인", url: "/accounting?tab=deduct" }, canSkip: true, undo: "지출 확인 화면에서 다시 고르면 돼요" },
    { key: "compare", kind: "confirm", title: "원장과 차이", button: "확인했어요, 다음",
      ready: (f) => counts(f, [["ask", "까닭을 안 적은 차이", "명"], ["unknown", "사업자를 모르는 거래"]], "거래 원장과 계산서가 다 설명됐어요"),
      ask: "원장보다 계산서가 적은 고객은 까닭을 골라 주세요. 큰 것부터 보면 돼요.", go: { label: "부가세 자세히", url: "/accounting?tab=vat" }, undo: "「확인 풀기」로 다시 볼 수 있어요" },
    { key: "send", kind: "outside", title: "세무사에게 보내기", button: "보냈어요", dateLabel: "보낸 날",
      ready: () => "「자세히 보기」에서 이 사업자의 엑셀을 받아 보내면 돼요",
      ask: "신고는 세무사가 해요. 자료를 보낸 날만 적어 주세요.", undo: "「확인 풀기」로 다시 적을 수 있어요" },
    { key: "result", kind: "action", title: "결과 적기", button: "신고 금액 적기",
      ready: (f) => (f.state === "신고됨" || f.state === "냄" ? "신고한 금액을 적었어요" : "세무사가 알려 준 금액을 적으면 끝나요"),
      ask: "낼 돈인가요, 돌려받을 돈인가요? 낼 돈은 통장 출금과 이어져요.", undo: "세무 달력에서 그 신고를 눌러 고치면 다시 열려요" },
  ],
};
