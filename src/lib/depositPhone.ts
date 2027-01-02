/**
 * 입금 문자를 넘겨 주는 휴대폰이 지금도 살아 있는지 (「입금 문자 자동 받기 설정」 맨 위 상태).
 * 전달 앱은 배터리 제한에 걸리거나(광고를 보고 쓰는 앱은 무료 이용 시간이 끝나거나) 하면 아무 말 없이 멈춘다. 예전에 받은 적이 있다는 것만으로 「연결됨」이라고 하지 않는다.
 */
export type PhoneRow = { received_at: string; result: string; raw_text?: string | null };

/** 휴대폰이 보낸 것으로 보는 결과 (관리 화면의 「연결 시험」과 틀린 주소는 뺀다) */
const FROM_PHONE = ["saved", "saved_out", "no_account", "duplicate", "not_deposit", "empty", "excluded"];

/** 「SMS to URL Forwarder」의 Test 단추가 보내는 글. 주소가 맞다는 뜻일 뿐, 은행 문자를 넘겨 준 것은 아니다 */
export const isAppTest = (r: PhoneRow) => r.result === "not_deposit" && r.raw_text?.trim() === "test message";

/** 이만큼 조용하면 멈춘 것으로 의심한다 (주말 이틀은 문자가 없을 수 있다) */
export const QUIET_DAYS = 4;

export type PhoneState<T extends PhoneRow = PhoneRow> =
  | { kind: "none" }
  | { kind: "tested" | "empty" | "quiet" | "ok"; last: T; days: number };

/** rows는 최근 것부터 */
export function phoneState<T extends PhoneRow>(rows: T[], now = Date.now()): PhoneState<T> {
  const daysOf = (r: T) => Math.max(0, Math.floor((now - new Date(r.received_at).getTime()) / 86_400_000));
  const last = rows.find((r) => FROM_PHONE.includes(r.result) && !isAppTest(r));
  const tried = rows.find(isAppTest);
  // 문자는 아직(또는 요즘) 안 왔는데 방금 앱에서 Test를 눌렀다 = 새로 설정하는 중
  if (tried && daysOf(tried) < QUIET_DAYS && (!last || (daysOf(last) >= QUIET_DAYS && tried.received_at > last.received_at))) {
    return { kind: "tested", last: tried, days: daysOf(tried) };
  }
  if (!last) return { kind: "none" };
  const days = daysOf(last);
  if (days >= QUIET_DAYS) return { kind: "quiet", last, days };
  return { kind: last.result === "empty" ? "empty" : "ok", last, days };
}

/**
 * 휴대폰 앱에 넣는 받는 주소. 화면이 쓰는 주소(….lovable.cloud)가 아니라 같은 서버의 supabase.co 주소를 준다:
 * 「광문 도우미」 2.0 은 supabase.co 주소만 받는다 (helper-app Rules.URL).
 */
export const phoneAddress = (project: string, token: string) => `https://${project}.supabase.co/functions/v1/deposit-sms?token=${token}`;
