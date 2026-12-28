/** 못 받은 돈의 종이 두 장과 법원에 낼 자료 (엑셀). 문구는 변호사가 보기 전이라 「초안」으로 찍는다. */
import { dayText, esc, paperHtml, rows, sealLine, signBox, wonText, type PaperCompany } from "@/lib/paperHtml";
import { sumOpen, type DebtClaim, type DebtDetail, type DebtPerson } from "@/lib/debtLimits";

function claimTable(list: DebtClaim[]) {
  return `<table class="list"><tr><th style="width:110px">거래한 날</th><th>내용</th><th style="width:130px">남은 금액</th></tr>${list.map((c) => `<tr><td class="c">${c.claim_on ? c.claim_on.replace(/-/g, ".") : "이월"}</td><td>${esc(c.title)}</td><td class="r">${wonText(c.open_amount)}</td></tr>`).join("")}<tr class="sum"><td colspan="2" class="c">합계</td><td class="r">${wonText(sumOpen(list))}</td></tr></table>`;
}
export type DebtPaper = { person: DebtPerson; claims: DebtClaim[]; on: string; payBy?: string | null; company: PaperCompany; account?: string };

/** 잔액 확인서: 거래한 사람 본인이 남은 금액을 확인하고 서명한다 */
export function balanceHtml({ person, claims, on, payBy, company }: DebtPaper) {
  return paperHtml({ title: "잔액 확인서", company, draft: true,
    body: rows([["확인하는 분", person.name], ["주소", person.address], ["전화", person.phone], ["기준일", dayText(on)]])
      + `<p style="margin-top:16px">${esc(company?.company_name || "광문농기")}와 거래하고 ${dayText(on)}까지 갚지 않은 금액이 아래와 같음을 확인합니다.</p><p class="big c">${wonText(sumOpen(claims))}</p>${claimTable(claims)}`
      + `<p>갚을 날: ${payBy ? dayText(payBy) : "&emsp;&emsp;&emsp;&emsp;년&emsp;&emsp;&emsp;월&emsp;&emsp;&emsp;일까지"}</p><div class="day">&emsp;&emsp;&emsp;&emsp;년&emsp;&emsp;&emsp;월&emsp;&emsp;&emsp;일</div>${signBox("확인하는 분", person.name)}`,
    foot: "본인이 직접 날짜를 적고 서명해 주세요. 한 부씩 나눠 가집니다." });
}
/** 갚아 달라는 글: 내용증명으로 보낼 때도 이 종이를 쓴다. 보내는 일은 사람이 우체국에서 한다 */
export function demandHtml({ person, claims, on, payBy, company, account }: DebtPaper) {
  return paperHtml({ title: "대금 지급 요청서", company, draft: true,
    body: rows([["받는 분", person.name], ["주소", person.address], ["보내는 곳", company?.company_name || "광문농기"], ["보내는 곳 주소", company?.address]])
      + `<p style="margin-top:16px">안녕하십니까. 아래 거래의 대금이 ${dayText(on)} 현재 남아 있어 지급을 요청드립니다.</p>${claimTable(claims)}`
      + `<p>${payBy ? `${dayText(payBy)}까지` : "&emsp;&emsp;&emsp;&emsp;년&emsp;&emsp;&emsp;월&emsp;&emsp;&emsp;일까지"} ${account?.trim() ? `${esc(account.trim())}로 ` : ""}보내 주시기 바랍니다. 이미 보내셨거나 금액이 다르면 알려 주십시오. 한 번에 어려우시면 나눠 내는 방법을 상의하겠습니다.</p>`
      + `<p>위 날짜까지 연락이나 지급이 없으면 법에서 정한 절차를 밟을 수 있음을 알려 드립니다.</p><div class="day">${dayText(on)}</div>${sealLine(company)}` });
}

/** 법원에 낼 때 쓰는 표들 (시트 이름 → 줄). 엑셀로 뽑아 변호사나 전자소송에 옮긴다 */
export function courtSheets(d: DebtDetail, person: DebtPerson, claims: DebtClaim[]): Record<string, (string | number | null)[][]> {
  return {
    "안내": [["빚진 분", person.name], ["주소", person.address ?? "(비어 있어요)"], ["전화", person.phone ?? ""], ["기준일", d.today], ["청구할 금액", sumOpen(claims)], ["", ""], ["참고", "오래된 거래부터 갚은 것으로 보고 나눈 금액이에요. 내기 전에 변호사와 확인하세요."]],
    "거래": [["거래한 날", "내용", "남은 금액", "시효 (증거 기준)", "시효 (장부 기준)"], ...claims.map((c) => [c.claim_on ?? "이월", c.title, c.open_amount, c.proof_until, c.book_until])],
    "최근 입금": [["날짜", "금액", "방법", "통장에서 확인"], ...d.payments.map((p) => [p.on, p.amount, p.method, p.bank ? "예" : "아니오"])],
    "한 일": [["날짜", "무엇", "갚기로 한 날", "번호", "메모"], ...d.events.filter((e) => e.customer_id === person.id).map((e) => [e.on_date, e.kind, e.promised_on, e.ref_no, e.note])],
  };
}
