/**
 * 입금 문자를 넘겨 주는 휴대폰이 지금도 살아 있는지 (「입금 문자 자동 받기 설정」 맨 위 상태).
 * 전달 앱은 무료 이용 시간이 끝나거나 배터리 제한에 걸리면 아무 말 없이 멈춘다. 예전에 받은 적이 있다는 것만으로 「연결됨」이라고 하지 않는다.
 */
export type PhoneRow = { received_at: string; result: string };

/** 휴대폰이 보낸 것으로 보는 결과 (관리 화면의 「연결 시험」과 틀린 주소는 뺀다) */
const FROM_PHONE = ["saved", "saved_out", "no_account", "duplicate", "not_deposit", "empty"];

/** 이만큼 조용하면 멈춘 것으로 의심한다 (주말 이틀은 문자가 없을 수 있다) */
export const QUIET_DAYS = 4;

export type PhoneState<T extends PhoneRow = PhoneRow> =
  | { kind: "none" }
  | { kind: "empty" | "quiet" | "ok"; last: T; days: number };

/** rows는 최근 것부터 */
export function phoneState<T extends PhoneRow>(rows: T[], now = Date.now()): PhoneState<T> {
  const last = rows.find((r) => FROM_PHONE.includes(r.result));
  if (!last) return { kind: "none" };
  const days = Math.max(0, Math.floor((now - new Date(last.received_at).getTime()) / 86_400_000));
  if (days >= QUIET_DAYS) return { kind: "quiet", last, days };
  return { kind: last.result === "empty" ? "empty" : "ok", last, days };
}
