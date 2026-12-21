/**
 * 대출 만기·이자 알림 — 화면(src/lib/loans.ts)과 매일 아침 알림 함수(loan-reminders)가 같이 쓴다.
 *
 * 만기 단계(loanMaturityStage)는 DB 함수 public.loan_maturity_stage 와 똑같이 맞춘다 (같은 대출·만기일·단계는 한 번만 보냄).
 * 알림 글에는 금액·금리·계좌번호를 넣지 않는다 (잠금 화면에도 보이니까): 은행·대출 이름·계좌 끝 4자리·날짜만.
 */

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const daysBetween = (from: string, to: string) => Math.round((ms(to) - ms(from)) / DAY);

/** 만기 알림 단계: 90·60·30·14·7·1일 전, 당일, 지난 뒤로는 1주마다. 하루 놓쳐도 다음 날 지금 단계를 보낸다 */
export function loanMaturityStage(due: string | null | undefined, today: string): string | null {
  if (!due) return null;
  const d = daysBetween(today, due);
  if (d > 90) return null;
  if (d > 60) return "d90";
  if (d > 30) return "d60";
  if (d > 14) return "d30";
  if (d > 7) return "d14";
  if (d > 1) return "d7";
  if (d === 1) return "d1";
  if (d === 0) return "d0";
  return `late${Math.floor((-d - 1) / 7)}`;
}

export type LoanAlertRow = {
  loan_id: string;
  kind: "maturity" | "interest";
  due: string;
  days: number;
  stage: string;
  lender: string;
  loan_kind: string;
  nickname: string | null;
  account_tail: string | null;
  company_name: string | null;
};

const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;

/** 「농협 운전자금(…1234)」 */
export function loanAlertName(r: Pick<LoanAlertRow, "lender" | "loan_kind" | "nickname" | "account_tail">): string {
  const base = r.nickname?.trim() || `${r.lender} ${r.loan_kind}`;
  return r.account_tail ? `${base}(…${r.account_tail})` : base;
}

export function loanAlertMessage(r: LoanAlertRow): { title: string; body: string; url: string; tag: string } {
  const name = loanAlertName(r);
  const who = r.company_name ? `${r.company_name} · ` : "";
  const url = `/bank?tab=loan&loan=${r.loan_id}`;
  const tag = `loan-${r.loan_id}-${r.kind}`;
  if (r.kind === "interest") {
    const when = r.days === 0 ? "오늘" : r.days === 1 ? "내일" : `${r.days}일 뒤(${md(r.due)})`;
    return { title: `대출 이자 ${when} 빠져나가요`, body: `${who}${name} · ${md(r.due)} 이자 자동이체 통장 잔액을 확인해 주세요`, url, tag };
  }
  if (r.days > 0) {
    return { title: `대출 만기 D-${r.days}`, body: `${who}${name} · 만기 ${md(r.due)}. 연장·상환을 은행과 미리 정해 주세요`, url, tag };
  }
  if (r.days === 0) return { title: "오늘 대출 만기예요", body: `${who}${name} · 연장했으면 「만기 연장」 기록을, 갚았으면 「원금 갚음」을 남겨 주세요`, url, tag };
  return { title: `대출 만기 ${-r.days}일 지남`, body: `${who}${name} · 연장·상환이 끝났으면 기록을 남겨 주세요 (안 남기면 매주 알려요)`, url, tag };
}
