/** 비밀번호 바꾸기: 저장하기 전에 볼 것. null = 괜찮음. 길이는 계정 만들기(create-user)와 같다 */
export function passwordProblem(now: string, next: string, again: string): string | null {
  if (!now) return "지금 비밀번호를 적어 주세요";
  if (next.length < 8) return "새 비밀번호는 8자 이상으로 적어 주세요";
  if (new TextEncoder().encode(next).length > 72) return "새 비밀번호가 너무 길어요";
  if (next === now) return "지금과 다른 비밀번호를 적어 주세요";
  if (/^(.)\1+$/.test(next) || /^\d+$/.test(next)) return "숫자만으로는 쉽게 알아낼 수 있어요. 글자도 섞어 주세요";
  if (next !== again) return "새 비밀번호 두 칸이 서로 달라요";
  return null;
}

/** 로그인 서버가 거절한 까닭을 우리말로 */
export function passwordError(e: { code?: string; message?: string } | null | undefined): string {
  const t = `${e?.code ?? ""} ${e?.message ?? ""}`.toLowerCase();
  if (/invalid.*credentials/.test(t)) return "지금 비밀번호가 맞지 않아요";
  if (/same_password|different from the old/.test(t)) return "지금과 다른 비밀번호를 적어 주세요";
  if (/weak_password|pwned|weak/.test(t)) return "너무 쉬운 비밀번호예요. 다른 것으로 적어 주세요";
  if (/rate.?limit|too many/.test(t)) return "여러 번 눌러서 잠깐 막혔어요. 몇 분 뒤에 다시 해 주세요";
  return "바꾸지 못했어요. 인터넷을 확인하고 다시 눌러 주세요";
}
